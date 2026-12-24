import * as React from "react";
import { CircularProgress, Dialog, DialogContent, DialogTitle, Tab, Tabs, useMediaQuery } from "@mui/material";
import "./RoomHistory.css";
import type { JeffpardyHostController } from "./JeffpardyHostController";
import { PlayerSummary, CompletedGame, RoomPlayer, summarizeGame } from "./postgame";
import { PostgameAwards } from "./PostgameAwards";
export type { RoomPlayer } from "./postgame";

type Played = Pick<CompletedGame, "completedAt" | "recordedPlayDate">;
type Summary =
    | (Played & { id: string; hasRecap: boolean })
    | { id: string; completedAt: null; recordedPlayDate: null; hasRecap: null };
type CategoryGame = Played & { titles: string[] };
const gameDay = (game: Played) =>
    new Date(game.recordedPlayDate ? game.recordedPlayDate + "T00:00:00" : game.completedAt);
const dateLabel = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" }).format;
const timeLabel = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format;
const gameLabel = (game: Played) =>
    dateLabel(gameDay(game)) + (game.recordedPlayDate ? "" : " · " + timeLabel(gameDay(game)));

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

type Clue = CompletedGame["clues"][number];
function points(clue: Clue) {
    if (clue.round === 2) return "Final";
    const prefix = clue.categoryId + "/";
    const index =
        clue.categoryId.startsWith("archive:") && clue.clueId?.startsWith(prefix)
            ? clue.clueId.slice(prefix.length)
            : "";
    return clue.points ?? (/^\d+$/.test(index) ? (Number(index) + 1) * 100 * (clue.round + 1) : "—");
}

const roundNames = ["Jeffpardy", "Super Jeffpardy", "Final Jeffpardy"];
const categoryKey = (clue: Clue) => clue.round + "/" + clue.categoryId;

function Recap({ game }: { game: CompletedGame }) {
    const narrow = useMediaQuery("(max-width:600px)");
    const [player, setPlayer] = React.useState("");
    const [category, setCategory] = React.useState("");
    const players = React.useMemo(() => summarizeGame(game), [game]);
    const results = Array.from(players.values());
    const slots = players.get(player)?.slots;
    const names = new Map(game.clues.map((c) => [categoryKey(c), c]));
    const rounds = new Map<number, Map<string, Clue[]>>();
    for (const clue of game.clues) {
        if (category && category !== categoryKey(clue)) continue;
        if (slots && ![...clue.buzzes, ...clue.rulings].some((a) => a.playerId && slots.includes(a.playerId))) continue;
        if (!rounds.has(clue.round)) rounds.set(clue.round, new Map());
        const categories = rounds.get(clue.round)!;
        if (!categories.has(clue.categoryId)) categories.set(clue.categoryId, []);
        categories.get(clue.categoryId)!.push(clue);
    }
    const name = (id: string | null, team: string) => (id ? game.players[id]?.name ?? team : team);
    return (
        <>
            <PostgameAwards players={results} />
            <h3>Player results</h3>
            <PlayerResults players={results} narrow={narrow} />
            <h3>Clue results</h3>
            <div className="room-history-controls">
                <label className="room-history-field">
                    Category
                    <select value={category} onChange={(e) => setCategory(e.target.value)}>
                        <option value="">All categories</option>
                        {roundNames.map((label, round) => {
                            const options = Array.from(names).filter(([, clue]) => clue.round === round);
                            return (
                                options.length > 0 && (
                                    <optgroup key={label} label={label}>
                                        {options.map(([key, clue]) => (
                                            <option key={key} value={key}>
                                                {clue.category}
                                            </option>
                                        ))}
                                    </optgroup>
                                )
                            );
                        })}
                    </select>
                </label>
                <label className="room-history-field">
                    Player
                    <select value={player} onChange={(e) => setPlayer(e.target.value)}>
                        <option value="">All players</option>
                        {results.map((p) => (
                            <option key={p.id} value={p.id}>
                                {p.name}
                            </option>
                        ))}
                    </select>
                </label>
            </div>
            {!rounds.size && (
                <p role="status">
                    {game.clues.length ? "No clues match these filters." : "No clues recorded for this game."}
                </p>
            )}
            {Array.from(rounds)
                .sort(([a], [b]) => a - b)
                .map(([round, categories]) => (
                    <section key={round}>
                        <h3>{roundNames[round] ?? "Other clues"}</h3>
                        {Array.from(categories, ([id, clues]) => (
                            <details key={id}>
                                <summary>{clues[0].category}</summary>
                                {clues.map((c, i) => (
                                    <article className="history-clue" key={i}>
                                        <strong>{points(c)}</strong>
                                        <div>
                                            <b>{c.clue}</b>
                                            {c.buzzes.map((a, j) => (
                                                <div className="history-attempt" key={j}>
                                                    {name(a.playerId, a.team)} · {a.milliseconds} ms
                                                    {a.won && <strong> · Won buzz</strong>}
                                                </div>
                                            ))}
                                            {!c.rulings.length && <div>No ruling recorded</div>}
                                            {c.rulings.map((r, j) => (
                                                <div key={j}>
                                                    {name(r.playerId, r.team)}
                                                    {r.playerId && r.team && " (" + r.team + ")"} ·{" "}
                                                    <strong>
                                                        {r.correct === null
                                                            ? "Unknown"
                                                            : r.correct
                                                            ? "Correct"
                                                            : "Incorrect"}
                                                    </strong>
                                                </div>
                                            ))}
                                        </div>
                                    </article>
                                ))}
                            </details>
                        ))}
                    </section>
                ))}
        </>
    );
}

