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

it.each(["View Game Stats", "View Room History"])("renders safe clue formatting through %s", async (entry) => {
    const game = {
        ...selected,
        clues: [
            { ...clue("a", true), categoryId: "nec", category: "NEC TORTOR", points: 200, clue: "<i>Read Atlas.</i>" },
            { ...clue("b", true), categoryId: "donec", category: "DONEC", points: 400, clue: "Watch <i>Orbit</i>." },
            { ...clue("c", true), clue: "2 < 3 & 5 > 4" },
            {
                ...clue("d", true),
                clue: '<script>alert(1)</script><img src=x onerror="alert(1)"><i onclick="alert(1)">Safe</i>',
            },
        ],
    };
    vi.stubGlobal("fetch", async (path: string) => {
        if (path.endsWith("/Enabled")) return Response.json({ enabled: true });
        if (path.endsWith("/Summaries"))
            return Response.json([{ id: game.id, completedAt: game.completedAt, hasRecap: true }]);
        return Response.json(game);
    });
    render(<RoomHistory controller={controller} gameId={entry === "View Game Stats" ? game.id : undefined} />);
    fireEvent.click(await screen.findByText(entry));
    if (entry !== "View Game Stats") fireEvent.click(await screen.findByRole("button", { name: /View recap/ }));

    const rows = await screen.findAllByRole("article");
    expect(within(rows[0]).getByText("200")).toBeVisible();
    expect(within(rows[1]).getByText("400")).toBeVisible();
    expect(rows[1]).toHaveTextContent("Watch Orbit.");
    expect(within(rows[0]).getByText("Read Atlas.").tagName).toBe("I");
    expect(within(rows[1]).getByText("Orbit").tagName).toBe("I");
    expect(rows[2]).toHaveTextContent("2 < 3 & 5 > 4");
    expect(within(rows[3]).getByText("Safe")).not.toHaveAttribute("onclick");
    expect(rows[3].querySelector("script, img, [onerror]")).toBeNull();
});

it("opens only the selected Game Over recap and preserves attempts, order and awards without filters", async () => {
    const fetchMock = vi.fn(async () => Response.json(selected));
    vi.stubGlobal("fetch", fetchMock);
    render(<RoomHistory controller={controller} gameId="selected" />);
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("View Game Stats"));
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
    }
    expect(document.querySelector("summary, select")).toBeNull();
    expect(Array.from(document.querySelectorAll(".history-clue > strong"), (e) => e.textContent)).toEqual([
        "300",
        "100",
        "200",
        "600",
        "",
    ]);
    expect(screen.queryByText("No ruling recorded")).toBeNull();
    expect(screen.getByText(/Sam · Guest 2 · 160 ms/)).toBeVisible();
    expect(screen.getByText(/Rae · 240 ms/)).toHaveTextContent("Won buzz");
    expectReadOnly();
    expect(within(screen.getByRole("region", { name: "Game awards" })).getByText("66.7% · 2/3 correct")).toBeVisible();
});

