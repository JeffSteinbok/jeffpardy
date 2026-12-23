// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import * as React from "react";
import { createRoot } from "react-dom/client";
import "../../Jeffpardy.css";
import * as signalR from "@microsoft/signalr";
import { Logger } from "../../utilities/Logger";
import { IPlayer, TeamDictionary } from "../../Types";
import { PlayerList } from "../../components/playerList/PlayerList";
import { ITeam } from "../../Types";
import { Debug } from "../../utilities/Debug";
import { SpecialKey } from "../../utilities/Key";
import { WakeLock } from "../../utilities/WakeLock";
import { Attribution } from "../../components/attribution/Attribution";

import { playerViewEnabled } from "../../utilities/playerView";
import { PlayerBoard, PlayerScores, PlayerView, PlayerSync } from "./PlayerBoard";
import { PlayerMedia, MediaUpdate } from "./PlayerMedia";
import { PlayerCategoryVoting } from "./PlayerCategoryVoting";

enum PlayerPageState {
    FrontPage,
    Lobby,
    Buzzer,
    FinalJeffpardy,
}

export type IPlayerPageProps = Record<string, never>;

enum ConnectionStatus {
    Connected,
    Reconnecting,
    Disconnected,
}

export interface IPlayerPageState {
    view?: PlayerView;
    gameCode: string;
    teams: TeamDictionary;
    hubConnection: signalR.HubConnection;
    registeredConnection: signalR.HubConnection;
    name: string;
    team: string;
    playerPageState: PlayerPageState;
    buzzerActive: boolean;
    buzzerEarlyClickLock: boolean;
    buzzerLocked: boolean;
    buzzed: boolean;
    buzzedInUser: IPlayer;
    buzzedInUserReactionTime: number;
    isWinner: boolean;
    isTeamWinner: boolean;
    reactionTime: number;
    finalJeffpardyMaxWager: number;
    finalJeffpardyWager: number;
    finalJeffpardyAnswer: string;
    finalJeffpardyWagerEnabled: boolean;
    finalJeffpardyAnswerEnabled: boolean;
    finalJeffpardyScores: { [key: string]: number };
    scores: { [key: string]: number };
    gameOver: boolean;
    lockedInPlayerIds: string[];
    gameCodeInputLength: number;
    toastMessage: string; // Transient notification text; auto-clears after 3s via showToast
    connectionStatus: ConnectionStatus;
}

/**
 * Root page for the player experience.
 */
export class PlayerPage extends React.Component<IPlayerPageProps, IPlayerPageState> {
    buzzerActivateTime: Date;
    gameCodeTemp: string = "";
    handicap: number = 0;
    finalJeffpardyWagerTemp: number = 0;
    finalJeffpardyAnswerTemp: string = "";
    finalJeffpardyClueShownTime: Date;

    teamTemp: string = "";
    nameTemp: string = "";
    selectedRosterId: string = "";
    roomRoster: { id: string; name: string }[] = [];

    private loadRoster(gameCode: string) {
        this.roomRoster = [];
        this.selectedRosterId = "";
        void fetch("/api/RoomHistory/Lobby/" + encodeURIComponent(gameCode) + "/Roster")
            .then((response) => (response.ok ? response.json() : []))
            .then((roster) => {
                if (this.state.gameCode === gameCode) {
                    this.roomRoster = roster;
                    this.forceUpdate();
                }
            })
            .catch(() => {});
    }
    joinedViaHashCode: boolean = false;
    isReconnecting: boolean = false;
    hiddenAt: number = 0;
    toastTimeout: ReturnType<typeof setTimeout> | null = null;
    buzzerLockTimeout: ReturnType<typeof setTimeout> | null = null;
    wakeLock: WakeLock = new WakeLock();

