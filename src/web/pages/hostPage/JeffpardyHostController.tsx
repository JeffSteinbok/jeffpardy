// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { IJeffpardyBoard } from "./gameBoard/JeffpardyBoard";
import { Logger } from "../../utilities/Logger";
import { IScoreboard } from "./scoreboard/Scoreboard";
import { WebServerApiManager, IApiExecutionContext } from "../../utilities/WebServerApiManager";
import { IHostPage, HostPageViewMode } from "./HostPage";
import { IHostSignalRClient, HostSignalRClient } from "./HostSignalRClient";
import { IPlayer, IBuzzerAttempt, TeamDictionary, ITeam } from "../../Types";
import { Debug, DebugFlags } from "../../utilities/Debug";
import {
    RoundDescriptor,
    IGameData,
    IGameRound,
    FinalJeffpardyWagerDictionary,
    FinalJeffpardyAnswerDictionary,
} from "./Types";
import { ICategory, IClue } from "../../Types";
import { playerViewEnabled } from "../../utilities/playerView";
import { ApplicationInsights } from "@microsoft/applicationinsights-web";
const appInsights = new ApplicationInsights({
    config: {
        disableTelemetry: playerViewEnabled && location.hostname === "127.0.0.1",
        instrumentationKey: "bd4b6a26-6089-4825-b9d4-0f7db9f5631a",
        /* ...Other Configuration Options... */
    },
});

appInsights.loadAppInsights();
appInsights.trackPageView(); // Manually call trackPageView to establish the current user/session/pageview

/**
 * This class is to be passed down to pages and components so they can interact with
 * global state in a type-safe manner.
 */
export class JeffpardyHostController {
    hostPage: IHostPage;
    jeffpardyBoard: IJeffpardyBoard;
    scoreboard: IScoreboard;

    teams: TeamDictionary = {};
    teamCount: number;
    gameData: IGameData;
    categories: ICategory[];
    buzzerActive: boolean = false;

    hostSignalRClient: IHostSignalRClient;

    accessCode: string = null;

    finalJeffpardyWagers: FinalJeffpardyWagerDictionary = {};
    finalJeffpardyAnswers: FinalJeffpardyAnswerDictionary = {};

    private static readonly ACCESS_CODE_COOKIE = "jeffpardy_access_code";

    historyId: string = null;

    public presentMedia(cue: string) {
        if (playerViewEnabled)
            void this.hostSignalRClient.hubConnection.invoke("PresentMedia", this.gameCode, cue).catch(console.error);
    }

    constructor(private gameCode: string, private hostCode: string) {
        this.hostSignalRClient = new HostSignalRClient(this, gameCode, hostCode);
        this.accessCode = this.getStoredAccessCode();
    }

    public getAccessCodeHeaders(): Record<string, string> {
        return { "X-Access-Code": this.accessCode ?? "" };
    }

    private saveAccessCodeCookie(code: string): void {
        document.cookie = `${JeffpardyHostController.ACCESS_CODE_COOKIE}=${encodeURIComponent(
            code
        )};path=/;SameSite=Strict`;
    }

    private getStoredAccessCode(): string | null {
        const match = document.cookie.match(
            new RegExp(`(?:^|; )${JeffpardyHostController.ACCESS_CODE_COOKIE}=([^;]*)`)
        );
        return match ? decodeURIComponent(match[1]) : null;
    }

    public hasStoredAccessCode(): boolean {
        return this.accessCode != null;
    }

    public clearAccessCode(): void {
        this.accessCode = null;
        document.cookie = `${JeffpardyHostController.ACCESS_CODE_COOKIE}=;path=/;SameSite=Strict;max-age=0`;
    }

    public validateAccessCode(code: string, onValid: () => void, onInvalid: () => void) {
        const wsam: WebServerApiManager = new WebServerApiManager();
        const context: IApiExecutionContext = {
            apiName: "/api/Access/Validate",
            json: true,
            success: () => {
                this.accessCode = code;
                this.saveAccessCodeCookie(code);
                onValid();
            },
            error: () => {
                onInvalid();
            },
        };
        wsam.executePostApi(context, { code: code });
    }

