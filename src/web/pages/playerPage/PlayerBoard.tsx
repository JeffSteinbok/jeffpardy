import { ScoreboardEntry, ScoreboardEntryBuzzerState as Buzz } from "../hostPage/scoreboard/ScoreboardEntry";
import { PlayerGrid } from "./PlayerGrid";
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
            {view.board && <PlayerGrid board={view.board} />}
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

interface PlayerScoreProps {
    teams: string[];
    scores: Record<string, number>;
    gameOver: boolean;
    view: PlayerView;
    winner: IPlayer;
    active: boolean;
}

export function PlayerScores({ teams, scores, gameOver, view, winner, active }: PlayerScoreProps) {
    const best = gameOver ? Math.max(...teams.map((team) => scores?.[team] ?? 0)) : null;
    return (
        <div className="liveScores" aria-label={gameOver ? "Final scores" : "Scores"}>
            {[...teams].sort().map((team) => {
                const score = scores?.[team] ?? 0;
                const reviewing = view.phase === "FinalTally" && view.team === team;
                let state = active ? Buzz.Active : Buzz.Off;
                if (winner?.team === team) state = Buzz.BuzzedIn;
                if (reviewing && view.correct != null) state = view.correct ? Buzz.CorrectAnswer : Buzz.WrongAnswer;
                return (
                    <ScoreboardEntry
                        key={team}
                        teamName={team}
                        score={score}
                        userName={winner?.team === team ? winner.name : ""}
                        buzzerState={state}
                        isControllingTeam={team === view.team && !gameOver}
                        isWinningTeam={score === best}
                    />
                );
            })}
        </div>
    );
}