    constructor(props: IPlayerPageProps) {
        super(props);

        const urlParams = new URLSearchParams(window.location.search);
        const debugParam: string = urlParams.get("debugMode");
        Debug.SetFlags(Number.parseInt(debugParam, 16));

        const hasHashCode = window.location.hash.length == 7;
        this.joinedViaHashCode = hasHashCode;

        this.state = {
            gameCode: "",
            teams: {},
            hubConnection: null,
            registeredConnection: null,
            name: null,
            team: null,
            playerPageState: hasHashCode ? PlayerPageState.Lobby : PlayerPageState.FrontPage,
            buzzerActive: false,
            buzzerEarlyClickLock: false,
            buzzerLocked: false,
            buzzed: false,
            buzzedInUser: null,
            buzzedInUserReactionTime: 0,
            isWinner: false,
            isTeamWinner: false,
            reactionTime: 0,
            finalJeffpardyMaxWager: 0,
            finalJeffpardyWager: -1,
            finalJeffpardyAnswer: null,
            finalJeffpardyWagerEnabled: true,
            finalJeffpardyAnswerEnabled: true,
            finalJeffpardyScores: null,
            scores: null,
            gameOver: false,
            lockedInPlayerIds: [],
            gameCodeInputLength: 0,
            toastMessage: null,
            connectionStatus: ConnectionStatus.Connected,
        };
    }

    // Display a brief notification overlay that auto-dismisses after 3 seconds
    showToast = (message: string) => {
        if (this.toastTimeout) clearTimeout(this.toastTimeout);
        this.setState({ toastMessage: message });
        this.toastTimeout = setTimeout(() => {
            this.setState({ toastMessage: null });
        }, 3000);
    };

    // Returns a durable, per-game player identity persisted in localStorage. This lets the
    // server re-associate a player with their slot after a reconnect (which changes the SignalR
    // connection id), so in-flight buzzes/answers aren't silently dropped.
    getPlayerId = (gameCode: string): string => {
        if (!gameCode) return null;
        const key = "jeffpardy:playerId:" + gameCode.toUpperCase();
        try {
            let playerId = window.localStorage.getItem(key);
            if (!playerId) {
                playerId = crypto.randomUUID();
                window.localStorage.setItem(key, playerId);
            }
            return playerId;
        } catch {
            // localStorage unavailable (e.g. private mode); fall back to no durable id.
            return null;
        }
    };

    componentDidMount = () => {
        window.addEventListener("keydown", this.handleKeyDown);
        document.addEventListener("visibilitychange", this.onVisibilityChange);

        // Keep the phone/screen awake while on the buzzer so it doesn't sleep mid-game.
        void this.wakeLock.enable();

        this.buildAndStartConnection(() => {
            if (window.location.hash.length == 7) {
                this.joinedViaHashCode = true;
                this.gameCodeTemp = window.location.hash.substr(1);
                this.setGameCode();
            }
        });
    };

    buildAndStartConnection = (onFirstConnect?: () => void) => {
        const hubConnection: signalR.HubConnection = new signalR.HubConnectionBuilder()
            .withUrl("/hub/game")
            .withAutomaticReconnect()
            .build();

        this.registerHubHandlers(hubConnection);

        this.setState({ hubConnection, registeredConnection: null }, () => {
            hubConnection
                .start()
                .then(() => {
                    Logger.debug("Connection started!");
                    this.isReconnecting = false;
                    this.setState({ connectionStatus: ConnectionStatus.Connected });
                    if (onFirstConnect) {
                        onFirstConnect();
                    }
                })
                .catch(() => {
                    Logger.debug("Connection start failed");
                    this.isReconnecting = false;
                    this.setState({ connectionStatus: ConnectionStatus.Disconnected });
                });
        });
    };

    private media = React.createRef<PlayerMedia>();