const sections = { games: "Games", categories: "Categories", roster: "Roster" };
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
    const id = React.useId();
    const [enabled, setEnabled] = React.useState(!!gameId);
    const [open, setOpen] = React.useState(false);
    const [view, setView] = React.useState<View>(gameId ? "recap" : "games");
    const [date, setDate] = React.useState("");
    const [selected, setSelected] = React.useState(gameId ?? "");
    const [games, setGames] = React.useState<Summary[]>();
    const [titles, setTitles] = React.useState<CategoryGame[]>();
    const [roster, setRoster] = React.useState<RoomPlayer[]>();
    const [detail, setDetail] = React.useState<CompletedGame | null>();
    const [lookup, setLookup] = React.useState("");
    const [error, setError] = React.useState(false);
    const [retry, setRetry] = React.useState(0);
    const previousView = React.useRef(view);
    const selectedButton = React.useRef<HTMLButtonElement>(null);
    const back = React.useRef<HTMLButtonElement>(null);
    const close = React.useRef<HTMLButtonElement>(null);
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
    React.useLayoutEffect(() => {
        if (!open) return;
        if (view === "recap") (back.current ?? close.current)?.focus();
        if (view === "games" && previousView.current === "recap") selectedButton.current?.focus();
        previousView.current = view;
    }, [view, open]);
    const loading = { games, roster, categories: titles, recap: detail }[view] === undefined;
    React.useEffect(() => {
        if (!open || (!loading && !lookup)) return;
        const abort = new AbortController();
        const path = lookup
            ? "Games/" + lookup
            : { games: "Summaries", roster: "Roster", categories: "Categories", recap: "Games/" + selected }[view];
        void fetch("/api/RoomHistory/" + path, { headers: controller.getAccessCodeHeaders(), signal: abort.signal })
            .then(async (response) => {
                if (!response.ok) {
                    if (response.status === 404 && view === "recap") {
                        if (!abort.signal.aborted) setDetail(null);
                        return;
                    }
                    throw Error();
                }
                const data = await response.json();
                if (abort.signal.aborted) return;
                if (lookup) {
                    if (data.id !== lookup) throw Error();
                    const hasRecap = data.clues.some((c: Clue) => c.buzzes.length || c.rulings.length);
                    const { id, completedAt, recordedPlayDate } = data;
                    setGames((list) =>
                        list?.map((g) => (g.id === lookup ? { id, completedAt, recordedPlayDate, hasRecap } : g))
                    );
                    setDetail(data);
                    setLookup("");
                    return;
                }
                if (view === "games") setGames(data);
                if (view === "categories") setTitles(data);
                if (view === "roster") setRoster(data);
                if (view === "recap") {
                    if (data.id !== selected) throw Error();
                    setDetail(data);
                }
            })
            .catch(() => {
                if (!abort.signal.aborted) setError(true);
            });
        return () => abort.abort();
    }, [open, view, selected, loading, retry, controller, lookup]);
    const navigate = (next: View) => {
        setError(false);
        setLookup("");
        setView(next);
    };
    const recap = view === "recap";
    return !enabled ? null : (
        <>
            <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => {
                    setGames(undefined);
                    setTitles(undefined);
                    setDetail(undefined);
                    setRoster(undefined);
                    setDate("");
                    setSelected(gameId ?? "");
                    navigate(gameId ? "recap" : "games");
                    setOpen(true);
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
                fullScreen
                open={open}
                onClose={() => setOpen(false)}
                onKeyDown={(event) => {
                    if (event.key !== "Escape") event.stopPropagation();
                }}
                aria-labelledby={id + "-title"}
                PaperProps={{ className: "room-history" }}
            >
                <DialogTitle className="room-history-title">
                    {recap && !gameId && (
                        <button ref={back} onClick={() => navigate("games")}>
                            ← Back to games
                        </button>
                    )}
                    <span id={id + "-title"} className="jeffpardy-label">
                        {recap ? "Game recap" : "Room history"}
                    </span>
                    <button ref={close} autoFocus onClick={() => setOpen(false)}>
                        Close
                    </button>
                </DialogTitle>
                {!recap && (
                    <Tabs value={view} onChange={(_, next) => navigate(next)} aria-label="Room history sections">
                        {Object.entries(sections).map(([key, label]) => (
                            <Tab
                                component="button"
                                key={key}
                                value={key}
                                label={label}
                                id={id + key + "-tab"}
                                aria-controls={id + key}
                            />
                        ))}
                    </Tabs>
                )}
                <DialogContent
                    key={view}
                    dividers
                    tabIndex={0}
                    role={recap ? "region" : "tabpanel"}
                    id={id + view}
                    aria-labelledby={recap ? id + "-title" : id + view + "-tab"}
                >
                    <div className="history-body">
                        {error ? (
                            <p role="alert">
                                Could not load{" "}
                                {lookup ? "legacy game" : recap ? "game recap" : sections[view].toLowerCase()}.{" "}
                                <button
                                    onClick={() => {
                                        setError(false);
                                        setRetry((n) => n + 1);
                                    }}
                                >
                                    Retry
                                </button>
                                {lookup && <button onClick={() => navigate("games")}>Back to games</button>}
                            </p>
                        ) : loading ? (
                            <p className="history-loading" role="status">
                                <CircularProgress size={24} color="inherit" aria-hidden="true" />
                                Loading {recap ? "game recap" : sections[view].toLowerCase()}…
                            </p>
                        ) : recap ? (
                            detail ? (
                                <Recap game={detail} />
                            ) : (
                                <p role="status">
                                    Stats for this game are not available yet.{" "}
                                    <button onClick={() => setDetail(undefined)}>Refresh</button>
                                </p>
                            )
                        ) : view === "games" ? (
                            <Games
                                lookup={lookup}
                                resolve={(key) => {
                                    setError(false);
                                    setLookup(key);
                                }}
                                games={games!}
                                date={date}
                                setDate={setDate}
                                selected={selected}
                                selectedButton={selectedButton}
                                select={(key) => {
                                    if (detail?.id !== key) setDetail(undefined);
                                    setSelected(key);
                                    navigate("recap");
                                }}
                            />
                        ) : view === "categories" ? (
                            <Categories games={titles!} />
                        ) : roster?.length ? (
                            <ul className="room-history-roster">
                                {roster.map((p) => (
                                    <li key={p.id}>{p.name}</li>
                                ))}
                            </ul>
                        ) : (
                            <p role="status">No saved players yet.</p>
                        )}
                    </div>
                </DialogContent>
            </Dialog>
        </>
    );
}

