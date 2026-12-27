import type { overallStats } from "./playerTotals";

const accuracy = ({ correct, answers }: { correct: number; answers: number }) =>
    answers ? `${Number(((100 * correct) / answers).toFixed(1))}% · ${correct}/${answers}` : "—";
const ms = (value?: number) => (value ? value + " ms" : "—");
function Trend({ scores }: { scores: number[] }) {
    const recent = scores.slice(0, 10).reverse();
    const min = Math.min(...recent),
        range = Math.max(...recent) - min;
    const points = recent.map((value, i) => [
        2 + (i * 296) / (recent.length - 1),
        range ? 44 - (40 * (value - min)) / range : 24,
    ]);
    return (
        <div className="score-trend">
            <span>Last {recent.length} scores</span>
            <svg role="img" aria-label={"Scores, oldest first. " + recent.join(", ")} viewBox="0 0 300 48">
                <polyline
                    points={points.map((p) => p.join(",")).join(" ")}
                    stroke="currentColor"
                    strokeWidth="2"
                    fill="none"
                />
                {points.map(([x, y], i) => (
                    <circle key={i} cx={x} cy={y} r="2.5" fill="currentColor" />
                ))}
            </svg>
            <span>
                Latest <b>{scores[0].toLocaleString()}</b>
            </span>
        </div>
    );
}

export function OverallStats({ stats: s }: { stats: ReturnType<typeof overallStats> }) {
    return (
        <section className="overall" aria-label="Overall stats">
            <h3>Overall stats</h3>
            <dl className="stat-line">
                <div>
                    <dt>Games</dt>
                    <dd>{s.games}</dd>
                </div>
                <div>
                    <dt>Correct answers</dt>
                    <dd>{s.answers ? s.correct : "—"}</dd>
                </div>
                <div>
                    <dt>Judged accuracy</dt>
                    <dd>{accuracy(s)}</dd>
                </div>
                <div>
                    <dt>Fastest winning buzz</dt>
                    <dd>{ms(s.fastest)}</dd>
                </div>
                <div>
                    <dt>Average winning buzz</dt>
                    <dd>{ms(s.average)}</dd>
                </div>
            </dl>
            <p>
                Only individual rulings count. Buzz times include handicaps
                {s.timed ? " · " + s.timed + " timed wins" : ""}.
            </p>
            <div className="stat-details">
                <section>
                    <h4>Personal records</h4>
                    <dl>
                        <div>
                            <dt>Correct in one game</dt>
                            <dd>{s.bestCorrect ?? "—"}</dd>
                        </div>
                        <div>
                            <dt>Buzzes won in one game</dt>
                            <dd>{s.bestWins ?? "—"}</dd>
                        </div>
                    </dl>
                </section>
                <section>
                    <h4>Game awards</h4>
                    <dl>
                        <div>
                            <dt>Fastest Finger</dt>
                            <dd>{s.timed ? s.awards.fastest : "—"}</dd>
                        </div>
                        <div>
                            <dt>Most Accurate</dt>
                            <dd>{s.answers ? s.awards.accurate : "—"}</dd>
                        </div>
                    </dl>
                    {!!s.awards.shared && (
                        <p>
                            Includes {s.awards.shared} shared {s.awards.shared === 1 ? "award" : "awards"}.
                        </p>
                    )}
                </section>
                <section>
                    <h4>Strongest categories</h4>
                    {s.categories.length ? (
                        <dl>
                            {s.categories.map((c) => (
                                <div key={c.name}>
                                    <dt>{c.name}</dt>
                                    <dd>
                                        {c.correct}/{c.answers} correct
                                    </dd>
                                </div>
                            ))}
                        </dl>
                    ) : (
                        <p>No correct answers by category yet.</p>
                    )}
                </section>
                <section>
                    <h4>Special clue accuracy</h4>
                    <dl>
                        <div>
                            <dt>Daily Double</dt>
                            <dd>{accuracy(s.daily)}</dd>
                        </div>
                        <div>
                            <dt>Final</dt>
                            <dd>{accuracy(s.final)}</dd>
                        </div>
                    </dl>
                    {(!s.daily.answers || !s.final.answers) && <p>— No individual result recorded.</p>}
                </section>
            </div>
            <h3>Team results</h3>
            {s.scores.length ? (
                <>
                    <dl className="stat-line">
                        <div>
                            <dt>Wins</dt>
                            <dd>
                                {s.wins} of {s.scores.length}
                            </dd>
                        </div>
                        <div>
                            <dt>Tied first</dt>
                            <dd>{s.ties}</dd>
                        </div>
                        <div>
                            <dt>Average score</dt>
                            <dd>{s.mean.toLocaleString()}</dd>
                        </div>
                        <div>
                            <dt>High score</dt>
                            <dd>{s.high.toLocaleString()}</dd>
                        </div>
                    </dl>
                    {s.scores.length > 1 && <Trend scores={s.scores} />}
                </>
            ) : (
                <p>Final team scores weren’t saved. Wins, average, high score and trend are unavailable.</p>
            )}
        </section>
    );
}