    public async registerRoomGame() {
        if (!this.hasStoredAccessCode()) return;
        const response = await fetch("/api/RoomHistory/Enabled");
        if (!response.ok) throw new Error("Could not check room history settings.");
        if (!(await response.json()).enabled) return;
        const registration = await fetch("/api/RoomHistory/Register", {
            method: "POST",
            headers: { ...this.getAccessCodeHeaders(), "Content-Type": "application/json" },
            body: JSON.stringify({ gameCode: this.gameCode, hostCode: this.hostCode }),
        });
        if (!registration.ok) throw new Error("Could not register this game with the room.");
        this.historyId = (await registration.json()).id;
    }

    public categoryExclusions(roundToReplace?: number): string {
        const categories = this.gameData.rounds
            .filter((round) => round.id !== roundToReplace)
            .flatMap((round) => round.categories);
        categories.push(this.gameData.finalJeffpardyCategory);
        const params = new URLSearchParams();
        categories.forEach((category) => {
            if (category?.archiveId) params.append("exclude", category.archiveId);
        });
        return "?" + params.toString();
    }

    public recordAnswer(player: IPlayer, team: string, correct: boolean) {
        if (this.historyId) {
            this.hostSignalRClient.recordAnswer(player?.playerId ?? player?.connectionId ?? null, team, correct);
        }
    }

    public loadGameData() {
        Logger.debug("JeffpardyHostController:loadGameData");

        if (!Debug.IsFlagSet(DebugFlags.LocalCategories)) {
            const context: IApiExecutionContext = {
                apiName: "/api/Categories/GameData",
                json: true,
                headers: this.getAccessCodeHeaders(),
                success: (results: IGameData) => {
                    this.onGameDataLoaded(results);
                },
                error: null,
            };

            const wsam: WebServerApiManager = new WebServerApiManager();
            wsam.executeApi(context);
        } else {
            this.onGameDataLoaded(Debug.generateGameData());
        }
    }

    public updateSingleCategory(category: ICategory) {
        appInsights.trackEvent({ name: "UpdateSingleCategory" }, { OldCategory: category.title });

        // Find the category in GameData
        let existingRound: IGameRound = null;
        let categoryIndex: number = -1;

        this.gameData.rounds.forEach((gameRound: IGameRound, _index: number) => {
            if (categoryIndex == -1) {
                categoryIndex = gameRound.categories.indexOf(category);
                if (categoryIndex >= 0) {
                    existingRound = gameRound;
                }
            }
        });

        let roundDescriptor: RoundDescriptor = RoundDescriptor.Jeffpardy;
        if (existingRound == null) {
            roundDescriptor = RoundDescriptor.FinalJeffpardy;
        } else if (existingRound.id == 1) {
            roundDescriptor = RoundDescriptor.SuperJeffpardy;
        }

        if (!Debug.IsFlagSet(DebugFlags.LocalCategories)) {
            const context: IApiExecutionContext = {
                apiName: "/api/Categories/RandomCategory/" + roundDescriptor + this.categoryExclusions(),
                json: true,
                headers: this.getAccessCodeHeaders(),
                success: (results: ICategory) => {
                    if (existingRound != null) {
                        existingRound.categories[categoryIndex] = results;
                    } else {
                        this.gameData.finalJeffpardyCategory = results;
                    }
                    this.onGameDataLoaded(this.gameData);
                },
                error: null,
            };

            const wsam: WebServerApiManager = new WebServerApiManager();
            wsam.executeApi(context);
        } else {
            if (existingRound != null) {
                existingRound.categories[categoryIndex] = Debug.generateCategory();
            } else {
                this.gameData.finalJeffpardyCategory = Debug.generateFinalCategory();
            }
            this.onGameDataLoaded(this.gameData);
        }
    }