function Games({
    games,
    date,
    setDate,
    selected,
    selectedButton,
    select,
    lookup,
    resolve,
}: {
    lookup: string;
    resolve: (key: string) => void;
    games: Summary[];
    date: string;
    setDate: (value: string) => void;
    selected: string;
    selectedButton: React.Ref<HTMLButtonElement>;
    select: (key: string) => void;
}) {
    const resolved = React.useRef<HTMLLIElement>(null);
    const pending = React.useRef("");
    React.useLayoutEffect(() => {
        if (lookup) pending.current = lookup;
        else if (pending.current) {
            resolved.current?.focus();
            pending.current = "";
        }
    }, [lookup]);
    const legacy = games.filter((g) => g.hasRecap === null);
    const filterDay = date && new Date(date + "T00:00:00").toDateString();
    const matching = games
        .filter((g) => g.completedAt && (!filterDay || gameDay(g).toDateString() === filterDay))
        .sort((a, b) => +gameDay(b) - +gameDay(a));
    return (
        <>
            <div className="room-history-controls">
                <label className="room-history-field">
                    Filter by date
                    <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                </label>
                {date && <button onClick={() => setDate("")}>Clear date</button>}
            </div>
            <h3>Completed games</h3>
            {!matching.length && (!legacy.length || date) && (
                <p role="status">{date ? "No completed games on this date." : "No completed games saved yet."}</p>
            )}
            <ul className="room-history-games">
                {matching.map((g) => (
                    <li key={g.id} tabIndex={-1} ref={pending.current === g.id ? resolved : undefined}>
                        {g.hasRecap ? (
                            <button ref={selected === g.id ? selectedButton : undefined} onClick={() => select(g.id)}>
                                {gameLabel(g)} <span>View recap ›</span>
                            </button>
                        ) : (
                            <div>
                                {gameLabel(g)} <span>History only</span>
                            </div>
                        )}
                    </li>
                ))}
            </ul>
            {legacy.length > 0 && (
                <>
                    <h3>Legacy games</h3>
                    <p>
                        Dates and results are missing from the listing. Look up one game to check its recorded date and
                        recap availability.
                    </p>
                    {lookup && (
                        <p role="status">
                            <CircularProgress size={20} color="inherit" aria-hidden="true" /> Looking up game…
                        </p>
                    )}
                    <ul className="room-history-roster">
                        {legacy.map((g) => (
                            <li key={g.id}>
                                Undated game · {g.id.slice(0, 8)}{" "}
                                <button disabled={!!lookup} onClick={() => resolve(g.id)}>
                                    Look up game
                                </button>
                            </li>
                        ))}
                    </ul>
                </>
            )}
        </>
    );
}

