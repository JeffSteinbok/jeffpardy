import { CompletedGame, gameAwards, guestId, summarizeGame } from "./postgame";

// Optional preview fields. Current saved games contain neither a final scoreboard nor Daily Double flags.
type RecordWithResults = CompletedGame & {
    finalTeams?: { name: string; score: number; slots: string[] }[];
};
function teamResult(game: RecordWithResults, slots: string[]) {
    const teams = game.finalTeams;
    if (
        !teams ||
        teams.length < 2 ||
        teams.some((t) => !t.name || !Number.isSafeInteger(t.score) || !Array.isArray(t.slots)) ||
        new Set(teams.map((t) => t.name)).size !== teams.length
    )
        return;
    const mine = teams.filter((t) => slots.some((slot) => t.slots.includes(slot)));
    if (mine.length !== 1) return;
    const { score } = mine[0];
    const leaders = teams.filter((t) => t.score >= score);
    return {
        score,
        outcome: leaders.length === 1 ? "Win" : leaders.every((t) => t.score === score) ? "Tied first" : "Loss",
    };
}

export function overallStats(id: string, games: CompletedGame[]) {
    const categories = new Map<string, { name: string; correct: number; answers: number }>();
    const final = { correct: 0, answers: 0 };
    const daily = { correct: 0, answers: 0 };
    const awards = { fastest: 0, accurate: 0, shared: 0 };
    let correct = 0,
        answers = 0,
        timed = 0,
        totalMs = 0,
        fastest = Infinity,
        bestCorrect = 0,
        bestWins = 0;
    const results = new Map<string, ReturnType<typeof teamResult>>();
    for (const game of games) {
        if (!id || id === guestId || id.startsWith("guest:") || results.has(game.id)) continue;
        const players = summarizeGame(game);
        const player = players.get(id);
        if (!player) continue;
        results.set(game.id, teamResult(game, player.slots));
        correct += player.correct;
        answers += player.answers;
        bestCorrect = Math.max(bestCorrect, player.correct);
        bestWins = Math.max(bestWins, player.wins);
        fastest = Math.min(fastest, player.fastestMs ?? Infinity);
        const winners = gameAwards([...players.values()]);
        for (const key of ["fastest", "accurate"] as const) {
            if (!winners[key].includes(player)) continue;
            awards[key]++;
            if (winners[key].length > 1) awards.shared++;
        }
        for (const clue of game.clues) {
            for (const buzz of clue.buzzes) {
                if (
                    buzz.won === true &&
                    player.slots.includes(buzz.playerId) &&
                    Number.isSafeInteger(buzz.milliseconds) &&
                    buzz.milliseconds > 0
                ) {
                    timed++;
                    totalMs += buzz.milliseconds;
                }
            }
            for (const ruling of clue.rulings) {
                if (!player.slots.includes(ruling.playerId) || typeof ruling.correct !== "boolean") continue;
                const special =
                    clue.round === 2 ? final : "dailyDouble" in clue && clue.dailyDouble === true ? daily : undefined;
                if (special) {
                    special.answers++;
                    special.correct += Number(ruling.correct);
                }
                const name = clue.category?.trim().replace(/\s+/g, " ");
                if (!name) continue;
                const key = name.toLowerCase();
                const category = categories.get(key) ?? { name, correct: 0, answers: 0 };
                category.answers++;
                category.correct += Number(ruling.correct);
                categories.set(key, category);
            }
        }
    }
    const teams = [...results.values()].filter(Boolean);
    const scores = teams.map((t) => t.score);
    return {
        games: results.size,
        answers,
        correct,
        timed,
        fastest: timed ? fastest : undefined,
        average: timed ? Math.round(totalMs / timed) : undefined,
        bestCorrect: answers ? bestCorrect : undefined,
        bestWins: bestWins || undefined,
        awards,
        daily,
        final,
        categories: [...categories.values()]
            .filter((c) => c.correct)
            .sort((a, b) => b.correct - a.correct || a.answers - b.answers || a.name.localeCompare(b.name))
            .slice(0, 3),
        results,
        scores,
        wins: teams.filter((t) => t.outcome === "Win").length,
        ties: teams.filter((t) => t.outcome === "Tied first").length,
        high: scores.length ? Math.max(...scores) : undefined,
        mean: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : undefined,
    };
}

export async function loadOverall(
    id: string,
    ids: string[],
    headers: HeadersInit,
    signal: AbortSignal,
    recent?: CompletedGame
) {
    const games: CompletedGame[] = [];
    // Bound outstanding reads even for a long-running room. Input is newest first.
    for (let i = 0; i < ids.length; i += 4) {
        signal.throwIfAborted();
        games.push(
            ...(await Promise.all(
                ids.slice(i, i + 4).map(async (key) => {
                    if (recent?.id === key) return recent;
                    const response = await fetch("/api/RoomHistory/Games/" + encodeURIComponent(key), {
                        headers,
                        signal,
                    });
                    if (!response.ok) throw Error();
                    const game: CompletedGame = await response.json();
                    if (game.id !== key) throw Error();
                    return game;
                })
            ))
        );
    }
    return overallStats(id, games);
}
