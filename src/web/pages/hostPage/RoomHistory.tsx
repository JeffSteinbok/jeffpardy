import * as React from "react";
import { CircularProgress, DialogContent, Tab, Tabs, useMediaQuery } from "@mui/material";
import { visuallyHidden } from "@mui/utils";
import { sanitizeHtml } from "../../utilities/sanitize";
import { UiDialog } from "../../components/UiDialog";
import "./RoomHistory.css";
import { OverallStats } from "./OverallStats";
import { loadOverall, overallStats } from "./playerTotals";
import type { JeffpardyHostController } from "./JeffpardyHostController";
import { guestId, PlayerSummary, CompletedGame, RoomPlayer, summarizeGame } from "./postgame";
import { PostgameAwards } from "./PostgameAwards";
export type { RoomPlayer } from "./postgame";

type Played = Pick<CompletedGame, "completedAt" | "recordedPlayDate">;
type Summary =
    | (Played & { id: string; hasRecap: boolean })
    | { id: string; completedAt: null; recordedPlayDate: null; hasRecap: null };
type CategoryGame = Played & { id: string; titles: string[]; playerIds: string[] };
const gameDay = (game: Played) =>
    new Date(game.recordedPlayDate ? game.recordedPlayDate + "T00:00:00" : game.completedAt);
const dateLabel = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" }).format;
const timeLabel = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format;
const gameLabel = (game: Played) =>
    dateLabel(gameDay(game)) + (game.recordedPlayDate ? "" : " · " + timeLabel(gameDay(game)));

function PlayerResults({ players, narrow }: { players: PlayerSummary[]; narrow: boolean }) {
    const labels = ["Buzzes", "Won", "Correct", "Incorrect", "Unknown"];
    const counts = (p: PlayerSummary) => [p.buzzes, p.wins, p.correct, p.answers - p.correct, p.unknown];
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
    if (clue.round === 2) return null;
    const prefix = clue.categoryId + "/";
    const index =
        clue.categoryId.startsWith("archive:") && clue.clueId?.startsWith(prefix)
            ? clue.clueId.slice(prefix.length)
            : "";
    return clue.points ?? (/^\d+$/.test(index) ? (Number(index) + 1) * 100 * (clue.round + 1) : null);
}

