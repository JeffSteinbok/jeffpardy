// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { UiDialog } from "../../../components/UiDialog";
import * as React from "react";
import { DialogContent, DialogActions, Button } from "@mui/material";
import { TeamDictionary, ITeam } from "../../../Types";
import { JeffpardyHostController } from "../JeffpardyHostController";

export interface ITeamFixupDialogProps {
    teams: TeamDictionary;
    controllingTeam: ITeam;
    jeffpardyHostController: JeffpardyHostController;
    onControllingUserClear: () => void;
    onScoresChanged?: () => void;
    onClose: () => void;
}

/** Dialog for adjusting team scores and the controlling team during gameplay. */
export class TeamFixupDialog extends React.Component<ITeamFixupDialogProps> {
    public render() {
        const { teams, controllingTeam, onClose } = this.props;

        return (
            <UiDialog
                title="Adjust Control &amp; Scores"
                focusClose={false}
                open={true}
                keepMounted
                maxWidth="xs"
                onClose={onClose}
                onKeyDown={(e) => {
                    if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) {
                        e.preventDefault();
                        e.stopPropagation();
                        onClose();
                    }
                }}
                PaperProps={{ className: "gameDialog" }}
            >
                <DialogContent>
                    <div className="teamFixupHeader">
                        <span className="teamFixupHeaderControl">Control</span>
                        <span className="teamFixupHeaderName">Team</span>
                        <span className="teamFixupHeaderScore">Score</span>
                    </div>
                    {Object.keys(teams)
                        .sort()
                        .map((teamName, index) => {
                            return (
                                <div key={index} className="teamFixupRow">
                                    <label>
                                        <input
                                            type="radio"
                                            name="controllingTeamName"
                                            aria-label={`Select ${teamName} as controlling team`}
                                            checked={controllingTeam && controllingTeam.name == teamName}
                                            onChange={(_e) => {
                                                this.props.onControllingUserClear();
                                                this.props.jeffpardyHostController.controllingTeamChange(
                                                    teams[teamName]
                                                );
                                            }}
                                        />
                                    </label>
                                    <span className="teamFixupName">{teamName}</span>
                                    <input
                                        type="text"
                                        className="teamFixupScore"
                                        aria-label={`Score for ${teamName}`}
                                        defaultValue={teams[teamName].score}
                                        onChange={(e) => {
                                            const newScore = Number.parseInt(e.target.value, 10);
                                            if (!Number.isNaN(newScore)) {
                                                teams[teamName].score = newScore;
                                                this.props.onScoresChanged?.();
                                            }
                                        }}
                                    />
                                </div>
                            );
                        })}
                </DialogContent>
                <DialogActions>
                    <Button onClick={onClose} className="jpCancel">
                        Cancel
                    </Button>
                    <Button onClick={onClose} color="primary" autoFocus>
                        OK
                    </Button>
                </DialogActions>
            </UiDialog>
        );
    }
}