    public replaceSingleCategory(oldCategory: ICategory, newCategory: ICategory) {
        appInsights.trackEvent(
            { name: "ReplaceSingleCategory" },
            {
                OldCategory: oldCategory.title,
                NewCategory: newCategory.title,
            }
        );

        // Find the category in GameData
        let existingRound: IGameRound = null;
        let categoryIndex: number = -1;

        this.gameData.rounds.forEach((gameRound: IGameRound, _index: number) => {
            if (categoryIndex == -1) {
                categoryIndex = gameRound.categories.indexOf(oldCategory);
                if (categoryIndex >= 0) {
                    existingRound = gameRound;
                }
            }
        });

        if (existingRound != null) {
            existingRound.categories[categoryIndex] = newCategory;
        } else {
            this.gameData.finalJeffpardyCategory = newCategory;
        }
        this.onGameDataLoaded(this.gameData);
    }

    public updateRound(round: IGameRound) {
        appInsights.trackEvent({ name: "UpdateRound" });

        const updateRoundId = round.id;

        if (!Debug.IsFlagSet(DebugFlags.LocalCategories)) {
            const context: IApiExecutionContext = {
                apiName: "/api/Categories/RandomRound/" + updateRoundId + this.categoryExclusions(),
                json: true,
                headers: this.getAccessCodeHeaders(),
                success: (results: IGameRound) => {
                    this.gameData.rounds[updateRoundId] = results;
                    this.onGameDataLoaded(this.gameData);
                },
                error: null,
            };

            const wsam: WebServerApiManager = new WebServerApiManager();
            wsam.executeApi(context);
        } else {
            this.gameData.rounds[updateRoundId] = Debug.generateGameData().rounds[updateRoundId];
            this.onGameDataLoaded(this.gameData);
        }
    }

    public onGameDataLoaded = (gameData: IGameData) => {
        Logger.debug("JeffpardyHostController:onGameDataLoaded");

        // Assign the scores
        // Reset the daily doubles
        gameData.rounds.forEach((gameRound: IGameRound) => {
            gameRound.name = gameRound.id == 0 ? "Jeffpardy" : "Super Jeffpardy";
            gameRound.categories.forEach((category: ICategory) => {
                category.hasDailyDouble = false;
                for (let i: number = 0; i < category.clues.length; i++) {
                    category.clues[i].isDailyDouble = false;
                    category.clues[i].value = (i + 1) * 100 * (gameRound.id + 1);
                }
            });
        });

        // assign the daily doubles - 2 ^ roundIndex
        // We're going to make sure there is only one per category
        // We're going to weight them towards the bottom 3 rows.
        // There are actually 30 spots on the board.  We're going
        // to triple the weight of the bottom 3 rows.
        if (!Debug.IsFlagSet(DebugFlags.DailyDouble00)) {
            for (let i: number = 0; i < gameData.rounds.length; i++) {
                const round: IGameRound = gameData.rounds[i];
                const numDDs = Math.min(Math.pow(2, i), round.categories.length);

                for (let dd: number = 0; dd < numDDs; dd++) {
                    let ddCat: number;

                    // Pick a category randomly
                    do {
                        ddCat = Math.floor(Math.random() * round.categories.length);
                    } while (round.categories[ddCat].hasDailyDouble);
                    round.categories[ddCat].hasDailyDouble = true;

                    // Pick a clue randomly, but weight towards the bottom.
                    // So, pick from 11.
                    // If the number is >= 8, reduce by 6
                    // If the number is >= 5, reduce by 3
                    let ddClue: number;
                    do {
                        ddClue = Math.floor(Math.random() * 11);
                        if (ddClue >= 8) {
                            ddClue -= 6;
                        }
                        if (ddClue >= 5) {
                            ddClue -= 3;
                        }
                    } while (round.categories[ddCat].clues[ddClue].isDailyDouble);
                    round.categories[ddCat].clues[ddClue].isDailyDouble = true;
                }
            }
        } else {
            gameData.rounds[0].categories[0].hasDailyDouble = true;
            gameData.rounds[0].categories[0].clues[0].isDailyDouble = true;
        }

        if (Debug.IsFlagSet(DebugFlags.ShortRound)) {
            gameData.rounds.forEach((gameRound: IGameRound) => {
                gameRound.categories.forEach((category: ICategory) => {
                    for (let i: number = 0; i < category.clues.length; i++) {
                        category.clues[i].isAsked = true;
                    }
                    category.isAsked = true;
                });
                gameRound.categories[0].isAsked = false;
                gameRound.categories[0].clues[0].isAsked = false;
            });
        }

        this.gameData = gameData;

        this.hostPage.onGameDataLoaded(this.gameData);
    };

