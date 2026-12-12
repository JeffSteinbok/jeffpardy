import * as React from "react";
import { gameAwards, minimumAnswers, PlayerSummary } from "./postgame";
import "./PostgameAwards.css";

function Award({
    title,
    rule,
    winners,
    metric,
}: {
    title: string;
    rule: string;
    winners: PlayerSummary[];
    metric: (player: PlayerSummary) => string;
}) {
    return (
        <article>
            <h4>
                {title}
                {winners.length > 1 && " · Tie"}
            </h4>
            {winners.length === 0 ? (
                <p>No qualifying players</p>
            ) : (
                <ul>
                    {winners.map((player) => (
                        <li key={player.id}>
                            <strong>{player.name}</strong> <span>{metric(player)}</span>
                        </li>
                    ))}
                </ul>
            )}
            <p>{rule}</p>
        </article>
    );
}

export function PostgameAwards({ players }: { players: PlayerSummary[] }) {
    const { fastest, accurate } = gameAwards(players);
    return (
        <section className="postgameAwards" aria-label="Game awards">
            <h3>Game awards</h3>
            <p>Full game · Guests included · Team-only and unknown answers excluded</p>
            <div>
                <Award
                    title="Fastest Finger"
                    rule="Shortest winning buzz time above 0 ms, including any handicap."
                    winners={fastest}
                    metric={(player) => player.fastestMs + " ms"}
                />
                <Award
                    title="Most Accurate"
                    rule={`Highest correct percentage with at least ${minimumAnswers} judged answers and 1 correct.`}
                    winners={accurate}
                    metric={(player) =>
                        `${Number(((100 * player.correct) / player.answers).toFixed(1))}% · ${player.correct}/${
                            player.answers
                        } correct`
                    }
                />
            </div>
        </section>
    );
}
