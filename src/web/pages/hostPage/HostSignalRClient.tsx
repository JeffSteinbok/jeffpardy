// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { showNotice } from "../../components/showNotice";
import * as signalR from "@microsoft/signalr";
import { Logger } from "../../utilities/Logger";
import { JeffpardyHostController } from "./JeffpardyHostController";
import { IClue, IPlayer, IBuzzerAttempt, TeamDictionary } from "../../Types";
import { IGameRound } from "./Types";

export interface IHostSignalRClient {
    removePlayer?: (slot: string) => Promise<void>;
    dailyDoublePhase?: (team: string | null, answering: boolean) => void;
    resetBuzzer: () => void;
    activateBuzzer: () => void;
    clearClue: () => void;
    showClue: (clue: IClue) => void;
    startRound: (round: IGameRound) => Promise<void>;
    hubConnection?: signalR.HubConnection;
    categoryVotingRejoined?: EventTarget;
    broadcastScores: (scores: { [key: string]: number }) => void;
    endGame: (scores: { [key: string]: number }) => Promise<void>;
    recordAnswer: (playerId: string, team: string, correct: boolean) => void;
    startFinalJeffpardy: (scores: { [key: string]: number }) => void;
    revealFinalClue: (clue: IClue) => Promise<void>;
    endFinalJeffpardy: () => void;
}

/** SignalR client that manages the real-time connection between the host and the game hub. */
export class HostSignalRClient implements IHostSignalRClient {
    hubConnection: signalR.HubConnection;
    jeffpardyHostController: JeffpardyHostController;
    gameCode: string;
    hostCode: string;
    readonly categoryVotingRejoined = new EventTarget();
    private unloadHandler: () => void;

    constructor(jeffpardyHostController: JeffpardyHostController, gameCode: string, hostCode: string) {
        this.jeffpardyHostController = jeffpardyHostController;
        this.gameCode = gameCode;
        this.hostCode = hostCode;

        this.unloadHandler = () => {
            this.hubConnection.stop();
        };

        this.hubConnection = new signalR.HubConnectionBuilder()
            .withUrl("/hub/game")
            .withAutomaticReconnect()
            .configureLogging(signalR.LogLevel.Trace)
            .build();

        this.hubConnection
            .start()
            .then(() => {
                console.log("Connection started!");
                window.addEventListener("unload", this.unloadHandler);

                return this.connectHost();
            })
            .catch((_err) => console.log("Error while establishing connection :("));

        this.hubConnection.onreconnected?.(() => {
            void this.connectHost().catch((err) => console.error(err));
        });

        let saved = new Set<string>();
        this.hubConnection.on("savedPlayerSlots", (slots: string[]) => {
            saved = new Set(slots);
        });
        this.hubConnection.on("updateUsers", (teams: TeamDictionary) => {
            for (const team of Object.values(teams)) {
                for (const player of team.players) player.saved = saved.has(player.playerId);
            }
            Logger.debug("HostSignalRClient:on updateUsers", teams);
            this.jeffpardyHostController.updateUsers(teams);
        });

        this.hubConnection.on("submitWager", (user: IPlayer, wager: number) => {
            this.jeffpardyHostController.submitWager(user, wager);
        });

        this.hubConnection.on("submitAnswer", (user: IPlayer, answer: string, responseTime: number) => {
            this.jeffpardyHostController.submitAnswer(user, answer, responseTime);
        });

        this.hubConnection.on("assignWinner", (user: IPlayer, _winningTime: number, topBuzzers: IBuzzerAttempt[]) => {
            this.jeffpardyHostController.assignBuzzedInUser(user, topBuzzers || []);
        });
    }

    private async connectHost() {
        await this.hubConnection.invoke("connectHost", this.gameCode, this.hostCode);
        this.categoryVotingRejoined.dispatchEvent(new Event("rejoined"));
    }

    public dailyDoublePhase = (team: string | null, answering: boolean) => {
        void this.hubConnection
            .invoke("SetDailyDoublePhase", this.gameCode, team, answering)
            .catch(() => console.warn("Daily Double guidance unavailable."));
    };
    public resetBuzzer = () => {
        this.hubConnection.invoke("resetBuzzer", this.gameCode).catch((err) => console.error(err));
    };

    public activateBuzzer = () => {
        Logger.debug("HostSignalRClient:activateBuzzer");

        this.hubConnection.invoke("activateBuzzer", this.gameCode).catch((err) => console.error(err));
    };

    public startRound = (round: IGameRound) => {
        Logger.debug("HostSignalRClient:startRound");

        return this.hubConnection.invoke<void>("startRound", this.gameCode, round);
    };

    public clearClue = () => {
        this.hubConnection.invoke("clearClue", this.gameCode).catch((err) => console.error(err));
    };

    public showClue = (clue: IClue) => {
        Logger.debug("HostSignalRClient:showClue");

        this.hubConnection.invoke("showClue", this.gameCode, clue).catch((err) => console.error(err));
    };

    public broadcastScores = (scores: { [key: string]: number }) => {
        Logger.debug("HostSignalRClient:broadcastScores", scores);

        this.hubConnection.invoke("broadcastScores", this.gameCode, scores).catch((err) => console.error(err));
    };

    public endGame = (scores: { [key: string]: number }) => {
        Logger.debug("HostSignalRClient:endGame", scores);

        return this.hubConnection.invoke<void>("endGame", this.gameCode, scores);
    };

    public removePlayer = (slot: string) => this.hubConnection.invoke<void>("removePlayer", this.gameCode, slot);

    public recordAnswer = (playerId: string, team: string, correct: boolean) => {
        void this.hubConnection.invoke("recordAnswer", this.gameCode, playerId, team, correct).catch(() => {
            showNotice("Could not save the ruling. You can correct it in Room history after the game.");
        });
    };

    public startFinalJeffpardy = (scores: { [key: string]: number }) => {
        Logger.debug("HostSignalRClient:startFinalJeffpardy");

        this.hubConnection.invoke("startFinalJeffpardy", this.gameCode, scores).catch((err) => console.error(err));
    };

    public revealFinalClue = ({ clue, question }: IClue) =>
        this.hubConnection.invoke<void>("revealFinalClue", this.gameCode, clue, question);

    public endFinalJeffpardy = () => {
        Logger.debug("HostSignalRClient:endFinalJeffpardy");

        this.hubConnection.invoke("endFinalJeffpardy", this.gameCode).catch((err) => console.error(err));
    };

    public dispose = () => {
        window.removeEventListener("unload", this.unloadHandler);
    };
}
