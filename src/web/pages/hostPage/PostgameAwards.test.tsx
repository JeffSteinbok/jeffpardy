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

it("uses the selected game, ignores report filters and refreshes both awards after a correction", async () => {
    const game = {
        id: "selected",
        completedAt: "2026-01-01",
        players: { ...players },
        clues: [clue("a", true, 150), clue("b", true), clue("a", false)],
    };
    const other = { ...game, id: "older", clues: [] };
    const fetchMock = vi.fn(async (path: string, options: RequestInit) => {
        if (options.method === "PUT") {
            game.players.a = JSON.parse(String(options.body));
            return new Response(null, { status: 204 });
        }
        return Response.json(path.endsWith("Games") ? [other, game] : []);
    });
    vi.stubGlobal("fetch", fetchMock);
    const controller = { getAccessCodeHeaders: () => ({}) } as JeffpardyHostController;
    render(<RoomHistory controller={controller} gameId="selected" />);
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("View Stats"));
    const region = () => within(screen.getByRole("region", { name: "Game awards" }));
    await screen.findByText("150 ms");
    expect(region().getByText("66.7% · 2/3 correct")).toBeVisible();
    expect(screen.queryByLabelText("Player name")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Category")).not.toBeInTheDocument();
    expect(screen.getByRole("table", { name: "Player results" })).toBeVisible();
    fireEvent.click(screen.getByText("Clue results and corrections"));
    fireEvent.change(await screen.findByLabelText(/^Player$/), { target: { value: "guest:c" } });
    expect(region().getAllByText("Rae")).toHaveLength(2);
    fireEvent.click(screen.getByText("Correct player selection"));
    fireEvent.change((await screen.findAllByLabelText("Rae"))[0], { target: { value: "" } });
    fireEvent.change(screen.getAllByLabelText("Guest name")[0], { target: { value: "Jo" } });
    fireEvent.click(screen.getAllByText("Save selection")[0]);
    await screen.findByText("No qualifying players");
    expect(region().getByText("Jo")).toBeVisible();
    fireEvent.click(screen.getByRole("tab", { name: "Games" }));
    fireEvent.click(screen.getByRole("button", { name: /0 clues/ }));
    expect(region().getAllByText("No qualifying players")).toHaveLength(2);
});

it("opens the game browser from room history and keeps roster editing separate", async () => {
    const game = {
        id: "archived",
        recordedPlayDate: "2026-06-10",
        completedAt: "2026-07-19",
        players,
        clues: [clue("a", null, 210)],
    };
    const fetchMock = vi.fn(async (path: string, options?: RequestInit) => {
        if (options?.method === "PUT") return new Response(null, { status: 204 });
        if (path.endsWith("Enabled")) return Response.json({ enabled: true });
        return Response.json(path.endsWith("Games") ? [game] : [players.a]);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<RoomHistory controller={{ getAccessCodeHeaders: () => ({}) } as JeffpardyHostController} />);
    fireEvent.click(await screen.findByText("Room history and roster"));
    expect(screen.getByRole("tab", { name: "Games" })).toHaveAttribute("aria-selected", "true");
    await screen.findByText("View recap ›");
    fireEvent.change(screen.getByLabelText("Filter by date"), { target: { value: "2026-07-19" } });
    expect(screen.getByText("No completed games on this date.")).toBeVisible();
    fireEvent.click(screen.getByText("Clear date"));
    fireEvent.click(screen.getByText("View recap ›"));
    expect(screen.getByText("210 ms")).toBeVisible();
    expect(screen.queryByRole("tab", { name: "Recap" })).toBeNull();
    const back = screen.getByRole("button", { name: /Back to games/ });
    expect(back).toHaveFocus();
    fireEvent.click(back);
    expect(screen.getByText("View recap ›").closest("button")).toHaveFocus();
    fireEvent.click(screen.getByRole("tab", { name: "Roster" }));
    expect(screen.queryByText("210 ms")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Rename Rae" }));
    fireEvent.change(screen.getByLabelText("Player name"), { target: { value: "Ray" } });
    fireEvent.click(screen.getByText("Save name"));
    await screen.findByText("Change saved.");
    expect(fetchMock).toHaveBeenCalledWith(
        "/api/RoomHistory/Roster/roster",
        expect.objectContaining({ method: "PUT", body: JSON.stringify({ id: "roster", name: "Ray" }) })
    );
});

it("never substitutes another game for a missing postgame record, including on reopen", async () => {
    const game = { id: "other", completedAt: "2026-07-19", players, clues: [clue("a", true, 123)] };
    vi.stubGlobal("fetch", async (path: string) => Response.json(path.endsWith("Games") ? [game] : []));
    render(
        <RoomHistory controller={{ getAccessCodeHeaders: () => ({}) } as JeffpardyHostController} gameId="missing" />
    );
    const launch = screen.getByText("View Stats");
    fireEvent.click(launch);
    await screen.findByText("Refresh");
    expect(screen.queryByText("123 ms")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Games" }));
    fireEvent.click(screen.getByText("View recap ›"));
    expect(screen.getByText("123 ms")).toBeVisible();
    fireEvent.click(screen.getByText("Close"));
    fireEvent.click(launch);
    await screen.findByText("Refresh");
    expect(screen.queryByText("123 ms")).not.toBeInTheDocument();
});

it("uses device width only while the dialog is open and respects an existing viewport", async () => {
    vi.stubGlobal("fetch", async () => Response.json([]));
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