it("browses listing metadata, recaps, categories and roster independently without writes", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
        expect(init?.method ?? "GET").toBe("GET");
        const key = path.split("RoomHistory/")[1];
        if (key !== "Enabled") expect(init.headers).toEqual(controller.getAccessCodeHeaders());
        calls.push(key);
        const data: Record<string, unknown> = {
            Enabled: { enabled: true },
            Summaries: [
                { id: "selected", completedAt: "2026-07-19", recordedPlayDate: "2026-06-10", hasRecap: true },
                { id: "import", completedAt: "2026-06-11", recordedPlayDate: "2026-06-11", hasRecap: false },
            ],
            "Games/selected": selected,
            Roster: [players.a, { id: "different", name: "Rae" }],
            "Games/import": {
                ...selected,
                id: "import",
                players: {},
                clues: [{ ...selected.clues[0], buzzes: [], rulings: [] }],
            },
            Categories: [
                {
                    id: "selected",
                    playerIds: ["roster"],
                    completedAt: "2026-07-19",
                    recordedPlayDate: "2024-01-01",
                    titles: [" Space   Travel ", "space travel", "Art"],
                },
                { id: "import", playerIds: [], completedAt: "2026-02-10", titles: ["Space Travel"] },
            ],
        };
        return Response.json(data[key]);
    });
    render(<RoomHistory controller={controller} />);
    fireEvent.click(await screen.findByText("View Room History"));
    expect(screen.getByRole("status")).toHaveTextContent("Loading games");
    expect(await screen.findAllByRole("button", { name: /View recap/ })).toHaveLength(2);
    expect(calls).toEqual(["Enabled", "Summaries"]);

    expect(screen.queryByText(/clues/i)).toBeNull();
    fireEvent.change(screen.getByLabelText("Filter by date"), { target: { value: "2026-07-19" } });
    expect(screen.getByText("No completed games on this date.")).toBeVisible();
    fireEvent.change(screen.getByLabelText("Filter by date"), { target: { value: "2026-06-10" } });
    fireEvent.click(screen.getByRole("button", { name: /View recap/ }));
    const back = screen.getByRole("button", { name: /Back to games/ });
    expect(back).toHaveFocus();
    expect(screen.queryByRole("tab")).toBeNull();
    await screen.findByText("150 ms");
    expectReadOnly();
    fireEvent.click(back);
    expect(screen.getByRole("button", { name: /View recap/ })).toHaveFocus();
    expect(screen.getByLabelText("Filter by date")).toHaveValue("2026-06-10");
    fireEvent.click(screen.getByRole("tab", { name: "Categories" }));
    await screen.findByText(/3 appearances · 2 games · Last played/);
    expect(screen.getByText("Space Travel")).toBeVisible();
    fireEvent.change(screen.getByLabelText("Year played"), { target: { value: "2024" } });
    expect(screen.getByText(/2 appearances · 1 game · Last played/)).toHaveTextContent("2024");
    fireEvent.click(screen.getByText("Space Travel"));
    expect(screen.getAllByRole("button", { name: /View recap/ })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /View recap/ }));
    await screen.findByText("150 ms");
    fireEvent.click(screen.getByText(/Back to matching games/));
    expect(screen.getByRole("button", { name: /View recap/ })).toHaveFocus();
    fireEvent.click(screen.getByText(/Back to categories/));
    expect(screen.getByLabelText("Year played")).toHaveValue("2024");
    expect(screen.getByText("Space Travel").closest("button")).toHaveFocus();
    fireEvent.change(screen.getByLabelText("Year played"), { target: { value: "" } });
    fireEvent.click(screen.getByText("Space Travel"));
    fireEvent.click(screen.getAllByRole("button", { name: /View recap/ })[0]);
    await screen.findByText("Example");
    expect(screen.queryByText("Player results")).toBeNull();
    expect(screen.queryByText("No qualifying players")).toBeNull();
    fireEvent.click(screen.getByText(/Back to matching games/));
    fireEvent.click(screen.getByText(/Back to categories/));
    fireEvent.click(screen.getByRole("tab", { name: "Roster" }));
    fireEvent.click(await screen.findByText(/Rae · Player 2/));
    expect(screen.getByText(/No recorded games/)).toBeVisible();
    fireEvent.click(screen.getByText(/Back to roster/));
    fireEvent.click(screen.getByText(/Rae · Player 1/));
    await screen.findByText("Overall stats");
    expect(screen.getByText(/Final team scores/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /View recap/ }));
    await screen.findByText("150 ms");
    expectReadOnly();
    expect(calls).toEqual([
        "Enabled",
        "Summaries",
        "Games/selected",
        "Categories",
        "Games/import",
        "Roster",
        "Games/selected",
        "Games/selected",
    ]);
});

it("opens a legacy game in one click without a preliminary lookup", async () => {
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
    fireEvent.click(await screen.findByText("View Room History"));
    const legacy = await screen.findByText(/Undated game/);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    fireEvent.click(legacy);
    await screen.findByText("No recorded results for this game.");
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
    const launch = screen.getByText("View Game Stats");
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
    const launcher = screen.getByText("View Game Stats");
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