    registerHubHandlers = (hubConnection: signalR.HubConnection) => {
        if (playerViewEnabled) {
            hubConnection.on("playerMedia", (update: MediaUpdate) => {
                if (hubConnection === this.state.registeredConnection) this.media.current?.follow(update);
            });
            hubConnection.on("playerView", (view: PlayerView) => {
                if (hubConnection !== this.state.hubConnection) return;
                this.setState((previous) => ((previous.view?.revision ?? 0) < view.revision ? { view } : null));
            });
            hubConnection.on("playerSync", (sync: PlayerSync & { media?: MediaUpdate; serverNow?: number }) => {
                if (hubConnection !== this.state.hubConnection) return;
                this.media.current?.follow(sync.media, sync.serverNow);
                if (sync.active) this.buzzerActivateTime = new Date(Date.now() - sync.elapsed);
                if (sync.finalElapsed) this.finalJeffpardyClueShownTime = new Date(Date.now() - sync.finalElapsed);
                this.setState({
                    view: sync.view,
                    reactionTime: 0,
                    scores: sync.scores,
                    buzzerActive: sync.active,
                    buzzerLocked: sync.locked || !!sync.winner,
                    isTeamWinner: sync.locked,
                    buzzed: false,
                    buzzedInUser: sync.winner,
                    buzzedInUserReactionTime: sync.winningTime,
                    isWinner: sync.winner?.connectionId === hubConnection.connectionId,
                });
                // Reconcile optimistic form locks with the server after a dropped submission.
                if (sync.view?.phase === "FinalCategory") {
                    this.setState({ finalJeffpardyWagerEnabled: !sync.wagered }, () => {
                        if (!sync.wagered && (sync.scores[this.state.team] ?? 0) <= 0) {
                            this.finalJeffpardyWagerTemp = 0;
                            this.submitFinalJeffpardyWager();
                        }
                    });
                }
                if (sync.view?.phase === "FinalClue" || sync.view?.phase === "FinalTally") {
                    this.setState({
                        finalJeffpardyAnswerEnabled: sync.view.phase === "FinalClue" && !sync.answered,
                        finalJeffpardyAnswer: sync.answered ? "" : null,
                    });
                }
            });
        }

        hubConnection.on("updateUsers", (teams: { [key: string]: ITeam }) => {
            Logger.debug("Update Users: " + JSON.stringify(teams));
            this.setState({ teams: teams });
        });

        hubConnection.on("broadcastScores", (scores: { [key: string]: number }) => {
            Logger.debug("Broadcast Scores: " + JSON.stringify(scores));
            this.setState({ scores: scores });
        });

        hubConnection.on("endGame", (scores: { [key: string]: number }) => {
            Logger.debug("Game Over: " + JSON.stringify(scores));
            this.setState({ scores: scores, gameOver: true });
        });

        hubConnection.on("assignWinner", (user: IPlayer, reactionTime: number) => {
            Logger.debug("Winner Assigned " + JSON.stringify(user));

            this.setState({
                buzzedInUser: user,
                buzzedInUserReactionTime: reactionTime,
            });
            if (this.state.hubConnection.connectionId == user.connectionId) {
                this.setState({ isWinner: true });
            } else {
                this.setState({ buzzerLocked: true });
            }

            if (this.state.team == user.team) {
                this.setState({ isTeamWinner: true });
            }
        });

        hubConnection.on("resetBuzzer", (_nick: string, _receivedMessage: string) => {
            this.setState({
                buzzed: false,
                buzzerActive: false,
                buzzerLocked: false,
                buzzerEarlyClickLock: false,
                buzzedInUser: null,
                buzzedInUserReactionTime: 0,
                reactionTime: 0,
                isWinner: false,
                isTeamWinner: false,
            });
        });

        hubConnection.on("activateBuzzer", (_nick: string, _receivedMessage: string) => {
            this.buzzerActivateTime = new Date();
            Logger.debug("Buzzer activated at " + this.buzzerActivateTime.getTime());
            if (playerViewEnabled || !this.state.isTeamWinner) {
                this.setState({ buzzed: false });
                this.setState({ buzzerLocked: false });
                this.setState({ buzzedInUser: null });
                this.setState({ buzzedInUserReactionTime: 0 });
                this.setState({ reactionTime: 0 });
            }
            this.setState({ buzzerActive: true });
        });

        hubConnection.on("startFinalJeffpardy", (scores: { [key: string]: number }) => {
            Logger.debug("on startFinalJeffpardy", this.state.team);

            // If not registered yet, bail
            if (this.state.team == null) {
                return;
            }

            // Get the max wager for this team.
            // If negative, then 0
            const maxWager: number = Math.max(scores[this.state.team] ?? 0, 0);

            this.setState({
                playerPageState: PlayerPageState.FinalJeffpardy,
                finalJeffpardyMaxWager: maxWager,
                finalJeffpardyScores: scores,
                scores: scores,
            });

            // If max wager is 0, just set it.
            if (maxWager == 0 && (!playerViewEnabled || this.state.registeredConnection)) {
                this.finalJeffpardyWagerTemp = 0;
                this.submitFinalJeffpardyWager();
            }
        });

        hubConnection.on("showFinalJeffpardyClue", () => {
            this.finalJeffpardyClueShownTime = new Date();
            Logger.debug("on showFinalJeffpardyClue");

            // If not registered yet, bail
            if (this.state.team == null) {
                return;
            }

            this.setState({
                playerPageState: PlayerPageState.FinalJeffpardy,
                finalJeffpardyWagerEnabled: false,
            });
        });

        hubConnection.on("endFinalJeffpardy", () => {
            Logger.debug("on endFinalJeffpardy");

            // If not registered yet, bail
            if (this.state.team == null) {
                return;
            }

            this.setState({
                playerPageState: PlayerPageState.FinalJeffpardy,
                finalJeffpardyWagerEnabled: false,
                finalJeffpardyAnswerEnabled: false,
            });
        });

        hubConnection.on("wagerLockedIn", (connectionId: string) => {
            Logger.debug("on wagerLockedIn", connectionId);
            this.setState({
                lockedInPlayerIds: [...this.state.lockedInPlayerIds, connectionId],
            });
        });

        hubConnection.onreconnecting?.(() => {
            if (this.state.hubConnection !== hubConnection) return;
            this.isReconnecting = true;
            this.media.current?.disconnect();
            this.setState({ connectionStatus: ConnectionStatus.Reconnecting, registeredConnection: null });
        });

        hubConnection.onreconnected?.(() => {
            if (this.state.hubConnection !== hubConnection) return;
            this.isReconnecting = false;
            this.setState({ connectionStatus: ConnectionStatus.Connected }, this.reregisterWithGame);
        });

        hubConnection.onclose(() => {
            if (this.state.hubConnection !== hubConnection) return;
            this.media.current?.disconnect();
            Logger.debug("Connection closed");
            this.isReconnecting = false;
            this.setState({ connectionStatus: ConnectionStatus.Disconnected, registeredConnection: null });
        });
    };

