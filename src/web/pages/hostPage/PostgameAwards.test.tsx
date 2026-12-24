import * as React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { gameAwards, guestId, summarizeGame } from "./postgame";
import { RoomHistory } from "./RoomHistory";
import type { JeffpardyHostController } from "./JeffpardyHostController";

const players = {
    a: { id: "roster", name: "Rae" },
    b: { id: "roster", name: "Rae" },
    c: { id: guestId, name: "Sam" },
    d: { id: guestId, name: "Sam" },
};

function clue(playerId: string | null, correct: boolean | null, milliseconds?: number, won = true) {
    return {
        round: 0,
        categoryId: "one",
        category: "Science",
        clue: "Example",
        playedAt: "2026-01-01",
        buzzes: milliseconds === undefined ? [] : [{ playerId, team: "Blue", milliseconds, won }],
        rulings: [{ playerId, team: "Blue", correct }],
    };
}

function awards(...clues: ReturnType<typeof clue>[]) {
    return gameAwards(Array.from(summarizeGame({ players, clues }).values()));
}

it("uses only positive integer winning times and shares ties once per person", () => {
    const result = awards(
        clue("a", null, 140),
        clue("b", false, 140),
        clue("c", true, 140),
        clue("d", true, 90, false),
        clue("d", true, 0),
        clue("d", null, -1),
        clue("d", null, 2.5),
        clue("missing", true, 1)
    );
    expect(result.fastest.map((player) => player.slots)).toEqual([["a", "b"], ["c"]]);
    expect(result.accurate).toEqual([]);
});

it("combines roster slots, separates same-name guests and shares equal rates across different sample sizes", () => {
    const result = awards(
        clue("a", true),
        clue("b", true),
        clue("b", false),
        clue("b", null),
        ...[true, true, false, true, true, false].map((value) => clue("c", value)),
        clue("d", true),
        clue("d", true),
        clue(null, true),
        clue("missing", true)
    );
    expect(result.accurate.map((player) => [player.slots, player.correct, player.answers])).toEqual([
        [["a", "b"], 2, 3],
        [["c"], 4, 6],
    ]);
});

it("compares unrounded rates and skips games without positive results", () => {
    const answers = (id: string, count: number) => Array.from({ length: count }, (_, i) => clue(id, i !== 0));
    expect(awards(...answers("c", 100), ...answers("d", 101)).accurate.map((player) => player.slots)).toEqual([["d"]]);
    expect(awards(clue("a", false), clue("a", false), clue("a", false))).toEqual({ fastest: [], accurate: [] });
    expect(awards()).toEqual({ fastest: [], accurate: [] });
});

it("recomputes from corrected buzz and ruling values without carrying over earlier winners", () => {
    const first = clue("a", true, 150);
    const other = clue("c", true, 190);
    const clues = [first, other, clue("a", true), clue("a", true)];
    expect(awards(...clues).accurate[0].name).toBe("Rae");
    expect(awards(...clues).fastest[0].name).toBe("Rae");
    first.buzzes[0].won = false;
    first.rulings[0].correct = null;
    expect(awards(...clues).accurate).toEqual([]);
    expect(awards(...clues).fastest[0].name).toBe("Sam");
});

afterEach(() => vi.unstubAllGlobals());

const controller = { getAccessCodeHeaders: () => ({ "X-Access-Code": "test" }) } as unknown as JeffpardyHostController;
const selected = {
    id: "selected",
    completedAt: "2026-01-01",
    players,
    clues: [
        { ...clue("a", true, 150), points: 300 },
        {
            ...clue("b", true),
            points: 100,
            buzzes: [...clue("c", false, 160, false).buzzes, ...clue("b", true, 240).buzzes],
        },
        { ...clue("a", false), points: 200 },
        { ...clue("c", null), categoryId: "archive:1/a/3", clueId: "archive:1/a/3/2", category: "Art", round: 1 },
        { ...clue(null, null), category: "Final topic", round: 2, rulings: [] },
    ],
};
function expectReadOnly() {
    expect(screen.queryByRole("button", { name: /edit|save|add|rename|correct|delete/i })).toBeNull();
    expect(document.querySelector("form")).toBeNull();
}

it("opens only the selected Game Over recap and preserves attempts, order and awards when filtering", async () => {
    const fetchMock = vi.fn(async () => Response.json(selected));
    vi.stubGlobal("fetch", fetchMock);
    render(<RoomHistory controller={controller} gameId="selected" />);
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("View Stats"));
    expect(screen.getByRole("status")).toHaveTextContent("Loading game recap");
    await screen.findByText("150 ms");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
        "/api/RoomHistory/Games/selected",
        expect.objectContaining({ headers: controller.getAccessCodeHeaders() })
    );
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.queryByText(/Back to games|2026|\d+ clues/)).toBeNull();
    for (const label of ["Jeffpardy", "Super Jeffpardy", "Final Jeffpardy"]) {
        expect(screen.getByRole("heading", { name: label })).toBeVisible();
        expect(screen.getByRole("group", { name: label })).toBeInTheDocument();
    }
    const summaries = document.querySelectorAll("summary");
    expect(summaries).toHaveLength(3);
    summaries.forEach((summary) => fireEvent.click(summary));
    expect(Array.from(document.querySelectorAll(".history-clue > strong"), (e) => e.textContent)).toEqual([
        "300",
        "100",
        "200",
        "600",
        "Final",
    ]);
    expect(screen.getByText("No ruling recorded")).toBeVisible();
    expect(screen.getByText(/Sam · 160 ms/)).toBeVisible();
    expect(screen.getByText(/Rae · 240 ms/)).toHaveTextContent("Won buzz");
    expectReadOnly();
    fireEvent.change(screen.getByLabelText("Player"), { target: { value: "guest:c" } });
    expect(within(screen.getByRole("region", { name: "Game awards" })).getByText("66.7% · 2/3 correct")).toBeVisible();
    fireEvent.change(screen.getByLabelText("Category"), { target: { value: "2/one" } });
    expect(screen.getByText("No clues match these filters.")).toBeVisible();
});