const roundNames = ["Jeffpardy", "Super Jeffpardy", "Final Jeffpardy"];
function Recap({ game, standalone }: { game: CompletedGame; standalone: boolean }) {
    const narrow = useMediaQuery("(max-width:600px)");
    const players = Array.from(summarizeGame(game).values());
    const names = new Map<string, string>();
    const results = players.map((player, index) => {
        const duplicate = players.some((other) => other !== player && other.name === player.name);
        const suffix = player.id.startsWith("guest:") ? "Guest" : "Player";
        const name = duplicate ? player.name + " · " + suffix + " " + (index + 1) : player.name;
        for (const slot of player.slots) names.set(slot, name);
        return { ...player, name };
    });
    const rounds = new Map<number, Map<string, Clue[]>>();
    for (const clue of game.clues) {
        if (!rounds.has(clue.round)) rounds.set(clue.round, new Map());
        const categories = rounds.get(clue.round)!;
        if (!categories.has(clue.categoryId)) categories.set(clue.categoryId, []);
        categories.get(clue.categoryId)!.push(clue);
    }
    const name = (id: string | null, team: string) => (id ? names.get(id) ?? team : team);
    const hasStats = results.some((p) => p.buzzes || p.answers || p.unknown);
    return (
        <>
            {!standalone && <h3>{gameLabel(game)}</h3>}
            {results.length > 0 &&
                (hasStats || standalone ? (
                    <>
                        {hasStats && <PostgameAwards players={results} />}
                        <h3>Player results</h3>
                        <PlayerResults players={results} narrow={narrow} />
                    </>
                ) : (
                    <p>{results.map((p) => p.name).join(" · ")}</p>
                ))}
            {!rounds.size && !results.length && <p role="status">No recorded results for this game.</p>}
            {Array.from(rounds)
                .sort(([a], [b]) => a - b)
                .map(([round, categories]) => (
                    <section key={round} className="history-round">
                        <h3>{roundNames[round] ?? "Other clues"}</h3>
                        {Array.from(categories, ([id, clues]) => (
                            <div key={id}>
                                <h4>{clues[0].category}</h4>
                                {clues.map((c, i) => (
                                    <article className="history-clue" key={i}>
                                        <strong>{points(c)}</strong>
                                        <div>
                                            {c.clue && c.clue.trim() !== c.category?.trim() && (
                                                <b dangerouslySetInnerHTML={{ __html: sanitizeHtml(c.clue) }} />
                                            )}
                                            {c.buzzes.map((a, j) => (
                                                <div className="history-attempt" key={j}>
                                                    {name(a.playerId, a.team)}
                                                    {a.milliseconds > 0 && " · " + a.milliseconds + " ms"}
                                                    {a.won && <strong> · Won buzz</strong>}
                                                </div>
                                            ))}
                                        </div>
                                        <div>
                                            {c.rulings.map((r, j) => (
                                                <div key={j}>
                                                    {name(r.playerId, r.team)}
                                                    {r.playerId &&
                                                        r.team &&
                                                        r.team !== name(r.playerId, r.team) &&
                                                        " (" + r.team + ")"}{" "}
                                                    ·{" "}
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
                            </div>
                        ))}
                    </section>
                ))}
        </>
    );
}
const sections = { games: "Games", categories: "Categories", roster: "Roster" };
type TabName = keyof typeof sections;
type View = TabName | "matches" | "recap";
type Selection = { name: string; games: CategoryGame[] } | RoomPlayer;
type ReturnPoint = { view: View; scroll: number; index: number };
export function RoomHistory({
    controller,
    gameId,
    onEnabled,
    label = "Room history and roster",
}: {
    controller: JeffpardyHostController;
    gameId?: string;
    onEnabled?: () => void;
    label?: string;
}) {
    const id = React.useId();
    const [enabled, setEnabled] = React.useState(!!gameId);
    const [open, setOpen] = React.useState(false);
    const [view, setView] = React.useState<View>(gameId ? "recap" : "games");
    const [date, setDate] = React.useState("");
    const [year, setYear] = React.useState("");
    const [selection, setSelection] = React.useState<Selection>();
    const [selected, setSelected] = React.useState(gameId ?? "");
    const [games, setGames] = React.useState<Summary[]>();
    const [titles, setTitles] = React.useState<CategoryGame[]>();
    const [roster, setRoster] = React.useState<RoomPlayer[]>();
    const [detail, setDetail] = React.useState<CompletedGame | null>();
    const [error, setError] = React.useState(false);
    const [retry, setRetry] = React.useState(0);
    const [stack, setStack] = React.useState<ReturnPoint[]>([]);
    const returning = React.useRef<ReturnPoint>(undefined);
    const content = React.useRef<HTMLDivElement>(null);
    const back = React.useRef<HTMLButtonElement>(null);
    const close = React.useRef<HTMLButtonElement>(null);
    React.useLayoutEffect(() => {
        // Older host layouts leave the desktop board scaled to fit. Use the phone width only while reading history.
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

    const recap = view === "recap";
    const nested = recap || view === "matches";
    const loading = { games, roster, categories: titles, matches: titles, recap: detail }[view] === undefined;
    const sectionName = recap ? "game recap" : view === "matches" ? "matching games" : sections[view].toLowerCase();
    React.useLayoutEffect(() => {
        if (!open) return;
        const point = returning.current;
        if (point && content.current) {
            content.current.scrollTop = point.scroll;
            content.current.querySelectorAll("button")[point.index]?.focus({ preventScroll: true });
            returning.current = undefined;
        } else if (nested) (back.current ?? close.current)?.focus();
    }, [open, view, nested]);

    React.useEffect(() => {
        if (!open || !loading) return;
        const abort = new AbortController();
        const path = {
            games: "Summaries",
            roster: "Roster",
            categories: "Categories",
            matches: "Categories",
            recap: "Games/" + selected,
        }[view];
        void fetch("/api/RoomHistory/" + path, { headers: controller.getAccessCodeHeaders(), signal: abort.signal })
            .then(async (response) => {
                if (!response.ok) {
                    if (response.status === 404 && recap) {
                        if (!abort.signal.aborted) setDetail(null);
                        return;
                    }
                    throw Error();
                }
                const data = await response.json();
                if (abort.signal.aborted) return;
                if (view === "games") setGames(data);
                if (view === "roster") setRoster(data);
                if (view === "categories" || view === "matches") {
                    if (data.some((g: CategoryGame) => !g.id || !Array.isArray(g.playerIds))) throw Error();
                    setTitles(data);
                }
                if (recap) {
                    if (data.id !== selected) throw Error();
                    setDetail(data);
                }
            })
            .catch(() => {
                if (!abort.signal.aborted) setError(true);
            });
        return () => abort.abort();
    }, [open, view, selected, loading, retry, controller, recap]);
    const player = selection && "id" in selection ? selection : undefined;
    const matches = React.useMemo(() => {
        if (!player || player.id === guestId || !player.id || !titles) return [];
        const rows = titles.filter((g) => g.playerIds.includes(player.id));
        return [...new Map(rows.map((g) => [g.id, g])).values()].sort((a, b) => +gameDay(b) - +gameDay(a));
    }, [player, titles]);
    const [stats, setStats] = React.useState<ReturnType<typeof overallStats> | null>();
    React.useEffect(() => {
        if (!open || view !== "matches" || !player || !matches.length || stats !== undefined) return;
        const abort = new AbortController();
        void loadOverall(
            player.id,
            matches.map((g) => g.id),
            controller.getAccessCodeHeaders(),
            abort.signal,
            detail
        )
            .then((result) => {
                if (!abort.signal.aborted) setStats(result);
            })
            .catch(() => {
                if (!abort.signal.aborted) setStats(null);
            });
        return () => abort.abort();
    }, [open, view, player, matches, stats, controller, detail]);
    function navigate(next: View) {
        setError(false);
        setView(next);
    }
    function drill(button: HTMLButtonElement, next: View) {
        const panel = content.current!;
        setStack([
            ...stack,
            {
                view,
                scroll: panel.scrollTop,
                index: Array.from(panel.querySelectorAll("button")).indexOf(button),
            },
        ]);
        navigate(next);
    }
    function selectGame(button: HTMLButtonElement, key: string) {
        if (detail?.id !== key) setDetail(undefined);
        setSelected(key);
        drill(button, "recap");
    }
    function selectGroup(button: HTMLButtonElement, group: Selection) {
        setStats(undefined);
        setSelection(group);
        drill(button, "matches");
    }
    const parent = stack.at(-1)?.view;
    const parentLabel =
        parent === "matches" ? "matching games" : parent && parent !== "recap" ? sections[parent].toLowerCase() : "";
    return !enabled ? null : (
        <>
            <button
                type="button"
                className="history-launch"
                aria-haspopup="dialog"
                onClick={() => {
                    setStack([]);
                    setGames(undefined);
                    setRoster(undefined);
                    setTitles(undefined);
                    setDetail(undefined);
                    setDate("");
                    setYear("");
                    setSelection(undefined);
                    setStats(undefined);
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
                {gameId ? "View Stats" : label}
            </button>
            <UiDialog
                fullScreen
                open={open}
                onClose={() => setOpen(false)}
                closeRef={close}
                title={<span id={id + "-title"}>{recap ? "Game recap" : "Room history"}</span>}
                aria-labelledby={id + "-title"}
                PaperProps={{ className: "room-history" }}
            >
                {parent && (
                    <div className="history-back">
                        <button
                            ref={back}
                            onClick={() => {
                                const point = stack.at(-1)!;
                                setStack(stack.slice(0, -1));
                                returning.current = point;
                                navigate(point.view);
                            }}
                        >
                            ← Back to {parentLabel}
                        </button>
                    </div>
                )}
                {!nested && (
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
                    ref={content}
                    key={view}
                    dividers
                    tabIndex={0}
                    role={nested ? "region" : "tabpanel"}
                    id={id + view}
                    aria-labelledby={nested ? id + "-title" : id + view + "-tab"}
                >
                    <div className="history-body">
                        {error ? (
                            <p role="alert">
                                Could not load {sectionName}.{" "}
                                <button
                                    onClick={() => {
                                        content.current?.focus();
                                        setError(false);
                                        setRetry((n) => n + 1);
                                    }}
                                >
                                    Retry
                                </button>
                            </p>
                        ) : loading ? (
                            <p className="history-loading" role="status">
                                <CircularProgress size={24} color="inherit" aria-hidden="true" />
                                Loading {sectionName}…
                            </p>
                        ) : recap ? (
                            detail ? (
                                <Recap game={detail} standalone={!!gameId} />
                            ) : (
                                <p role="status">
                                    Stats for this game are not available yet.{" "}
                                    <button
                                        onClick={() => {
                                            content.current?.focus();
                                            setDetail(undefined);
                                        }}
                                    >
                                        Refresh
                                    </button>
                                </p>
                            )
                        ) : view === "games" ? (
                            <>
                                <div className="room-history-controls">
                                    <label>
                                        Filter by date{" "}
                                        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                                    </label>
                                    {date && <button onClick={() => setDate("")}>Clear date</button>}
                                </div>
                                <h3>Completed games</h3>
                                <Games games={games!} date={date} select={selectGame} />
                            </>
                        ) : view === "matches" ? (
                            <>
                                <h3 className={player ? "saved-player" : undefined}>{selection!.name}</h3>
                                {player && matches.length > 0 && (
                                    <>
                                        {stats === null ? (
                                            <p role="alert">
                                                Could not load overall stats.{" "}
                                                <button onClick={() => setStats(undefined)}>Retry</button>
                                            </p>
                                        ) : !stats ? (
                                            <p role="status">Loading overall stats…</p>
                                        ) : stats.games !== matches.length ? (
                                            <p role="status">
                                                Some games could not be matched to this player. Overall stats are
                                                unavailable.
                                            </p>
                                        ) : (
                                            <OverallStats stats={stats} />
                                        )}
                                        <h3>Game history</h3>
                                    </>
                                )}
                                <Games
                                    games={"games" in selection! ? selection.games : matches}
                                    results={player ? stats?.results : undefined}
                                    select={selectGame}
                                />
                            </>
                        ) : view === "categories" ? (
                            <Categories games={titles!} year={year} setYear={setYear} select={selectGroup} />
                        ) : roster?.length ? (
                            <ul className="room-history-games">
                                {roster.map((p, i) => (
                                    <li key={p.id}>
                                        <button onClick={(e) => selectGroup(e.currentTarget, p)}>
                                            {p.name}
                                            {roster.some((other) => other !== p && other.name === p.name) &&
                                                " · Player " + (i + 1)}
                                            <span style={visuallyHidden}>View games</span>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p role="status">No saved players yet.</p>
                        )}
                    </div>
                </DialogContent>
            </UiDialog>
        </>
    );
}
function Games({
    games,
    date,
    results,
    select,
}: {
    games: (Summary | CategoryGame)[];
    date?: string;
    results?: ReturnType<typeof overallStats>["results"];
    select: (button: HTMLButtonElement, id: string) => void;
}) {
    const filterDay = date && new Date(date + "T00:00:00").toDateString();
    const legacy = games.filter((g) => !g.completedAt);
    const matching = games
        .filter((g) => g.completedAt && (!filterDay || gameDay(g).toDateString() === filterDay))
        .sort((a, b) => +gameDay(b) - +gameDay(a));
    const list = (rows: (Summary | CategoryGame)[]) => (
        <ul className="room-history-games">
            {rows.map((g) => (
                <li key={g.id}>
                    <button onClick={(e) => select(e.currentTarget, g.id)}>
                        {g.completedAt ? gameLabel(g) : "Undated game · " + g.id.slice(0, 8)}{" "}
                        {results?.get(g.id) && (
                            <span className="history-frequency">
                                {results.get(g.id).outcome} · {results.get(g.id).score.toLocaleString()} team points
                            </span>
                        )}
                        <span style={visuallyHidden}>View recap</span>
                    </button>
                </li>
            ))}
        </ul>
    );
    return (
        <>
            {!matching.length && (!legacy.length || date) && (
                <p role="status">
                    {date
                        ? "No completed games on this date."
                        : date === undefined
                        ? "No recorded games for this player."
                        : "No completed games saved yet."}
                </p>
            )}
            {list(matching)}
            {!!legacy.length && (
                <>
                    <h3>Legacy games</h3>
                    {list(legacy)}
                </>
            )}
        </>
    );
}
function Categories({
    games,
    year,
    setYear,
    select,
}: {
    games: CategoryGame[];
    year: string;
    setYear: (value: string) => void;
    select: (button: HTMLButtonElement, group: Selection) => void;
}) {
    const years = new Set<number>();
    const entries = new Map<string, { name: string; count: number; games: CategoryGame[]; last: Date }>();
    for (const game of games) {
        const day = gameDay(game);
        const playedYear = day.getFullYear();
        years.add(playedYear);
        if (year && String(playedYear) !== year) continue;
        const seen = new Set<string>();
        for (const title of game.titles) {
            const name = title?.trim().replace(/\s+/g, " ") || "Untitled category";
            const key = name.toLowerCase();
            const entry = entries.get(key) ?? { name, count: 0, games: [], last: day };
            entry.count++;
            if (!seen.has(key)) entry.games.push(game);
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
                <label>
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
                <ol className="room-history-games">
                    {ranked.map((entry) => (
                        <li key={entry.name}>
                            <button onClick={(e) => select(e.currentTarget, entry)}>
                                <strong>{entry.name}</strong>
                                <span className="history-frequency">
                                    {entry.count} {entry.count === 1 ? "appearance" : "appearances"} ·{" "}
                                    {entry.games.length} {entry.games.length === 1 ? "game" : "games"} · Last played{" "}
                                    {dateLabel(entry.last)}
                                </span>
                            </button>
                        </li>
                    ))}
                </ol>
            )}
        </>
    );
}
