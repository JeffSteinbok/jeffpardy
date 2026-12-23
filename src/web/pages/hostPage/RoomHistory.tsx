import * as React from "react";
import { Dialog, DialogContent, DialogTitle, Tab, Tabs, useMediaQuery } from "@mui/material";
import "./RoomHistory.css";
import { JeffpardyHostController } from "./JeffpardyHostController";

import { PlayerSummary, CompletedGame, guestId, RoomPlayer, summarizeGame } from "./postgame";
import { PostgameAwards } from "./PostgameAwards";

export type { RoomPlayer } from "./postgame";

const gameDay = (game: CompletedGame) =>
    new Date(game.recordedPlayDate ? game.recordedPlayDate + "T00:00:00" : game.completedAt);

const gameLabel = (game: CompletedGame) =>
    gameDay(game).toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
    }) +
    (game.recordedPlayDate
        ? ""
        : " · " +
          gameDay(game).toLocaleTimeString(undefined, {
              hour: "numeric",
              minute: "2-digit",
          })) +
    ` · ${game.clues.length} ${game.clues.length === 1 ? "clue" : "clues"}`;

function PlayerResults({ players, narrow }: { players: PlayerSummary[]; narrow: boolean }) {
    const labels = ["Buzzes", "Won", "Correct", "Incorrect", "Unknown"];
    const counts = (p: PlayerSummary) => [p.buzzes, p.wins, p.correct, p.answers - p.correct, p.unknown];
    if (!players.length) return <p>No players recorded for this game.</p>;
    if (narrow)
        return (
            <ul className="history-player-list">
                {players.map((player) => (
                    <li key={player.id}>
                        <strong>{player.name}</strong>
                        <dl>
                            {counts(player).map((value, index) => (
                                <div key={labels[index]}>
                                    <dt>{labels[index]}</dt>
                                    <dd>{value}</dd>
                                </div>
                            ))}
                        </dl>
                    </li>
                ))}
            </ul>
        );
    return (
        <table aria-label="Player results">
            <thead>
                <tr>
                    <th scope="col">Player</th>
                    {labels.map((label) => (
                        <th key={label} scope="col">
                            {label}
                        </th>
                    ))}
                </tr>
            </thead>
            <tbody>
                {players.map((player) => (
                    <tr key={player.id}>
                        <th scope="row">{player.name}</th>
                        {counts(player).map((value, index) => (
                            <td key={labels[index]}>{value}</td>
                        ))}
                    </tr>
                ))}
            </tbody>
        </table>
    );
}

function HistoryDisclosure({ summary, children }: { summary: string; children: React.ReactNode }) {
    const [expanded, setExpanded] = React.useState(false);
    return (
        <details onToggle={(event) => setExpanded(event.currentTarget.open)}>
            <summary tabIndex={0}>{summary}</summary>
            {expanded && children}
        </details>
    );
}

const sections = { games: "Games", roster: "Roster" };
type View = keyof typeof sections | "recap";