    onVisibilityChange = () => {
        if (document.visibilityState === "hidden") {
            this.hiddenAt = Date.now();
            return;
        }

        // Page resumed — if hidden for more than 2s, throw away the old connection
        // and build a completely new one. We cannot trust the old connection at all
        // after a mobile suspend.
        const hiddenMs = this.hiddenAt ? Date.now() - this.hiddenAt : 0;
        this.hiddenAt = 0;

        if (hiddenMs > 2000 && !this.isReconnecting) {
            Logger.debug(`Page resumed after ${hiddenMs}ms — building fresh connection`);
            this.isReconnecting = true;
            this.media.current?.disconnect();
            this.setState({ connectionStatus: ConnectionStatus.Reconnecting });

            // Fire-and-forget stop on the old connection
            if (this.state.hubConnection) {
                this.state.hubConnection.stop().catch(() => {});
            }

            this.buildAndStartConnection(() => {
                this.reregisterWithGame();
            });
        }
    };

    reregisterWithGame = () => {
        const hubConnection = this.state.hubConnection;
        if (this.state.gameCode && this.state.name && this.state.team) {
            hubConnection
                .invoke(
                    "connectPlayer",
                    this.state.gameCode,
                    this.state.team,
                    this.state.name,
                    this.getPlayerId(this.state.gameCode)
                )
                .then(() => this.markRegistered(hubConnection))
                .catch((err) => console.error("Failed to re-register player:", err));
        } else if (this.state.gameCode) {
            this.state.hubConnection
                .invoke("connectPlayerLobby", this.state.gameCode)
                .catch((err) => console.error("Failed to re-register in lobby:", err));
        }
    };

    private markRegistered(hubConnection: signalR.HubConnection) {
        if (this.state.hubConnection !== hubConnection) return;
        this.setState({ registeredConnection: hubConnection });
        if (playerViewEnabled) {
            void hubConnection
                .invoke("FollowGame", this.state.gameCode)
                .catch(() => this.showToast("Live board unavailable. Check your game code and rejoin."));
        }
    }

    registerPlayer = () => {
        const rosterPlayer = this.roomRoster.find((player) => player.id === this.selectedRosterId);
        if ((!rosterPlayer && this.nameTemp == "") || this.teamTemp == "") {
            this.showToast("Please fill in a team name and player name.");
            return;
        }

        this.media.current?.unlock();
        this.setState(
            {
                name: rosterPlayer?.name ?? this.nameTemp,
                team: this.teamTemp,
                playerPageState: PlayerPageState.Buzzer,
            },
            () => {
                const playerId = this.getPlayerId(this.state.gameCode);
                const hubConnection = this.state.hubConnection;
                const join = rosterPlayer
                    ? hubConnection.invoke(
                          "connectRosterPlayer",
                          this.state.gameCode,
                          this.teamTemp,
                          rosterPlayer.id,
                          playerId
                      )
                    : hubConnection.invoke(
                          "connectPlayer",
                          this.state.gameCode,
                          this.teamTemp,
                          this.nameTemp,
                          playerId
                      );
                void join
                    .then(() => this.markRegistered(hubConnection))
                    .catch(() => {
                        this.showToast("Could not join. Choose a player and try again.");
                        this.setState({ playerPageState: PlayerPageState.Lobby });
                    });
            }
        );
    };