function Categories({ games }: { games: CategoryGame[] }) {
    const [year, setYear] = React.useState("");
    const years = new Set<number>();
    const entries = new Map<string, { name: string; count: number; games: number; last: Date }>();
    for (const game of games) {
        const day = gameDay(game);
        const playedYear = day.getFullYear();
        years.add(playedYear);
        if (year && String(playedYear) !== year) continue;
        const seen = new Set<string>();
        for (const title of game.titles) {
            const name = title?.trim().replace(/\s+/g, " ") || "Untitled category";
            const key = name.toLowerCase();
            const entry = entries.get(key) ?? { name, count: 0, games: 0, last: day };
            entry.count++;
            if (!seen.has(key)) entry.games++;
            seen.add(key);
            if (day > entry.last) {
                entry.last = day;
                entry.name = name;
            }
            entries.set(key, entry);
        }
    }
    const ranked = Array.from(entries.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    return (
        <>
            <div className="room-history-controls">
                <label className="room-history-field">
                    Year played
                    <select value={year} onChange={(e) => setYear(e.target.value)}>
                        <option value="">All years</option>
                        {Array.from(years)
                            .sort((a, b) => b - a)
                            .map((y) => (
                                <option key={y}>{y}</option>
                            ))}
                    </select>
                </label>
            </div>
            <h3>Most used categories</h3>
            {!ranked.length ? (
                <p role="status">No categories played yet.</p>
            ) : (
                <ol className="room-history-categories">
                    {ranked.map((entry) => (
                        <li key={entry.name}>
                            <strong>{entry.name}</strong>
                            <div>
                                {entry.count} {entry.count === 1 ? "appearance" : "appearances"} · {entry.games}{" "}
                                {entry.games === 1 ? "game" : "games"} · Last played {dateLabel(entry.last)}
                            </div>
                        </li>
                    ))}
                </ol>
            )}
        </>
    );
}
