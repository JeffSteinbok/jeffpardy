// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

export interface IPlayer {
    team: string;
    name: string;
    connectionId: string;
    playerId?: string;
    connected?: boolean;
    saved?: boolean;
    seat?: number;
}

// Match the phone to the host row even when teammates share a display name.
export function playerLabel(player: IPlayer, team: ITeam) {
    const duplicate = player.seat && team?.players.some((p) => p.name === player.name && p.seat !== player.seat);
    return duplicate ? player.name + " #" + player.seat : player.name;
}

// SignalR replaces the connection on mobile resume. Final submissions belong to the durable player slot.
export function finalPlayerKey(player: IPlayer) {
    return player.playerId ? "player:" + player.playerId : player.connectionId;
}

export interface ITeam {
    name: string;

    score: number;

    players: IPlayer[];
}

export type TeamDictionary = { [key: string]: ITeam };

export interface IBuzzerAttempt {
    player: IPlayer;
    time: number;
}

export interface IClue {
    clue: string;
    question: string;
    value: number;
    isAsked: boolean;
    isDailyDouble: boolean;
}

export interface ICategory {
    archiveId?: string;
    lastPlayed?: string;
    lastPlayedDate?: string;
    title: string;
    comment: string;
    airDate: string;
    // Need to change the JSON format to fix this
    clues: IClue[];
    isAsked: boolean;
    hasDailyDouble: boolean;
}

export interface ICategoryMetadata {
    lastPlayed?: string;
    lastPlayedDate?: string;
    title: string;
    airDate: string;
    season: number;
    fileName: string;
    index: number;
}