    setGameCode = () => {
        if (this.gameCodeTemp.length != 6) {
            this.showToast("Please enter a 6 character game code.");
            return;
        }

        this.state.hubConnection
            .invoke("connectPlayerLobby", this.gameCodeTemp)
            .then(() => {
                window.location.hash = this.gameCodeTemp.toUpperCase();
                this.setState(
                    {
                        gameCode: this.gameCodeTemp.toUpperCase(),
                        playerPageState: PlayerPageState.Lobby,
                    },
                    () => this.loadRoster(this.state.gameCode)
                );
            })
            .catch((err) => console.error(err));
    };

    buzzIn = (e?: React.PointerEvent) => {
        // Prevent the browser from treating this as a text selection or context-menu gesture
        if (e) {
            e.preventDefault();
        }

        if (
            playerViewEnabled &&
            (!this.state.registeredConnection ||
                this.state.playerPageState !== PlayerPageState.Buzzer ||
                this.state.isTeamWinner)
        )
            return;
        if (this.state.buzzed) {
            Logger.debug("Buzzer clicked when already buzzed. Time:", new Date().getTime());
        } else if (this.state.buzzerLocked || this.state.buzzerEarlyClickLock) {
            Logger.debug("Buzzer clicked when locked. Time:", new Date().getTime());
        } else if (this.state.buzzerActive) {
            Logger.debug("Buzzer clicked when active. Time:", new Date().getTime());

            const reactionTime: number = new Date().getTime() - this.buzzerActivateTime.getTime();

            this.state.hubConnection
                .invoke(
                    "buzzIn",
                    this.state.gameCode,
                    reactionTime,
                    this.handicap,
                    this.getPlayerId(this.state.gameCode)
                )
                .catch((err) => console.error(err));
            this.setState({
                buzzed: true,
                reactionTime: reactionTime + this.handicap,
            });
        } else {
            Logger.debug("Buzzer clicked when not active - applying lockout. Time:", new Date().getTime());

            // If buzzer isn't active yet, apply a 250ms lockout
            if (!this.state.buzzerActive) {
                this.setState({ buzzerEarlyClickLock: true });

                if (this.buzzerLockTimeout) clearTimeout(this.buzzerLockTimeout);
                this.buzzerLockTimeout = setTimeout(() => {
                    Logger.debug("Lockout over. Time:", new Date().getTime());
                    this.setState({ buzzerEarlyClickLock: false });
                }, 250);
            }
        }
    };

    submitFinalJeffpardyWager = () => {
        const fjBet = this.finalJeffpardyWagerTemp;
        if (this.state.finalJeffpardyWagerEnabled) {
            if (isNaN(fjBet) || fjBet > this.state.finalJeffpardyMaxWager || fjBet < 0) {
                this.showToast("Please enter a wager between 0 and " + this.state.finalJeffpardyMaxWager + ".");
                return;
            } else {
                this.state.hubConnection
                    .invoke(
                        "submitWager",
                        this.state.gameCode,
                        this.finalJeffpardyWagerTemp,
                        this.getPlayerId(this.state.gameCode)
                    )
                    .catch((err) => console.error(err));

                this.setState({
                    finalJeffpardyWager: this.finalJeffpardyWagerTemp,
                    finalJeffpardyWagerEnabled: false,
                });
            }
        }
    };

    submitFinalJeffpardyAnswer = () => {
        if (this.state.finalJeffpardyAnswerEnabled) {
            if (this.finalJeffpardyClueShownTime == null) {
                this.showToast("You can't submit your response before the clue is shown.");
                return;
            }

            const reactionTime: number = new Date().getTime() - this.finalJeffpardyClueShownTime.getTime();

            this.state.hubConnection
                .invoke(
                    "submitAnswer",
                    this.state.gameCode,
                    this.finalJeffpardyAnswerTemp,
                    reactionTime,
                    this.getPlayerId(this.state.gameCode)
                )
                .catch((err) => console.error(err));

            this.setState({
                finalJeffpardyAnswer: this.finalJeffpardyAnswerTemp,
                finalJeffpardyAnswerEnabled: false,
            });
        }
    };

