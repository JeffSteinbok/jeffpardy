// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { UiDialog } from "../../../components/UiDialog";
import * as React from "react";
import { DialogContent, DialogActions, Button } from "@mui/material";
import { TeamDictionary, ITeam, IPlayer, playerLabel } from "../../../Types";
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
    state: { invalid: boolean; control?: string; target?: IPlayer; busy?: boolean; failed?: boolean } = {
        invalid: false,
    };

    private remove = async () => {
        if (this.state.busy) return;
        this.setState({ busy: true, failed: false });
        try {
            await this.props.jeffpardyHostController.hostSignalRClient.removePlayer(this.state.target.playerId);
            this.setState({ target: undefined, busy: false });
        } catch {
            this.setState({ busy: false, failed: true });
        }
    };

    private label(player: IPlayer) {
        return playerLabel(player, this.props.teams[player.team]);
    }

    public render() {
        const { teams, controllingTeam, onClose } = this.props;

        const { target, busy, failed } = this.state;
        const cancel = () => this.setState({ target: undefined, failed: false });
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
                                <section key={teamName} aria-label={teamName} className="scoreTeam">
                                    <div className="teamFixupRow">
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
                                    {teams[teamName].players.length === 0 && <small>No players</small>}
                                    {teams[teamName].players.map((player) => (
                                        <div className="scorePlayer" key={player.playerId ?? player.connectionId}>
                                            <span>
                                                {this.label(player)}
                                                <small>
                                                    {player.saved ? "Saved" : "Guest"} ·{" "}
                                                    {player.connected === false ? "Disconnected" : "Connected"}
                                                </small>
                                            </span>
                                            <Button
                                                disabled={!player.playerId}
                                                aria-label={`Remove ${this.label(player)} from ${teamName}`}
                                                onClick={() => this.setState({ target: player })}
                                            >
                                                Remove
                                            </Button>
                                        </div>
                                    ))}
                                </section>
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
                {target && (
                    <UiDialog
                        open
                        title="Remove player?"
                        onClose={cancel}
                        closeDisabled={busy}
                        focusClose={false}
                        maxWidth="xs"
                        PaperProps={{ className: "gameDialog" }}
                    >
                        <DialogContent>
                            Remove <strong>{this.label(target)}</strong> from {target.team} for this game? Team scores
                            and saved players stay unchanged.
                            {failed && <p role="alert">Could not remove this player. Check the list and try again.</p>}
                        </DialogContent>
                        <DialogActions>
                            <Button autoFocus disabled={busy} onClick={cancel}>
                                Cancel
                            </Button>
                            <Button disabled={busy} onClick={this.remove}>
                                Remove
                            </Button>
                        </DialogActions>
                    </UiDialog>
                )}
            </UiDialog>
        );
    }
}
