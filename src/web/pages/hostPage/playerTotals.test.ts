import { afterEach, expect, it, vi } from "vitest";
import { loadOverall, overallStats } from "./playerTotals";
import { guestId } from "./postgame";

const players = {
    a: { name: "Lee", id: "saved" },
    b: { name: "Renamed", id: "saved" },
    c: { name: "Lee", id: guestId },
    d: { name: "Lee", id: "other" },
};
function clue(playerId: string | null, correct: boolean | null, milliseconds: number, won = true, round = 1) {
    return {
        playedAt: "2026-01-01",
        categoryId: "one",
        category: "World   History",
        round,
        clue: "Example",
        buzzes: playerId ? [{ playerId, won, milliseconds, team: "Red" }] : [],
        rulings: [{ playerId, correct, team: "Red" }],
    };
}
const first = {
    id: "first",
    completedAt: "2026-01-01",
    players,
    clues: [
        { ...clue("a", true, 200), dailyDouble: true },
        clue("b", false, 100),
        clue("a", true, 1, false),
        clue("b", null, 0),
        clue("c", true, 100),
        clue("d", true, 180),
        clue(null, true, 0, false, 2),
    ],
};
const second = { ...first, id: "second", clues: [{ ...clue("b", true, 600, true, 2), category: " world history " }] };
it("combines reconnects and positive timed wins, excludes guests, unknowns and team-only rulings", () => {
    const totals = overallStats("saved", [first, first, second]);
    expect(totals).toMatchObject({
        games: 2,
        answers: 4,
        correct: 3,
        timed: 3,
        fastest: 100,
        average: 300,
        bestCorrect: 2,
        bestWins: 3,
        awards: { fastest: 2, accurate: 1, shared: 1 },
        final: { answers: 1, correct: 1 },
        daily: { answers: 1, correct: 1 },
        categories: [{ name: "World History", answers: 4, correct: 3 }],
        scores: [],
        mean: undefined,
        high: undefined,
    });
    for (const id of [guestId, "guest:c", "missing", ""]) expect(overallStats(id, [first]).games).toBe(0);
});
it("preserves known zeroes and omits unavailable times and scores", () => {
    expect(overallStats("saved", [{ ...first, clues: [clue("a", false, -1)] }])).toMatchObject({
        answers: 1,
        correct: 0,
        bestCorrect: 0,
        average: undefined,
        fastest: undefined,
        high: undefined,
    });
    expect(overallStats("saved", [{ ...first, clues: [] }]).bestCorrect).toBeUndefined();
});
it("separates outright wins and tied first, skipping incomplete or conflicting team data", () => {
    function game(id: string, score: number, slots = ["d"]) {
        return {
            ...first,
            id,
            finalTeams: [
                { name: "Red", score, slots: ["a"] },
                { name: "Blue", score: 0, slots },
            ],
        };
    }
    const totals = overallStats("saved", [
        game("win", 300),
        game("tie", 0),
        game("loss", -120),
        game("mixed", 1000, ["b"]),
        game("missing", NaN),
        first,
    ]);
    expect(totals).toMatchObject({ games: 6, scores: [300, 0, -120], wins: 1, ties: 1, mean: 60, high: 300 });
});
afterEach(() => vi.unstubAllGlobals());
it.each([401, 403, 404, 200])(
    "rejects unavailable or mismatched details (%i) without falling back to bulk history",
    async (status) => {
        const get = vi.fn(async () => Response.json(second, { status }));
        vi.stubGlobal("fetch", get);
        const headers = { "X-Access-Code": "test" };
        const { signal } = new AbortController();
        await expect(loadOverall("saved", ["first"], headers, signal)).rejects.toThrow();
        expect(get).toHaveBeenCalledExactlyOnceWith("/api/RoomHistory/Games/first", { headers, signal });
    }
);
