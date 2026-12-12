import * as React from "react";
import { gameAwards, minimumAnswers, PlayerSummary } from "./postgame";
import "./PostgameAwards.css";

function Award({
    icon,
    title,
    rule,
    winners,
    metric,
}: {
    icon: React.ReactNode;
    title: string;
    rule: string;
    winners: PlayerSummary[];
    metric: (player: PlayerSummary) => string;
}) {
    return (
        <article>
            <h3>
                <svg
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinejoin="round"
                    aria-hidden="true"
                >
                    {icon}
                </svg>
                {title}
                {winners.length > 1 && <small>Tie</small>}
            </h3>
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
            <div>
                <Award
                    icon={<path d="M14 2 4 14h7l-1 8 10-12h-7z" />}
                    title="Fastest Finger"
                    rule="Fastest winning buzz above 0 ms, including any handicap."
                    winners={fastest}
                    metric={(player) => player.fastestMs + " ms"}
                />
                <Award
                    icon={
                        <>
                            <circle cx="12" cy="12" r="10" />
                            <circle cx="12" cy="12" r="6" />
                            <circle cx="12" cy="12" r="2" />
                        </>
                    }
                    title="Most Accurate"
                    rule={`Best accuracy with at least ${minimumAnswers} judged answers and 1 correct.`}
                    winners={accurate}
                    metric={(player) =>
                        `${Number(((100 * player.correct) / player.answers).toFixed(1))}% · ${player.correct}/${
                            player.answers
                        } correct`
                    }
                />
            </div>
            <p>Guests qualify. Team-only and unknown answers don’t count toward accuracy.</p>
        </section>
    );
}
