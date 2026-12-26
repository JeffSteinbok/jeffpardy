// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { useRef, useState } from "react";

interface Props {
    pending?: boolean;
    error?: string;
    teams: string[];
    loadingRoster?: boolean;
    roster: { id: string; name: string }[];
    selectedId: string;
    team: string;
    name: string;
    onTeam: (value: string) => void;
    onName: (value: string) => void;
    onSelect: (id: string) => void;
    onSubmit: () => void;
}

export function PlayerRegistration(props: Props) {
    const team = useRef<HTMLInputElement>(null),
        name = useRef<HTMLInputElement>(null);
    const [invalid, setInvalid] = useState({ team: false, name: false });
    return (
        <div className="buzzerRegistration">
            <form
                noValidate
                onSubmit={(event) => {
                    event.preventDefault();
                    const missing = {
                        team: !team.current.value.trim(),
                        name: !props.selectedId && !name.current?.value.trim(),
                    };
                    setInvalid(missing);
                    if (missing.team || missing.name) {
                        (missing.team ? team : name).current?.focus();
                        return;
                    }
                    props.onSubmit();
                }}
            >
                <label>
                    Team name
                    <input
                        ref={team}
                        required
                        aria-invalid={invalid.team}
                        aria-describedby={invalid.team ? "missingTeam" : undefined}
                        autoFocus
                        type="text"
                        maxLength={10}
                        list="dataListTeam"
                        defaultValue={props.team}
                        onChange={(event) => {
                            props.onTeam(event.target.value);
                            setInvalid({ ...invalid, team: false });
                        }}
                    />
                </label>
                {invalid.team && (
                    <div role="alert" id="missingTeam">
                        Enter a team name.
                    </div>
                )}
                <datalist id="dataListTeam">
                    {props.teams.map((name) => (
                        <option key={name} value={name} />
                    ))}
                </datalist>
                {props.loadingRoster && (
                    <div className="rosterStatus" role="status">
                        Loading saved players…
                    </div>
                )}
                {props.roster.length > 0 && (
                    <label>
                        Play as
                        <select value={props.selectedId} onChange={(event) => props.onSelect(event.target.value)}>
                            <option value="">Guest</option>
                            <optgroup label="Returning players">
                                {props.roster.map((player) => (
                                    <option key={player.id} value={player.id}>
                                        {player.name}
                                    </option>
                                ))}
                            </optgroup>
                        </select>
                    </label>
                )}
                {!props.selectedId && (
                    <label>
                        {props.roster.length ? "Guest name" : "Player name"}
                        <input
                            type="text"
                            ref={name}
                            required
                            aria-invalid={invalid.name}
                            aria-describedby={invalid.name ? "missingPlayer" : undefined}
                            maxLength={25}
                            defaultValue={props.name}
                            onChange={(event) => {
                                props.onName(event.target.value);
                                setInvalid({ ...invalid, name: false });
                            }}
                        />
                    </label>
                )}
                {!props.selectedId && invalid.name && (
                    <div role="alert" id="missingPlayer">
                        Enter your player name.
                    </div>
                )}
                {props.error && <div role="alert">{props.error}</div>}
                <button disabled={props.pending} className="jpAction" type="submit">
                    Start
                </button>
            </form>
        </div>
    );
}