    handleKeyDown = (event: KeyboardEvent) => {
        switch (event.key) {
            case SpecialKey.SPACE:
                this.buzzIn();
                break;
        }
    };

    componentWillUnmount() {
        window.removeEventListener("keydown", this.handleKeyDown);
        document.removeEventListener("visibilitychange", this.onVisibilityChange);
        void this.wakeLock.disable();
        if (this.toastTimeout) clearTimeout(this.toastTimeout);
        if (this.buzzerLockTimeout) clearTimeout(this.buzzerLockTimeout);
        if (this.state.hubConnection) {
            this.state.hubConnection.stop();
        }
    }

    public render() {
        let buzzerButtonText: string = this.state.buzzerActive ? "Buzz" : "Wait";
        let buzzerClassName: string;
        let showBuzzerReactionTime: boolean = false;

        if (this.state.buzzerLocked || this.state.buzzerEarlyClickLock) {
            buzzerClassName = "lockedout";
        } else if (this.state.buzzerActive) {
            if (this.state.buzzed) {
                buzzerClassName = "buzzed";
            } else {
                buzzerClassName = "active";
            }
        } else {
            buzzerClassName = "inactive";
        }

        // If the user buzzed in then....
        if (this.state.buzzedInUserReactionTime != 0) {
            buzzerButtonText = "Buzzed";
            showBuzzerReactionTime = true;
        }

        const live = playerViewEnabled && !!this.state.view;
        const view = this.state.view;
        const showingBoard =
            live && !!view.board && !this.state.buzzerActive && this.state.playerPageState === PlayerPageState.Buzzer;
        if (live && this.state.isTeamWinner && !this.state.buzzedInUser) {
            buzzerButtonText = "Locked";
            buzzerClassName = "lockedout";
        }
        if (live && !this.state.registeredConnection) {
            buzzerButtonText = "Offline";
            buzzerClassName = "inactive";
        }
        return (
            <div id="playerPage" className={showingBoard ? "following showingBoard" : live ? "following" : undefined}>
                {playerViewEnabled && <PlayerMedia ref={this.media} joined={!!this.state.name} />}
                {this.state.playerPageState == PlayerPageState.FrontPage && (
                    <button className="backButton" onClick={() => (window.location.href = "/")}>
                        ← Back
                    </button>
                )}
                {this.state.playerPageState == PlayerPageState.Lobby && (
                    <button className="backButton" onClick={() => (window.location.href = "/player")}>
                        ← Exit
                    </button>
                )}
                {this.state.toastMessage && <div className="toast">{this.state.toastMessage}</div>}
                {this.state.connectionStatus !== ConnectionStatus.Connected && (
                    <div className="connectionBanner">
                        {this.state.connectionStatus === ConnectionStatus.Reconnecting
                            ? "Reconnecting..."
                            : "Disconnected — waiting for network..."}
                    </div>
                )}
                <img src="/images/JeffpardyTitle.png" className="title" alt="Jeffpardy" />
                <div className="gameCode jeffpardy-label">{this.state.gameCode}</div>

                {this.state.playerPageState == PlayerPageState.FrontPage && (
                    <div className="gameCodeEntry">
                        <h1>Enter Game Code</h1>
                        <form
                            onSubmit={(e) => {
                                e.preventDefault();
                                this.setGameCode();
                            }}
                        >
                            <input
                                autoFocus
                                type="text"
                                maxLength={6}
                                aria-label="Game code"
                                onChange={(e) => {
                                    this.gameCodeTemp = e.target.value;
                                    this.setState({ gameCodeInputLength: e.target.value.length });
                                }}
                            />
                            <p />
                            <button type="submit" disabled={this.state.gameCodeInputLength !== 6}>
                                Start
                            </button>
                        </form>
                        <div className="flexGrowSpacer" />
                    </div>
                )}
                {this.state.playerPageState != PlayerPageState.FrontPage && (
                    <div id="playerPageMain">
                        <div className="buzzerCurrentUserView">
                            {live && (
                                <PlayerScores
                                    teams={Object.keys(this.state.teams)}
                                    scores={this.state.scores}
                                    gameOver={this.state.gameOver}
                                    view={view}
                                    winner={this.state.buzzedInUser}
                                    active={this.state.buzzerActive}
                                />
                            )}
                            {live && this.state.playerPageState === PlayerPageState.FinalJeffpardy && (
                                <PlayerBoard view={view} />
                            )}
                            {this.state.playerPageState == PlayerPageState.Lobby && (
                                <div>
                                    <h1>Register</h1>
                                    <div className="buzzerRegistration">
                                        <form
                                            onSubmit={(e) => {
                                                e.preventDefault();
                                                this.registerPlayer();
                                            }}
                                        >
                                            <div>Team Name</div>
                                            <input
                                                autoFocus
                                                type="text"
                                                maxLength={10}
                                                list="dataListTeam"
                                                aria-label="Team name"
                                                onChange={(e) => {
                                                    this.teamTemp = e.target.value;
                                                }}
                                            />

                                            <datalist id="dataListTeam">
                                                {Object.keys(this.state.teams)
                                                    .sort()
                                                    .map((teamName, key) => (
                                                        <option key={key} value={teamName} />
                                                    ))}
                                            </datalist>

                                            <p />
                                            {this.roomRoster.length > 0 && (
                                                <label>
                                                    Saved player{" "}
                                                    <select
                                                        value={this.selectedRosterId}
                                                        onChange={(event) => {
                                                            this.selectedRosterId = event.target.value;
                                                            this.forceUpdate();
                                                        }}
                                                    >
                                                        <option value="">Play as a guest</option>
                                                        {this.roomRoster.map((player) => (
                                                            <option key={player.id} value={player.id}>
                                                                {player.name}
                                                            </option>
                                                        ))}
                                                    </select>
                                                </label>
                                            )}
                                            {!this.selectedRosterId && <div>Player Name</div>}
                                            {!this.selectedRosterId && (
                                                <input
                                                    type="text"
                                                    maxLength={25}
                                                    aria-label="Player name"
                                                    onChange={(e) => {
                                                        this.nameTemp = e.target.value;
                                                    }}
                                                />
                                            )}
                                            <p />
                                            <button type="submit">Start</button>
                                        </form>
                                    </div>
                                </div>
                            )}
                            {this.state.playerPageState == PlayerPageState.Buzzer && (
                                <div className="playerControls">
                                    <h1>{this.state.name}</h1>
                                    <h2>{this.state.team}</h2>

                                    <PlayerCategoryVoting
                                        connection={this.state.registeredConnection}
                                        gameCode={this.state.gameCode}
                                    >
                                        {live && <PlayerBoard view={view} stopped={!!this.state.buzzedInUser} />}
                                        <div className="buzzerHint">
                                            Wait for the button to turn green before buzzing in.
                                            <br />
                                            Click, touch or press SPACE to activate.
                                        </div>

                                        <button
                                            hidden={
                                                live &&
                                                (this.state.gameOver ||
                                                    view.dailyDouble ||
                                                    view.phase === "Intermission")
                                            }
                                            id="buzzer"
                                            className={buzzerClassName}
                                            onPointerDown={this.buzzIn}
                                        >
                                            <div>{buzzerButtonText}</div>
                                            {showBuzzerReactionTime && (
                                                <div className="reactionTime">{this.state.reactionTime} ms</div>
                                            )}
                                        </button>

                                        <div className="handicapSection">
                                            Handicap:
                                            <select
                                                id="handicap"
                                                aria-label="Buzzer handicap"
                                                defaultValue={this.handicap}
                                                onChange={(e) => (this.handicap = Number.parseInt(e.target.value, 10))}
                                            >
                                                <option value="0">0 ms</option>
                                                <option value="50">50 ms</option>
                                                <option value="100">100 ms</option>
                                                <option value="150">150 ms</option>
                                                <option value="200">200 ms</option>
                                                <option value="250">250 ms</option>
                                                <option value="300">300 ms</option>
                                            </select>
                                        </div>

                                        {this.state.buzzedInUser != null && (
                                            <div
                                                className={
                                                    "buzzedInUser " +
                                                    (this.state.buzzedInUser.name == this.state.name
                                                        ? " buzzedInWinner"
                                                        : "")
                                                }
                                            >
                                                <div className="buzzedInUserTitle">Buzzed In</div>
                                                <div className="buzzedInUserName">{this.state.buzzedInUser.name}</div>
                                                <div className="buzzedInUserTeam">{this.state.buzzedInUser.team}</div>
                                                <div className="buzzedInUserTeam">
                                                    {this.state.buzzedInUserReactionTime} ms
                                                </div>
                                            </div>
                                        )}
                                    </PlayerCategoryVoting>
                                </div>
                            )}
                            {this.state.playerPageState == PlayerPageState.FinalJeffpardy &&
                                !(live && this.state.gameOver) && (
                                    <div className="finalJeffpardy">
                                        <h1>{this.state.name}</h1>
                                        <h2>Team: {this.state.team}</h2>
                                        {live &&
                                            view.phase === "FinalCategory" &&
                                            !this.state.finalJeffpardyWagerEnabled && <strong>Wager locked</strong>}
                                        {(!live || this.state.finalJeffpardyWagerEnabled) && (
                                            <>
                                                <div>Wager Amount</div>
                                                <form
                                                    onSubmit={(e) => {
                                                        e.preventDefault();
                                                        this.submitFinalJeffpardyWager();
                                                    }}
                                                >
                                                    <input
                                                        autoFocus
                                                        type="number"
                                                        min={0}
                                                        max={this.state.finalJeffpardyMaxWager}
                                                        aria-label="Final Jeffpardy wager"
                                                        onChange={(e) => {
                                                            this.finalJeffpardyWagerTemp = Number.parseInt(
                                                                e.target.value,
                                                                10
                                                            );
                                                        }}
                                                        disabled={!this.state.finalJeffpardyWagerEnabled}
                                                        defaultValue={this.state.finalJeffpardyMaxWager == 0 ? "0" : ""}
                                                    />
                                                    {this.state.finalJeffpardyMaxWager > 0 && (
                                                        <div>
                                                            <i>
                                                                Enter a value up to {this.state.finalJeffpardyMaxWager}.
                                                            </i>
                                                        </div>
                                                    )}
                                                    {this.state.finalJeffpardyWagerEnabled && (
                                                        <button type="submit">Submit Wager</button>
                                                    )}
                                                    {!this.state.finalJeffpardyWagerEnabled && (
                                                        <div>Wager Locked 🔒</div>
                                                    )}
                                                </form>
                                                {this.state.finalJeffpardyWager >= 0 && (
                                                    <div className="finalTallyDivider"></div>
                                                )}
                                            </>
                                        )}
                                        {(live
                                            ? view.phase === "FinalClue" || view.phase === "FinalTally"
                                            : this.state.finalJeffpardyWager >= 0) && (
                                            <div>
                                                <form
                                                    onSubmit={(e) => {
                                                        e.preventDefault();
                                                        this.submitFinalJeffpardyAnswer();
                                                    }}
                                                >
                                                    <div>Response</div>
                                                    <input
                                                        autoFocus
                                                        disabled={!this.state.finalJeffpardyAnswerEnabled}
                                                        aria-label="Final Jeffpardy response"
                                                        onChange={(e) => {
                                                            this.finalJeffpardyAnswerTemp = e.target.value;
                                                        }}
                                                    />
                                                    <br />
                                                    {this.state.finalJeffpardyAnswerEnabled && (
                                                        <button type="submit">Submit Response</button>
                                                    )}
                                                    {!this.state.finalJeffpardyAnswerEnabled &&
                                                        this.state.finalJeffpardyAnswer != null && (
                                                            <div>Response Submitted</div>
                                                        )}
                                                    {!this.state.finalJeffpardyAnswerEnabled &&
                                                        this.state.finalJeffpardyAnswer == null && (
                                                            <div>Response Not Submitted in Time</div>
                                                        )}
                                                </form>
                                            </div>
                                        )}
                                    </div>
                                )}
                        </div>

                        <div className="buzzerUserListView">
                            <h1>
                                {this.state.gameOver
                                    ? "Final Scores"
                                    : this.state.scores
                                    ? "Scores"
                                    : "Current Players"}
                            </h1>
                            <div>
                                <PlayerList
                                    teams={this.state.teams}
                                    scores={this.state.scores}
                                    lockedInPlayerIds={this.state.lockedInPlayerIds}
                                    hilightWinner={this.state.gameOver}
                                />
                            </div>
                        </div>
                    </div>
                )}

                <Attribution />
            </div>
        );
    }
}

// Start the application
const root = document.createElement("div");
root.id = "main";
document.body.appendChild(root);
const reactRoot = createRoot(root);
reactRoot.render(<PlayerPage />);
