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
    fireEvent.click(screen.getByText("Postgame stats"));
    const region = () => within(screen.getByRole("region", { name: "Game awards" }));
    await screen.findByText("150 ms");
    expect(region().getByText("66.7% · 2/3 correct")).toBeVisible();
    fireEvent.change(screen.getByLabelText(/^Player$/), { target: { value: "guest:c" } });
    expect(region().getAllByText("Rae")).toHaveLength(2);
    fireEvent.change(screen.getAllByLabelText("Rae")[0], { target: { value: "" } });
    fireEvent.change(screen.getAllByLabelText("Guest name")[0], { target: { value: "Jo" } });
    fireEvent.click(screen.getAllByText("Save selection")[0]);
    await screen.findByText("No qualifying players");
    expect(region().getByText("Jo")).toBeVisible();
    fireEvent.change(screen.getByLabelText(/^Game$/), { target: { value: "older" } });
    expect(region().getAllByText("No qualifying players")).toHaveLength(2);
});
