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
    private readonly edits = new Map<string, string>();
    private commit = () => {
        const changes = Array.from(this.edits).filter(([name]) =>
            Object.prototype.hasOwnProperty.call(this.props.teams, name)
        );
        if (
            changes.some(
                ([, value]) =>
                    !/^-?\d+$/.test(value.trim()) ||
                    !Number.isSafeInteger(Number(value)) ||
                    Number(value) < -2147483648 ||
                    Number(value) > 2147483647
            )
        ) {
            this.setState({ invalid: true });
            return;
        }
        let changed = false;
        for (const [name, value] of changes) {
            const team = this.props.teams[name];
            if (team.score !== Number(value)) {
                team.score = Number(value);
                changed = true;
            }
        }
        const control = this.state.control;
        if (
            control !== undefined &&
            Object.prototype.hasOwnProperty.call(this.props.teams, control) &&
            control !== this.props.controllingTeam?.name
        ) {
            this.props.onControllingUserClear();
            this.props.jeffpardyHostController.controllingTeamChange(this.props.teams[control]);
        }
        if (changed) this.props.onScoresChanged?.();
        this.props.onClose();
    };
    state: { invalid: boolean; control?: string } = { invalid: false };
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
                        this.commit();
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
                        .map((teamName) => {
                            return (
                                <div key={teamName} className="teamFixupRow">
                                    <label>
                                        <input
                                            type="radio"
                                            name="controllingTeamName"
                                            aria-label={`Select ${teamName} as controlling team`}
                                            checked={(this.state.control ?? controllingTeam?.name) === teamName}
                                            onChange={() => this.setState({ control: teamName })}
                                        />
                                    </label>
                                    <span className="teamFixupName">{teamName}</span>
                                    <input
                                        type="text"
                                        className="teamFixupScore"
                                        aria-label={`Score for ${teamName}`}
                                        defaultValue={teams[teamName].score}
                                        onChange={(e) => {
                                            this.edits.set(teamName, e.target.value);
                                            if (this.state.invalid) this.setState({ invalid: false });
                                        }}
                                    />
                                </div>
                            );
                        })}
                    {this.state.invalid && <p role="alert">Enter a whole number for each score.</p>}
                </DialogContent>
                <DialogActions>
                    <Button onClick={onClose} className="jpCancel">
                        Cancel
                    </Button>
                    <Button onClick={this.commit} color="primary" autoFocus>
                        OK
                    </Button>
                </DialogActions>
            </UiDialog>
        );
    }
}