    public setCustomGameData(gameData: IGameData) {
        this.onGameDataLoaded(gameData);
    }

    public updateUsers(teams: TeamDictionary) {
        Logger.debug("JeffpardyHostController:updateUsers", teams);

        // Merge fake teams when FakeTeams debug flag is set
        if (Debug.IsFlagSet(DebugFlags.FakeTeams)) {
            const fakeTeams = Debug.generateFakeTeams();
            for (const key in fakeTeams) {
                if (!Object.prototype.hasOwnProperty.call(teams, key)) {
                    teams[key] = fakeTeams[key];
                }
            }
        }

        let teamCount: number = 0;

        for (const key in teams) {
            if (Object.prototype.hasOwnProperty.call(teams, key)) {
                // Copy the score over to the new teams object
                if (Object.prototype.hasOwnProperty.call(this.teams, key)) {
                    teams[key].score = this.teams[key].score;
                } else {
                    teams[key].score = 0;
                }
                teamCount++;
            }
        }

        // Final submissions are keyed by connection on the host. Reattach them
        // to the durable player's new connection without sending their contents.
        if (playerViewEnabled) {
            const previous = new Map(
                Object.values(this.teams).flatMap((team) =>
                    team.players.map((player) => [player.playerId, player.connectionId] as const)
                )
            );
            for (const team of Object.values(teams)) {
                for (const { playerId, connectionId } of team.players) {
                    const old = playerId && previous.get(playerId);
                    if (!old || old === connectionId) continue;
                    for (const entries of [this.finalJeffpardyWagers, this.finalJeffpardyAnswers]) {
                        if (Object.prototype.hasOwnProperty.call(entries, old)) {
                            entries[connectionId] = entries[old];
                            delete entries[old];
                        }
                    }
                }
            }
        }
        this.teams = teams;
        this.teamCount = teamCount;
        this.hostPage.onUpdateTeams(this.teams);
    }

    public broadcastScores = () => {
        const scores: { [key: string]: number } = {};
        Object.keys(this.teams).forEach((teamName) => {
            scores[teamName] = this.teams[teamName].score;
        });
        this.hostSignalRClient.broadcastScores(scores);
    };

    public endGame = () => {
        const scores: { [key: string]: number } = {};
        Object.keys(this.teams).forEach((teamName) => {
            scores[teamName] = this.teams[teamName].score;
        });
        return this.hostSignalRClient.endGame(scores);
    };

    public submitWager(user: IPlayer, wager: number) {
        // TODO:  Something to stop a wager from being entered twice, or after the clue is shown
        // Or, take this all out of the controller
        Logger.debug("JeffpardyHostController:submitWager", user, wager);
        this.finalJeffpardyWagers[user.connectionId] = wager;
        this.hostPage.onUpdateFinalJeffpardy(this.finalJeffpardyWagers, this.finalJeffpardyAnswers);
    }

    public submitAnswer(user: IPlayer, answer: string, responseTime: number) {
        // TODO:  Something to stop an answer from being entered twice, or after the tally has started.
        // Or, take this all out of the controller
        Logger.debug("JeffpardyHostController:submitAnswer", user, answer);
        this.finalJeffpardyAnswers[user.connectionId] = { answer: answer, responseTime: responseTime };
        this.hostPage.onUpdateFinalJeffpardy(this.finalJeffpardyWagers, this.finalJeffpardyAnswers);
    }

    public resetBuzzer() {
        this.buzzerActive = false;
        this.hostSignalRClient.resetBuzzer();
    }

