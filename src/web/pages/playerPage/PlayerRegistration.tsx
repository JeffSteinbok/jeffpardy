// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

interface Props {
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
    return (
        <div className="buzzerRegistration">
            <form
                onSubmit={(event) => {
                    event.preventDefault();
                    props.onSubmit();
                }}
            >
                <label>
                    Team name
                    <input
                        autoFocus
                        type="text"
                        maxLength={10}
                        list="dataListTeam"
                        defaultValue={props.team}
                        onChange={(event) => props.onTeam(event.target.value)}
                    />
                </label>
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
                            maxLength={25}
                            defaultValue={props.name}
                            onChange={(event) => props.onName(event.target.value)}
                        />
                    </label>
                )}
                <button className="jpAction" type="submit">
                    Start
                </button>
            </form>
        </div>
    );
}
