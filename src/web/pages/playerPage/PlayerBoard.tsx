import { sanitizeHtml } from "../../utilities/sanitize";
import type { IPlayer } from "../../Types";

export interface PlayerView {
    revision: number;
    phase: string;
    round: number;
    board?: { title: string; values: (number | null)[] }[];
    category?: string;
    value?: number;
    dailyDouble: boolean;
    clue?: string;
    answer?: string;
    remainingMs: number;
    team?: string;
    correct?: boolean;
}

export interface PlayerSync {
    view: PlayerView;
    scores: Record<string, number>;
    elapsed: number;
    active: boolean;
    locked: boolean;
    winner: IPlayer;
    winningTime: number;
    wagered: boolean;
    answered: boolean;
    finalElapsed: number;
}

export function PlayerBoard({ view, stopped }: { view: PlayerView; stopped?: boolean }) {
    const round = ["Jeffpardy", "Super Jeffpardy", "Final Jeffpardy"][view.round];
    return (
        <section className="playerBoard" aria-label="Live game">
            <div className="roundName jeffpardy-label">
                {round}
                {view.dailyDouble && " · Daily Double"}
                {view.team && (view.dailyDouble || view.phase === "Board") && " · " + view.team}
            </div>
            {view.board && (
                <div className="playerGrid">
                    {view.board.map(({ title, values }, index) => (
                        <div key={index}>
                            <strong>{title}</strong>
                            {values.map((value, row) => (
                                <span key={row}>{value ?? " "}</span>
                            ))}
                        </div>
                    ))}
                </div>
            )}
            {view.phase === "CategoryReveal" && !view.category && <h3>Categories</h3>}
            {view.phase === "Intermission" && <h3>Intermission</h3>}
            {view.phase === "EndGame" && <h3>Thanks for playing!</h3>}
            {view.category && (
                <h3>
                    {view.category}
                    {view.value != null && " · " + view.value}
                </h3>
            )}
            {view.phase === "DailyDouble" && <img src="/images/DailyDouble.jpg" alt="Daily Double" />}
            {view.clue && <p dangerouslySetInnerHTML={{ __html: sanitizeHtml(view.clue) }} />}
            {view.answer && (
                <p className="publicAnswer" dangerouslySetInnerHTML={{ __html: sanitizeHtml(view.answer) }} />
            )}
            {view.phase === "FinalTally" && (
                <strong>
                    {view.team ?? "Scoring"}{" "}
                    {view.correct == null ? " · Under review" : view.correct ? " · Correct" : " · Incorrect"}
                </strong>
            )}
            {!stopped && view.remainingMs > 0 && (
                <div
                    key={view.revision + "-" + view.remainingMs}
                    className="playerClock"
                    aria-label="Time remaining"
                    style={{ animationDuration: view.remainingMs + "ms" }}
                />
            )}
        </section>
    );
}