    public activateBuzzer() {
        this.buzzerActive = true;
        this.jeffpardyBoard.startTimer();
        this.hostSignalRClient.activateBuzzer();
    }

    public assignBuzzedInUser(user: IPlayer, topBuzzers: IBuzzerAttempt[]) {
        // If the timer has expired, we have to not honor this...
        if (this.buzzerActive) {
            this.jeffpardyBoard.stopTimer();
            this.scoreboard.onAssignBuzzedInUser(user, topBuzzers);
        }
    }

    public setViewMode(viewMode: HostPageViewMode) {
        this.hostPage.setViewMode(viewMode);
    }

    public setJeffpardyBoard(board: IJeffpardyBoard) {
        this.jeffpardyBoard = board;
    }

    public setScoreboard(scoreboard: IScoreboard) {
        this.scoreboard = scoreboard;
    }

    public controllingTeamChange(team: ITeam) {
        this.hostPage.onControllingTeamChange(team);
    }

    public showClue(clue: IClue, category?: ICategory) {
        const round = category && this.gameData?.rounds.find((entry) => entry.categories.includes(category));
        const payload =
            this.historyId && round
                ? {
                      ...clue,
                      historyCategoryIndex: round.categories.indexOf(category),
                      historyClueIndex: category.clues.indexOf(clue),
                  }
                : clue;
        this.hostSignalRClient.showClue(payload);
        this.scoreboard.onClueShown(clue);
    }

    // This is ugly; the controller should have the GameData and send it to the
    // host page rather than the host sending it back up here.
    public startRound(round: IGameRound) {
        void this.hostSignalRClient.startRound(round).catch((err) => console.error(err));
    }

    public endRound() {
        this.jeffpardyBoard.endRound();
    }

    public setDailyDoubleWager(wager: number) {
        this.scoreboard.onSetDailyDoubleWager(wager);
    }

    public showQuestion() {
        this.jeffpardyBoard.showQuestion();
    }

    public showBoard = (): boolean => {
        return this.jeffpardyBoard.showBoard();
    };

    public advanceCategoryReveal = () => {
        this.jeffpardyBoard.advanceCategoryReveal();
    };

    public onCategoryRevealComplete = () => {
        this.scoreboard.onStartNormalRound();
    };

    public startNewRound = (serverAlreadyStarted = false) => {
        this.hostPage.startNewRound(serverAlreadyStarted);
        this.scoreboard.onStartCategoryReveal();
    };

    public startIntermission = () => {
        this.scoreboard.onStartIntermission();
    };

    public buzzerTimeout = () => {
        this.buzzerActive = false;
        this.scoreboard.onBuzzerTimeout();
    };

    public startFinalJeffpardy = () => {
        // This line should move most likely.
        this.controllingTeamChange(null);
        this.scoreboard.onStartFinalJeffpardy();
        this.hostPage.startFinalJeffpardy();

        // Auto-populate fake wagers and answers for testing
        if (Debug.IsFlagSet(DebugFlags.FakeTeams)) {
            this.finalJeffpardyWagers = Debug.generateFakeWagers(this.teams);
            this.finalJeffpardyAnswers = Debug.generateFakeAnswers(this.teams);
            this.hostPage.onUpdateFinalJeffpardy(this.finalJeffpardyWagers, this.finalJeffpardyAnswers);
        }

        const scores: { [key: string]: number } = {};

        // Get all the scores
        Object.keys(this.teams).map((teamName, _index) => {
            scores[teamName] = this.teams[teamName].score;
        });

        this.hostSignalRClient.startFinalJeffpardy(scores);
    };

    public showFinalJeffpardyClue = (clue: IClue) => {
        const payload = this.historyId ? { ...clue, finalHistoryCategory: this.gameData.finalJeffpardyCategory } : clue;
        this.hostSignalRClient.showClue(payload);
        this.hostSignalRClient.showFinalJeffpardyClue();
    };

    public endFinalJeffpardy = () => {
        appInsights.trackEvent({ name: "EndGame" });
        this.hostSignalRClient.endFinalJeffpardy();
    };
}
