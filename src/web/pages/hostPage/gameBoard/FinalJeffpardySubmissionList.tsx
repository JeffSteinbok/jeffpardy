// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import * as React from "react";
import { finalPlayerKey, TeamDictionary } from "../../../Types";
import { Logger } from "../../../utilities/Logger";
import { FinalJeffpardySubmissionDictionary } from "../Types";

export interface IFinalJeffpardySubmissionListProps {
    teams: TeamDictionary;
    submissions: FinalJeffpardySubmissionDictionary;
    waitingText: string;
    receivedText: string;
}

/** Displays a list of teams and players showing whether each player has submitted their Final Jeffpardy wager or answer. */
export class FinalJeffpardySubmissionList extends React.Component<IFinalJeffpardySubmissionListProps> {
    constructor(props: IFinalJeffpardySubmissionListProps) {
        super(props);

        Logger.debug("FinalJeffpardySubmissionList:constructor", this.props.teams);
    }

    public render() {
        Logger.debug("FinalJeffpardySubmissionList:render", this.props.teams);

        return (
            <ul className="finalJeffpardySubmissionList">
                {Object.keys(this.props.teams)
                    .filter((name) => this.props.teams[name].players.length > 0)
                    .sort()
                    .map((teamName, index) => {
                        const allSubmitted = this.props.teams[teamName].players.every(
                            (player) => finalPlayerKey(player) in this.props.submissions
                        );
                        return (
                            <li key={index} className={allSubmitted ? "submitted" : ""}>
                                <div className="fjTeamName jeffpardy-label">{teamName}</div>
                                {this.props.teams[teamName].players.map((player, pIndex) => {
                                    const hasValue = finalPlayerKey(player) in this.props.submissions;
                                    return (
                                        <div key={pIndex} className={"fjPlayer" + (hasValue ? " received" : "")}>
                                            <span className="fjPlayerName">{player.name}</span>
                                            <span className="fjPlayerStatus">
                                                {hasValue ? this.props.receivedText : this.props.waitingText}
                                            </span>
                                        </div>
                                    );
                                })}
                            </li>
                        );
                    })}
            </ul>
        );
    }
}
