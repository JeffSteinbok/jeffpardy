import * as React from "react";
import { Dialog, DialogContent, DialogTitle } from "@mui/material";
import { JeffpardyHostController } from "./JeffpardyHostController";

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
    categoryId: string;
    category: string;
    round: number;
    clue: string;
    playedAt: string;
    buzzes: Buzz[];
    rulings: Ruling[];
}

interface CompletedGame {
    id: string;
    completedAt: string;
    recordedPlayDate?: string;
    players: Record<string, RoomPlayer>;
    clues: PlayedClue[];
}

const guestId = "00000000-0000-0000-0000-000000000000";

export function RoomHistory({ controller, gameId }: { controller: JeffpardyHostController; gameId?: string }) {
    const [enabled, setEnabled] = React.useState(!!gameId);
    const [open, setOpen] = React.useState(false);
    const [games, setGames] = React.useState<CompletedGame[]>([]);
    const [roster, setRoster] = React.useState<RoomPlayer[]>([]);
    const [selected, setSelected] = React.useState(gameId ?? "");
    const [playerId, setPlayerId] = React.useState("");
    const [category, setCategory] = React.useState("");
    const [date, setDate] = React.useState("");
    const [error, setError] = React.useState("");
    const [loading, setLoading] = React.useState(false);

    React.useEffect(() => {
        if (!gameId) {
            void fetch("/api/RoomHistory/Enabled")
                .then((response) => response.json())
                .then((data) => setEnabled(data.enabled))
                .catch(() => {});
        }
    }, [gameId]);

    const request = async (path: string, body?: unknown) => {
        const result = await fetch("/api/RoomHistory/" + path, {
            headers: { ...controller.getAccessCodeHeaders(), "Content-Type": "application/json" },
            method: body === undefined ? "GET" : "PUT",
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        if (!result.ok) throw new Error("Room history request failed.");
        return result.status === 204 ? undefined : result.json();
    };

    const load = async () => {
        setLoading(true);
        setError("");
        try {
            const [history, players] = await Promise.all([request("Games"), request("Roster")]);
            setGames(history);
            setRoster(players);
            setSelected((current) => current || history[0]?.id || "");
        } catch {
            setError("Could not load room history.");
        } finally {
            setLoading(false);
        }
    };

    const save = async (path: string, body: unknown) => {
        try {
            await request(path, body);
            await load();
        } catch {
            setError("Could not save the change. Please retry.");
        }
    };

    const matchingGames = date
        ? games.filter((entry) =>
              entry.recordedPlayDate
                  ? entry.recordedPlayDate === date
                  : new Date(entry.completedAt).toDateString() === new Date(date + "T00:00:00").toDateString()
          )
        : games;
    const game = matchingGames.find((entry) => entry.id === selected);
    const players = Object.entries(game?.players ?? {});
    const playerName = (id: string | null, team: string) => (id ? game?.players[id]?.name ?? team : team);
    const reportPlayers = new Map<string, { name: string; slots: string[] }>();
    for (const [slot, player] of players) {
        const id = player.id === guestId ? slot : player.id;
        const entry = reportPlayers.get(id) ?? { name: player.name, slots: [] };
        entry.slots.push(slot);
        reportPlayers.set(id, entry);
    }

    const slots = reportPlayers.get(playerId)?.slots ?? [];
    const categoryNames = new Map(game?.clues.map((clue) => [clue.categoryId, clue.category]));
    const visibleClues = (game?.clues ?? [])
        .map((clue, index) => ({ clue, index }))
        .filter(
            ({ clue }) =>
                (!category || clue.categoryId === category) &&
                (!playerId || [...clue.buzzes, ...clue.rulings].some((item) => slots.includes(item.playerId)))
        );

    if (!enabled) return null;
    return (
        <>
            <button
                onClick={() => {
                    setOpen(true);
                    void load();
                }}
            >
                {gameId ? "Postgame stats" : "Room history and roster"}
            </button>
            <Dialog open={open} onClose={() => setOpen(false)} maxWidth="md" fullWidth>
                <DialogTitle>Room history and roster</DialogTitle>
                <DialogContent>
                    <button onClick={() => setOpen(false)}>Close</button>
                    {loading && <p role="status">Loading room history…</p>}
                    {error && <p role="alert">{error}</p>}
                    <h3>Saved players</h3>
                    <form
                        onSubmit={(event) => {
                            event.preventDefault();
                            const form = event.currentTarget;
                            const name = String(new FormData(form).get("name")).trim();
                            if (!name) return;
                            const id = crypto.randomUUID();
                            void save("Roster/" + id, { id, name });
                            form.reset();
                        }}
                    >
                        <label>
                            Player name <input name="name" required maxLength={80} />
                        </label>
                        <button type="submit">Add to roster</button>
                    </form>
                    <h3>Completed games</h3>
                    {games.length === 0 && !loading && <p>No completed games saved.</p>}
                    {games.length > 0 && (
                        <>
                            <label>
                                Date{" "}
                                <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
                            </label>{" "}
                            <label>
                                Game{" "}
                                <select
                                    value={game?.id ?? ""}
                                    onChange={(event) => {
                                        setSelected(event.target.value);
                                        setCategory("");
                                        setPlayerId("");
                                    }}
                                >
                                    <option value="">Choose a game</option>
                                    {matchingGames.map((entry) => (
                                        <option key={entry.id} value={entry.id}>
                                            {entry.recordedPlayDate ?? new Date(entry.completedAt).toLocaleString()}
                                        </option>
                                    ))}
                                </select>
                            </label>
                        </>
                    )}
                    {game && (
                        <>
                            <h3>Player summary</h3>
                            <ul>
                                {Array.from(reportPlayers, ([id, player]) => {
                                    const buzzes = game.clues
                                        .flatMap((clue) => clue.buzzes)
                                        .filter((buzz) => player.slots.includes(buzz.playerId));
                                    const rulings = game.clues
                                        .flatMap((clue) => clue.rulings)
                                        .filter((ruling) => player.slots.includes(ruling.playerId));
                                    return (
                                        <li key={id}>
                                            {player.name} buzzed {buzzes.length} times, won{" "}
                                            {buzzes.filter((buzz) => buzz.won).length}, and answered{" "}
                                            {rulings.filter((ruling) => ruling.correct === true).length} correctly and{" "}
                                            {rulings.filter((ruling) => ruling.correct === false).length} incorrectly.
                                            {rulings.some((ruling) => ruling.correct === null) &&
                                                " Some outcomes are unknown."}
                                        </li>
                                    );
                                })}
                            </ul>
                            <details>
                                <summary>Correct player selection</summary>
                                {players.map(([slot, player]) => (
                                    <form
                                        key={slot}
                                        onSubmit={(event) => {
                                            event.preventDefault();
                                            const data = new FormData(event.currentTarget);
                                            void save("Games/" + game.id + "/Players/" + encodeURIComponent(slot), {
                                                id: data.get("rosterId") || guestId,
                                                name: data.get("name"),
                                            });
                                        }}
                                    >
                                        <label>
                                            {player.name}{" "}
                                            <select
                                                name="rosterId"
                                                defaultValue={player.id === guestId ? "" : player.id}
                                            >
                                                <option value="">Guest</option>
                                                {roster.map((entry) => (
                                                    <option key={entry.id} value={entry.id}>
                                                        {entry.name}
                                                    </option>
                                                ))}
                                            </select>
                                        </label>
                                        <input
                                            name="name"
                                            aria-label="Guest name"
                                            defaultValue={player.name}
                                            maxLength={80}
                                        />
                                        <button type="submit">Save selection</button>
                                    </form>
                                ))}
                            </details>
                            <h3>Category and clue results</h3>
                            <label>
                                Category{" "}
                                <select value={category} onChange={(event) => setCategory(event.target.value)}>
                                    <option value="">All categories</option>
                                    {Array.from(categoryNames, ([id, name]) => (
                                        <option key={id} value={id}>
                                            {name}
                                        </option>
                                    ))}
                                </select>
                            </label>{" "}
                            <label>
                                Player{" "}
                                <select value={playerId} onChange={(event) => setPlayerId(event.target.value)}>
                                    <option value="">All players</option>
                                    {Array.from(reportPlayers, ([id, player]) => (
                                        <option key={id} value={id}>
                                            {player.name}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            <ul>
                                {Array.from(categoryNames, ([id, name]) => {
                                    const clues = visibleClues.filter(({ clue }) => clue.categoryId === id);
                                    if (!clues.length) return null;
                                    const rulings = clues
                                        .flatMap(({ clue }) => clue.rulings)
                                        .filter((ruling) => !playerId || slots.includes(ruling.playerId));
                                    return (
                                        <li key={id}>
                                            {name} · {clues.length} played ·{" "}
                                            {rulings.filter((r) => r.correct === true).length} correct ·{" "}
                                            {rulings.filter((r) => r.correct === false).length} incorrect ·{" "}
                                            {rulings.filter((r) => r.correct === null).length} unknown
                                        </li>
                                    );
                                })}
                            </ul>
                            {visibleClues.map(({ clue, index }) => {
                                return (
                                    <details key={index}>
                                        <summary>
                                            Round {clue.round + 1} · {clue.category} · {clue.clue}
                                        </summary>
                                        <p>
                                            Played {game.recordedPlayDate ?? new Date(clue.playedAt).toLocaleString()}
                                        </p>
                                        <ul>
                                            {clue.buzzes.map((buzz, slot) => (
                                                <li key={slot}>
                                                    {playerName(buzz.playerId, buzz.team)} buzzed in {buzz.milliseconds}{" "}
                                                    ms
                                                    {buzz.won && " and won"}
                                                    <form
                                                        key={buzz.playerId + String(buzz.won)}
                                                        onSubmit={(event) => {
                                                            event.preventDefault();
                                                            const data = new FormData(event.currentTarget);
                                                            void save(
                                                                "Games/" +
                                                                    game.id +
                                                                    "/Clues/" +
                                                                    index +
                                                                    "/Buzzes/" +
                                                                    slot,
                                                                {
                                                                    playerId: data.get("player"),
                                                                    won: data.has("won"),
                                                                }
                                                            );
                                                        }}
                                                    >
                                                        <select
                                                            aria-label="Buzz attribution"
                                                            name="player"
                                                            defaultValue={buzz.playerId}
                                                        >
                                                            {players.map(([id, player]) => (
                                                                <option key={id} value={id}>
                                                                    {player.name}
                                                                </option>
                                                            ))}
                                                        </select>{" "}
                                                        <label>
                                                            <input
                                                                type="checkbox"
                                                                name="won"
                                                                defaultChecked={buzz.won}
                                                            />{" "}
                                                            Won buzz
                                                        </label>{" "}
                                                        <button type="submit">Save buzz</button>
                                                    </form>
                                                </li>
                                            ))}
                                        </ul>
                                        {clue.rulings.length === 0 && <p>No ruling recorded.</p>}
                                        {[...clue.rulings, { playerId: null, team: "", correct: null }].map(
                                            (ruling) => (
                                                <form
                                                    key={ruling.team}
                                                    onSubmit={(event) => {
                                                        event.preventDefault();
                                                        const data = new FormData(event.currentTarget);
                                                        const team = (ruling.team || String(data.get("team"))).trim();
                                                        if (!team) return;
                                                        const outcome = data.get("outcome");
                                                        void save("Games/" + game.id + "/Clues/" + index + "/Rulings", {
                                                            team,
                                                            playerId: data.get("player") || null,
                                                            correct:
                                                                outcome === "unknown" ? null : outcome === "correct",
                                                        });
                                                    }}
                                                >
                                                    {ruling.team ? (
                                                        <strong>{ruling.team}</strong>
                                                    ) : (
                                                        <input
                                                            required
                                                            name="team"
                                                            maxLength={80}
                                                            aria-label="Team for new ruling"
                                                            placeholder="Team name"
                                                        />
                                                    )}{" "}
                                                    <select
                                                        aria-label="Answer attribution"
                                                        name="player"
                                                        defaultValue={ruling.playerId ?? ""}
                                                    >
                                                        <option value="">Team</option>
                                                        {players.map(([id, player]) => (
                                                            <option key={id} value={id}>
                                                                {player.name}
                                                            </option>
                                                        ))}
                                                    </select>{" "}
                                                    <select
                                                        aria-label="Outcome"
                                                        name="outcome"
                                                        defaultValue={
                                                            ruling.correct === null
                                                                ? "unknown"
                                                                : ruling.correct
                                                                ? "correct"
                                                                : "incorrect"
                                                        }
                                                    >
                                                        <option value="unknown">Unknown</option>
                                                        <option value="correct">Correct</option>
                                                        <option value="incorrect">Incorrect</option>
                                                    </select>
                                                    <button type="submit">
                                                        {ruling.team ? "Save ruling" : "Add ruling"}
                                                    </button>
                                                </form>
                                            )
                                        )}
                                    </details>
                                );
                            })}
                        </>
                    )}
                </DialogContent>
            </Dialog>
        </>
    );
}
