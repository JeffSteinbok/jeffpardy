export interface RoomPlayer {
    id: string;
    name: string;
}

interface Ruling {
    playerId: string | null;
    team: string;
    correct: boolean | null;
}

interface Buzz {
    playerId: string;
    team: string;
    milliseconds: number;
    won: boolean;
}

interface PlayedClue {
    points?: number;
    clueId?: string;
    categoryId: string;
    category: string;
    round: number;
    clue: string;
    playedAt: string;
    buzzes: Buzz[];
    rulings: Ruling[];
}

export interface CompletedGame {
    id: string;
    completedAt: string;
    recordedPlayDate?: string;
    players: Record<string, RoomPlayer>;
    clues: PlayedClue[];
}

export const guestId = "00000000-0000-0000-0000-000000000000";

export interface PlayerSummary {
    id: string;
    name: string;
    slots: string[];
    buzzes: number;
    wins: number;
    fastestMs?: number;
    answers: number;
    correct: number;
    unknown: number;
}

export function summarizeGame(game?: Pick<CompletedGame, "players" | "clues">) {
    const players = new Map<string, PlayerSummary>();
    const bySlot = new Map<string, PlayerSummary>();
    if (!game) return players;

    for (const [slot, player] of Object.entries(game.players)) {
        const id = player.id === guestId ? "guest:" + slot : player.id;
        const summary: PlayerSummary = players.get(id) ?? {
            id,
            name: player.name,
            slots: [],
            buzzes: 0,
            wins: 0,
            answers: 0,
            correct: 0,
            unknown: 0,
        };
        summary.slots.push(slot);
        players.set(id, summary);
        bySlot.set(slot, summary);
    }

    for (const clue of game.clues) {
        for (const buzz of clue.buzzes) {
            const player = bySlot.get(buzz.playerId);
            if (!player) continue;
            player.buzzes++;
            if (buzz.won !== true) continue;
            player.wins++;
            // Missing integer times in imported records can deserialize as zero.
            if (Number.isSafeInteger(buzz.milliseconds) && buzz.milliseconds > 0) {
                player.fastestMs = Math.min(player.fastestMs ?? Infinity, buzz.milliseconds);
            }
        }
        for (const ruling of clue.rulings) {
            const player = bySlot.get(ruling.playerId);
            if (!player) continue;
            if (typeof ruling.correct !== "boolean") {
                player.unknown++;
                continue;
            }
            player.answers++;
            if (ruling.correct) player.correct++;
        }
    }
    return players;
}

export const minimumAnswers = 3;

export function gameAwards(players: PlayerSummary[]) {
    const timed = players.filter((player) => player.fastestMs !== undefined);
    const bestTime = Math.min(...timed.map((player) => player.fastestMs));
    const eligible = players.filter((player) => player.answers >= minimumAnswers && player.correct > 0);
    const accuracy = (player: PlayerSummary) => player.correct / player.answers;
    const bestRate = Math.max(...eligible.map(accuracy));
    return {
        fastest: timed.filter((player) => player.fastestMs === bestTime),
        accurate: eligible.filter((player) => accuracy(player) === bestRate),
    };
}
