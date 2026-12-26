// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import * as React from "react";
import { TeamDictionary } from "../../Types";
import { UiIcon } from "../UiIcon";
import { Logger } from "../../utilities/Logger";

export interface IPlayerListProps {
    teams: TeamDictionary;
    scores?: { [key: string]: number };
    lockedInPlayerIds?: string[];
    hilightWinner?: boolean;
}

/** Displays a list of teams and their players, optionally showing scores and locked-in indicators.
 *  When scores are provided, renders as a score-sorted table with FLIP position animations. */
export class PlayerList extends React.Component<IPlayerListProps> {
    private rowRefs: Map<string, HTMLTableRowElement> = new Map();
    private prevPositions: Map<string, number> = new Map();

    constructor(props: IPlayerListProps) {
        super(props);
        Logger.debug("PlayerList:constructor", this.props.teams);
    }

    getSnapshotBeforeUpdate(): Map<string, number> | null {
        if (!this.props.scores) return null;
        const positions = new Map<string, number>();
        this.rowRefs.forEach((el, teamName) => {
            if (el) positions.set(teamName, el.getBoundingClientRect().top);
        });
        return positions;
    }

    componentDidUpdate(_prevProps: IPlayerListProps, _prevState: unknown, snapshot: Map<string, number> | null) {
        if (!snapshot) return;
        this.rowRefs.forEach((el, teamName) => {
            if (!el) return;
            const oldTop = snapshot.get(teamName);
            if (oldTop === undefined) return;
            const newTop = el.getBoundingClientRect().top;
            const delta = oldTop - newTop;
            if (delta === 0) return;
            el.style.transition = "none";
            el.style.transform = `translateY(${delta}px)`;
            // Force reflow then animate to final position
            void el.offsetHeight;
            el.style.transition = "transform 0.4s ease";
            el.style.transform = "";
        });
    }

    private getSortedTeamNames(): string[] {
        const teamNames = Object.keys(this.props.teams);
        if (this.props.scores) {
            return teamNames.sort(
                (a, b) =>
                    (this.props.scores[b] ?? 0) - (this.props.scores[a] ?? 0) ||
                    a.localeCompare(b, undefined, { sensitivity: "accent" })
            );
        }
        return teamNames.sort();
    }

    private renderScoreTable() {
        const teamNames = this.getSortedTeamNames();

        // When highlighting the winner (end of game), find the top score so we can
        // mark every team that achieved it (handles ties).
        let topScore = Number.NEGATIVE_INFINITY;
        if (this.props.hilightWinner) {
            teamNames.forEach((teamName) => {
                const score = this.props.scores[teamName] ?? 0;
                if (score > topScore) topScore = score;
            });
        }

        return (
            <table className={this.props.hilightWinner ? "playerScoreTable finalScores" : "playerScoreTable"}>
                <thead>
                    <tr>
                        <th className="teamNameCol">Team</th>
                        <th className="scoreCol">Score</th>
                    </tr>
                </thead>
                <tbody>
                    {teamNames.map((teamName, index) => {
                        const score = this.props.scores[teamName] ?? 0;
                        const isWinner = this.props.hilightWinner && score == topScore;
                        return (
                            <tr
                                key={teamName}
                                className={isWinner ? "winningTeam" : ""}
                                ref={(el) => {
                                    if (el) this.rowRefs.set(teamName, el);
                                }}
                            >
                                <td className="teamNameCol">
                                    {this.props.hilightWinner ? (
                                        <div className="finalTeam">
                                            {index === 0 && (
                                                <span className="winnerTrophy" role="img" aria-label="Winner">
                                                    <UiIcon name="trophy" />
                                                </span>
                                            )}
                                            <div>
                                                {isWinner && index !== 0 && (
                                                    <span className="tiedWinner">Tied winner </span>
                                                )}
                                                {teamName}
                                                <small>
                                                    {this.props.teams[teamName].players.map((p) => p.name).join(", ")}
                                                </small>
                                            </div>
                                        </div>
                                    ) : (
                                        teamName
                                    )}
                                </td>
                                <td className={"scoreCol" + (score < 0 ? " negative" : "")}>{score}</td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        );
    }

    private renderLobbyList() {
        const lockedIn = new Set(this.props.lockedInPlayerIds || []);
        const teamNames = this.getSortedTeamNames();

        return (
            <ul className="playerList">
                {teamNames.map((teamName, index) => (
                    <li key={index}>
                        Team: {teamName}
                        <ul>
                            {this.props.teams[teamName].players.map((player, i) => {
                                const isLockedIn = lockedIn.has(player.connectionId);
                                return (
                                    <li style={{ display: "block" }} key={i} className={isLockedIn ? "lockedIn" : ""}>
                                        {player.name} {isLockedIn && <span className="lockedInIndicator">🔒</span>}
                                    </li>
                                );
                            })}
                        </ul>
                    </li>
                ))}
            </ul>
        );
    }

    public render() {
        Logger.debug("PlayerList:render", this.props.teams);

        if (this.props.scores) {
            return this.renderScoreTable();
        }
        return this.renderLobbyList();
    }
}