it("browses listing metadata, recaps, categories and roster independently without writes", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
        expect(init?.method ?? "GET").toBe("GET");
        const key = path.split("RoomHistory/")[1];
        calls.push(key);
        const data: Record<string, unknown> = {
            Enabled: { enabled: true },
            Summaries: [
                { id: "selected", completedAt: "2026-07-19", recordedPlayDate: "2026-06-10", hasRecap: true },
                { id: "import", completedAt: "2026-06-11", hasRecap: false },
            ],
            "Games/selected": selected,
            Roster: [players.a],
            Categories: [
                {
                    completedAt: "2026-07-19",
                    recordedPlayDate: "2024-01-01",
                    titles: [" Space   Travel ", "space travel", "Art"],
                },
                { completedAt: "2026-02-10", titles: ["Space Travel"] },
            ],
        };
        return Response.json(data[key]);
    });
    render(<RoomHistory controller={controller} />);
    fireEvent.click(await screen.findByText("Room history and roster"));
    expect(screen.getByRole("status")).toHaveTextContent("Loading games");
    await screen.findByText("View recap ›");
    expect(calls).toEqual(["Enabled", "Summaries"]);
    expect(screen.getByText("History only").closest("button")).toBeNull();
    expect(screen.queryByText(/clues/i)).toBeNull();
    fireEvent.change(screen.getByLabelText("Filter by date"), { target: { value: "2026-07-19" } });
    expect(screen.getByText("No completed games on this date.")).toBeVisible();
    fireEvent.change(screen.getByLabelText("Filter by date"), { target: { value: "2026-06-10" } });
    fireEvent.click(screen.getByText("View recap ›"));
    const back = screen.getByRole("button", { name: /Back to games/ });
    expect(back).toHaveFocus();
    expect(screen.queryByRole("tab")).toBeNull();
    await screen.findByText("150 ms");
    expectReadOnly();
    fireEvent.click(back);
    expect(screen.getByText("View recap ›").closest("button")).toHaveFocus();
    expect(screen.getByLabelText("Filter by date")).toHaveValue("2026-06-10");
    fireEvent.click(screen.getByRole("tab", { name: "Categories" }));
    await screen.findByText(/3 appearances · 2 games · Last played/);
    expect(screen.getByText("Space Travel")).toBeVisible();
    fireEvent.change(screen.getByLabelText("Year played"), { target: { value: "2024" } });
    expect(screen.getByText(/2 appearances · 1 game · Last played/)).toHaveTextContent("2024");
    fireEvent.click(screen.getByRole("tab", { name: "Roster" }));
    await screen.findByText("Rae");
    expectReadOnly();
    expect(calls).toEqual(["Enabled", "Summaries", "Games/selected", "Categories", "Roster"]);
});

it("requires explicit lookup before classifying an undated legacy game", async () => {
    const fetchMock = vi.fn(async (path: string) =>
        Response.json(
            path.endsWith("Enabled")
                ? { enabled: true }
                : path.endsWith("Summaries")
                ? [{ id: "legacy", hasRecap: null, completedAt: null }]
                : { ...selected, id: "legacy", players: {}, clues: [] }
        )
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<RoomHistory controller={controller} />);
    fireEvent.click(await screen.findByText("Room history and roster"));
    const lookup = await screen.findByText("Look up game");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/View recap/)).toBeNull();
    fireEvent.click(lookup);
    await screen.findByText("History only");
    expect(screen.queryByText(/View recap/)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(3);
});

it("retries a failed request and never substitutes a different game on reopen", async () => {
    const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(new Response(null, { status: 503 }))
        .mockResolvedValueOnce(new Response(null, { status: 404 }))
        .mockResolvedValueOnce(Response.json(selected));
    vi.stubGlobal("fetch", fetchMock);
    render(<RoomHistory controller={controller} gameId="missing" />);
    const launch = screen.getByText("View Stats");
    fireEvent.click(launch);
    await screen.findByRole("alert");
    fireEvent.click(screen.getByText("Retry"));
    await screen.findByText("Refresh");
    fireEvent.click(screen.getByText("Close"));
    fireEvent.click(launch);
    await screen.findByRole("alert");
    expect(screen.queryByText("150 ms")).toBeNull();
});
it("uses device width only while the dialog is open and respects an existing viewport", async () => {
    vi.stubGlobal("fetch", async () => new Response(null, { status: 404 }));
    render(<RoomHistory controller={{ getAccessCodeHeaders: () => ({}) } as JeffpardyHostController} gameId="demo" />);
    const launcher = screen.getByText("View Stats");
    const viewport = () => document.querySelector('meta[name="viewport"]');
    fireEvent.click(launcher);
    await screen.findByText("Refresh");
    expect(viewport()).toHaveAttribute("content", "width=device-width, initial-scale=1");
    fireEvent.click(screen.getByText("Close"));
    expect(viewport()).toBeNull();
    const existing = document.createElement("meta");
    existing.name = "viewport";
    existing.content = "width=1024";
    document.head.appendChild(existing);
    try {
        fireEvent.click(launcher);
        await screen.findByText("Refresh");
        expect(document.querySelectorAll('meta[name="viewport"]')).toHaveLength(1);
        fireEvent.click(screen.getByText("Close"));
        expect(viewport()).toHaveAttribute("content", "width=1024");
    } finally {
        existing.remove();
    }
});