export function RoomHistory({
    controller,
    gameId,
    onEnabled,
}: {
    controller: JeffpardyHostController;
    gameId?: string;
    onEnabled?: () => void;
}) {
    const narrow = useMediaQuery("(max-width:600px)");
    const id = React.useId();
    const [view, setView] = React.useState<View>(gameId ? "recap" : "games");
    const [editing, setEditing] = React.useState<RoomPlayer | null>(null);
    const [draftName, setDraftName] = React.useState("");
    const nameInput = React.useRef<HTMLInputElement>(null);
    const saving = React.useRef(false);
    const [notice, setNotice] = React.useState("");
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

    React.useLayoutEffect(() => {
        // Host.cshtml leaves the desktop board scaled to fit. Use the phone width only while reading history.
        if (!open || document.querySelector('meta[name="viewport"]')) return;
        const viewport = document.createElement("meta");
        viewport.name = "viewport";
        viewport.content = "width=device-width, initial-scale=1";
        document.head.appendChild(viewport);
        return () => {
            // Removing the element alone leaves Chromium zoomed into the board.
            viewport.content = "";
            viewport.remove();
        };
    }, [open]);

    React.useEffect(() => {
        if (!gameId) {
            void fetch("/api/RoomHistory/Enabled")
                .then((response) => response.json())
                .then((data) => {
                    setEnabled(data.enabled);
                    if (data.enabled) onEnabled?.();
                })
                .catch(() => {});
        }
    }, [gameId, onEnabled]);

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
        } catch {
            setError("Could not load room history.");
        } finally {
            setLoading(false);
        }
    };

    const save = async (path: string, body: unknown, onSaved?: () => void) => {
        if (saving.current) return;
        saving.current = true;
        setError("");
        setNotice("Saving…");
        try {
            await request(path, body);
            onSaved?.();
            await load();
            setNotice("Change saved.");
        } catch {
            setNotice("");
            setError("Could not save the change. Please retry.");
        } finally {
            saving.current = false;
        }
    };

    const matchingGames = games.filter(
        (entry) => !date || gameDay(entry).toDateString() === new Date(date + "T00:00:00").toDateString()
    );
    matchingGames.sort((left, right) => gameDay(right).getTime() - gameDay(left).getTime());
    const game = games.find((entry) => entry.id === selected);
    const section = view === "recap" ? "games" : view;
    const backButton = React.useRef<HTMLButtonElement>(null);
    const selectedButton = React.useRef<HTMLButtonElement>(null);
    const filter = React.useRef<HTMLInputElement>(null);
    const returnToGames = () => {
        setView("games");
        setNotice("");
    };
    const previousView = React.useRef<View>(view);
    React.useLayoutEffect(() => {
        if (open && view === "recap") backButton.current?.focus();
        if (open && view === "games" && previousView.current === "recap")
            (selectedButton.current ?? filter.current)?.focus();
        previousView.current = view;
    }, [view, open]);
    const resetClueFilters = () => {
        setPlayerId("");
        setCategory("");
    };
    const players = Object.entries(game?.players ?? {});
    const playerName = (id: string | null, team: string) => (id ? game?.players[id]?.name ?? team : team);
    const reportPlayers = React.useMemo(() => summarizeGame(game), [game]);
    const results = Array.from(reportPlayers.values());
    const filteredPlayer = reportPlayers.get(playerId);
    const slots = filteredPlayer?.slots ?? [];
    const categoryNames = new Map(game?.clues.map((clue) => [clue.categoryId, clue.category]));
    const visibleClues = (game?.clues ?? [])
        .map((clue, index) => ({ clue, index }))
        .filter(
            ({ clue }) =>
                (!category || clue.categoryId === category) &&
                (!filteredPlayer ||
                    [...clue.buzzes, ...clue.rulings].some((item) => item.playerId && slots.includes(item.playerId)))
        );

    if (!enabled) return null;
    return (
        <>
            <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => {
                    setGames([]);
                    setOpen(true);
                    setNotice("");
                    setEditing(null);
                    setDraftName("");
                    setView(gameId ? "recap" : "games");
                    setDate("");
                    setSelected(gameId ?? "");
                    resetClueFilters();
                    void load();
                }}
            >
                {gameId && (
                    <svg
                        width="1em"
                        height="1em"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth="4"
                        strokeLinecap="round"
                        aria-hidden="true"
                    >
                        <path d="M5 20v-7M12 20V4M19 20V9" />
                    </svg>
                )}
                {gameId ? "View Stats" : "Room history and roster"}
            </button>
            <Dialog
                className="room-history-modal"
                onKeyDown={(event) => {
                    if (event.key !== "Escape") event.stopPropagation();
                }}
                open={open}
                onClose={() => setOpen(false)}
                aria-labelledby={id + "-title"}
                maxWidth="md"
                fullWidth
                fullScreen={narrow}
                PaperProps={{ className: "room-history" }}
            >
                <DialogTitle id={id + "-title"} className="room-history-title">
                    <span className="jeffpardy-label">{view === "recap" ? "Game recap" : "Room history"}</span>
                    <button type="button" autoFocus onClick={() => setOpen(false)}>
                        Close
                    </button>
                </DialogTitle>
                <Tabs
                    value={section}
                    onChange={(_, value) => {
                        setView(value);
                        setNotice("");
                    }}
                    aria-label="Room history sections"
                >
                    {Object.entries(sections).map(([key, label]) => (
                        <Tab
                            component="button"
                            key={key}
                            value={key}
                            onClick={key === "games" && view === "recap" ? returnToGames : undefined}
                            label={label}
                            id={id + "-" + key + "-tab"}
                            aria-controls={id + "-" + key}
                        />
                    ))}
                </Tabs>
                <DialogContent
                    key={view}
                    dividers
                    role="tabpanel"
                    id={id + "-" + section}
                    aria-labelledby={id + "-" + section + "-tab"}
                    tabIndex={0}
                >
                    {loading && !notice && <p role="status">Loading room history…</p>}
                    {error && (
                        <p role="alert">
                            {error} <button onClick={() => void load()}>Retry loading</button>
                        </p>
                    )}
                    <div role="status" className="room-history-status">
                        {notice}
                    </div>
                    {view === "roster" && (
                        <section>
                            <h3>{editing ? "Rename " + editing.name : "Add a saved player"}</h3>
                            <form
                                onSubmit={(event) => {
                                    event.preventDefault();
                                    const name = draftName.trim();
                                    if (!name) return;
                                    const playerKey = editing?.id ?? crypto.randomUUID();
                                    void save("Roster/" + playerKey, { id: playerKey, name }, () => {
                                        setDraftName("");
                                        setEditing(null);
                                        nameInput.current?.focus();
                                    });
                                }}
                            >
                                <label className="room-history-field">
                                    Player name
                                    <input
                                        ref={nameInput}
                                        value={draftName}
                                        onChange={(event) => setDraftName(event.target.value)}
                                        required
                                        maxLength={80}
                                    />
                                </label>
                                <button type="submit" disabled={!draftName.trim()}>
                                    {editing ? "Save name" : "Add to roster"}
                                </button>
                                {editing && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setEditing(null);
                                            setDraftName("");
                                            nameInput.current?.focus();
                                        }}
                                    >
                                        Cancel
                                    </button>
                                )}
                            </form>
                            <h3>Roster ({roster.length})</h3>
                            {!roster.length && !loading && !error && <p>No saved players yet.</p>}
                            <ul className="room-history-roster">
                                {roster.map((player) => (
                                    <li key={player.id}>
                                        <span>{player.name}</span>
                                        <button
                                            type="button"
                                            aria-label={"Rename " + player.name}
                                            onClick={() => {
                                                setEditing(player);
                                                setDraftName(player.name);
                                                nameInput.current?.focus();
                                            }}
                                        >
                                            Rename
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}
                    {view === "games" && (
                        <section>
                            <div className="room-history-controls">
                                <label className="room-history-field">
                                    Filter by date
                                    <input
                                        ref={filter}
                                        type="date"
                                        value={date}
                                        onChange={(event) => setDate(event.target.value)}
                                    />
                                </label>
                                {date && <button onClick={() => setDate("")}>Clear date</button>}
                            </div>
                            <h3>Completed games</h3>
                            {!matchingGames.length && !loading && !error && (
                                <p>{date ? "No completed games on this date." : "No completed games saved yet."}</p>
                            )}
                            <ul className="room-history-games">
                                {matchingGames.map((entry) => (
                                    <li key={entry.id}>
                                        <button
                                            ref={entry.id === selected ? selectedButton : undefined}
                                            onClick={() => {
                                                setSelected(entry.id);
                                                resetClueFilters();
                                                setView("recap");
                                            }}
                                        >
                                            {gameLabel(entry)} <span>View recap ›</span>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}
                    {view === "recap" && (
                        <button ref={backButton} onClick={returnToGames}>
                            ← Back to games
                        </button>
                    )}
                    {view === "recap" && !game && !loading && !error && (
                        <p>
                            Stats for this game are not available yet.{" "}
                            <button onClick={() => void load()}>Refresh</button>
                        </p>
                    )}
                    {view === "recap" && game && (
                        <div key={game.id}>
                            <p className="history-date">{gameLabel(game)}</p>
                            {!error && <PostgameAwards players={results} />}
                            <h3>Player results</h3>
                            <PlayerResults players={results} narrow={narrow} />
                            <HistoryDisclosure summary="Clue results and corrections">
                                <div className="room-history-controls">
                                    <div className="room-history-field">
                                        <label htmlFor={id + "-category"}>Category</label>
                                        <select
                                            id={id + "-category"}
                                            value={category}
                                            onChange={(event) => setCategory(event.target.value)}
                                        >
                                            <option value="">All categories</option>
                                            {Array.from(categoryNames, ([id, name]) => (
                                                <option key={id} value={id}>
                                                    {name}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                    <div className="room-history-field">
                                        <label htmlFor={id + "-player"}>Player</label>
                                        <select
                                            id={id + "-player"}
                                            value={filteredPlayer ? playerId : ""}
                                            onChange={(event) => setPlayerId(event.target.value)}
                                        >
                                            <option value="">All players</option>
                                            {Array.from(reportPlayers, ([id, player]) => (
                                                <option key={id} value={id}>
                                                    {player.name}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                </div>
                                {visibleClues.length === 0 && (
                                    <p>
                                        {game.clues.length
                                            ? "No clues match these filters."
                                            : "No clues recorded for this game."}
                                    </p>
                                )}
                                <ul className="room-history-categories">
                                    {Array.from(categoryNames, ([id, name]) => {
                                        const clues = visibleClues.filter(({ clue }) => clue.categoryId === id);
                                        if (!clues.length) return null;
                                        const rulings = clues
                                            .flatMap(({ clue }) => clue.rulings)
                                            .filter(
                                                (ruling) =>
                                                    !filteredPlayer ||
                                                    (ruling.playerId && slots.includes(ruling.playerId))
                                            );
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
                                        <HistoryDisclosure
                                            key={index}
                                            summary={`Round ${clue.round + 1} · ${clue.category} · ${clue.clue}`}
                                        >
                                            <p>
                                                Played{" "}
                                                {game.recordedPlayDate ?? new Date(clue.playedAt).toLocaleString()}
                                            </p>
                                            <ul>
                                                {clue.buzzes.map((buzz, slot) => (
                                                    <li key={slot}>
                                                        {playerName(buzz.playerId, buzz.team)} buzzed in{" "}
                                                        {buzz.milliseconds} ms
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
                                                            const team = (
                                                                ruling.team || String(data.get("team"))
                                                            ).trim();
                                                            if (!team) return;
                                                            const outcome = data.get("outcome");
                                                            void save(
                                                                "Games/" + game.id + "/Clues/" + index + "/Rulings",
                                                                {
                                                                    team,
                                                                    playerId: data.get("player") || null,
                                                                    correct:
                                                                        outcome === "unknown"
                                                                            ? null
                                                                            : outcome === "correct",
                                                                }
                                                            );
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
                                        </HistoryDisclosure>
                                    );
                                })}
                            </HistoryDisclosure>
                            {players.length > 0 && (
                                <HistoryDisclosure summary="Correct player selection">
                                    {players.map(([slot, player]) => (
                                        <form
                                            key={slot + player.id + player.name}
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
                                </HistoryDisclosure>
                            )}
                        </div>
                    )}
                </DialogContent>
            </Dialog>
        </>
    );
}
