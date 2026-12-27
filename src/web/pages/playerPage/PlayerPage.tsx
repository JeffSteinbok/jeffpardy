// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import * as React from "react";
import { createRoot } from "react-dom/client";
import "../../Jeffpardy.css";
import "../../NonGame.css";
import * as signalR from "@microsoft/signalr";
import { Logger } from "../../utilities/Logger";
import { IPlayer, TeamDictionary, playerLabel } from "../../Types";
import { UiIcon } from "../../components/UiIcon";
import { PlayerList } from "../../components/playerList/PlayerList";
import { ITeam } from "../../Types";
import { Debug } from "../../utilities/Debug";
import { SpecialKey } from "../../utilities/Key";
import { WakeLock } from "../../utilities/WakeLock";
import { Attribution } from "../../components/attribution/Attribution";

import { iosInvitation } from "../../utilities/PlayerInvitation";
import { JoinChoice } from "./JoinChoice";
import { PlayerRegistration } from "./PlayerRegistration";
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
    removed?: boolean;
    dailyDouble?: { team: string; answering: boolean };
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
    joiningLobby: boolean;
    joinError?: string;
    registrationError?: string;
    registering?: boolean;
    loadingRoster: boolean;
    toastMessage: string; // Transient notification text; auto-clears after 3s via showToast
    connectionStatus: ConnectionStatus;
}

/**
 * Root page for the player experience.
 */
export class PlayerPage extends React.Component<IPlayerPageProps, IPlayerPageState> {
    buzzerActivateTime: Date;
    gameCodeTemp: string = "";
    private codeInput = React.createRef<HTMLInputElement>();
    private rosterVersion = 0;
    private confirmedConnection: string = null;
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
                    this.setState({ loadingRoster: false });
                }
            })
            .catch(() => {
                if (this.state.gameCode === gameCode) this.setState({ loadingRoster: false });
            });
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
            finalJeffpardyAnswerEnabled: false,
            finalJeffpardyScores: null,
            scores: null,
            gameOver: false,
            lockedInPlayerIds: [],
            gameCodeInputLength: 0,
            joiningLobby: false,
            loadingRoster: false,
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

    private readonly temporaryIds = new Map<string, string>();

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
            // Keep one identity across mobile resumes even when storage is unavailable.
            if (!this.temporaryIds.has(key)) this.temporaryIds.set(key, crypto.randomUUID?.() ?? null);
            return this.temporaryIds.get(key);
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

    registerHubHandlers = (hubConnection: signalR.HubConnection) => {
        // Public slot for winner attribution only. Keep using the private ID for reconnects.
        let registeredSlot: string | undefined;
        hubConnection.on("playerRegistered", (slot: string) => {
            registeredSlot = slot;
        });
        hubConnection.on("playerRemoved", () => {
            if (this.state.hubConnection !== hubConnection) return;
            window.history.replaceState(null, "", window.location.pathname);
            this.setState({ removed: true, registeredConnection: null, hubConnection: null, buzzerActive: false });
            void hubConnection.stop();
            void this.wakeLock.disable();
        });
        hubConnection.on("dailyDoublePhase", (team: string | null, answering: boolean) => {
            if (this.state.hubConnection !== hubConnection) return;
            this.setState({
                dailyDouble: team === null ? undefined : { team, answering },
                buzzerActive: false,
                buzzed: false,
                buzzerLocked: false,
                buzzedInUser: null,
                buzzerEarlyClickLock: false,
            });
        });
        hubConnection.on("updateUsers", (teams: { [key: string]: ITeam }) => {
            if (this.state.hubConnection !== hubConnection) return;
            // The server sends this even for an empty lobby, before completing the invocation.
            // Unknown codes complete without a roster. A completed RPC alone cannot confirm a join.
            this.rosterVersion++;
            this.confirmedConnection = Object.values(teams).some((team) =>
                team.players.some((player) => player.connectionId === hubConnection.connectionId)
            )
                ? hubConnection.connectionId
                : null;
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
            if (this.state.hubConnection !== hubConnection) return;
            Logger.debug("Winner Assigned " + JSON.stringify(user));

            this.setState({
                buzzedInUser: user,
                buzzedInUserReactionTime: reactionTime,
            });
            const won = registeredSlot
                ? registeredSlot === user.playerId
                : hubConnection.connectionId === user.connectionId;
            if (won) {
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
            this.setState({ dailyDouble: undefined });
            this.buzzerActivateTime = new Date();
            Logger.debug("Buzzer activated at " + this.buzzerActivateTime.getTime());
            if (!this.state.isTeamWinner) {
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
            if (maxWager == 0) {
                this.finalJeffpardyWagerTemp = 0;
                this.submitFinalJeffpardyWager();
            }
        });

        hubConnection.on("showFinalJeffpardyClue", () => {
            this.finalJeffpardyClueShownTime ??= new Date();
            Logger.debug("on showFinalJeffpardyClue");

            // If not registered yet, bail
            if (this.state.team == null) {
                return;
            }

            this.setState({
                playerPageState: PlayerPageState.FinalJeffpardy,
                finalJeffpardyWagerEnabled: false,
                finalJeffpardyAnswerEnabled: this.state.finalJeffpardyAnswer == null,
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
            registeredSlot = undefined;
            if (this.state.hubConnection !== hubConnection) return;
            this.isReconnecting = true;
            this.setState({ connectionStatus: ConnectionStatus.Reconnecting, registeredConnection: null });
        });

        hubConnection.onreconnected?.(() => {
            if (this.state.hubConnection !== hubConnection) return;
            this.isReconnecting = false;
            this.setState({ connectionStatus: ConnectionStatus.Connected }, this.reregisterWithGame);
        });

        hubConnection.onclose(() => {
            if (this.state.hubConnection !== hubConnection) return;
            Logger.debug("Connection closed");
            this.isReconnecting = false;
            this.setState({
                connectionStatus: ConnectionStatus.Disconnected,
                registeredConnection: null,
                registering: false,
                joiningLobby: false,
            });
        });
    };

    onVisibilityChange = () => {
        if (this.state.removed) return;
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

    private returnToCode = (message: string) => {
        if (window.location.hash)
            window.history.replaceState(null, "", window.location.pathname + window.location.search);
        this.setState(
            {
                playerPageState: PlayerPageState.FrontPage,
                gameCode: "",
                gameCodeInputLength: this.gameCodeTemp.length,
                name: null,
                team: null,
                teams: {},
                scores: null,
                gameOver: false,
                registeredConnection: null,
                registering: false,
                joiningLobby: false,
                joinError: message,
            },
            () => this.codeInput.current?.select()
        );
    };

    private noGame = () =>
        this.returnToCode(
            "No game found for this code. Check the six characters with the host, edit the code and try again."
        );

    reregisterWithGame = () => {
        const hubConnection = this.state.hubConnection;
        if (this.state.removed || this.state.gameOver) return;
        if (this.state.gameCode && this.state.name && this.state.team) {
            this.joinPlayer(hubConnection, this.state.team, this.state.name);
        } else if (this.state.gameCode || window.location.hash.length === 7) {
            this.gameCodeTemp = this.state.gameCode || window.location.hash.slice(1);
            this.setGameCode();
        }
    };

    private joinPlayer(hubConnection: signalR.HubConnection, team: string, name: string, rosterId?: string) {
        const version = this.rosterVersion;
        const connectionId = hubConnection.connectionId;
        const code = this.state.gameCode;
        const playerId = this.getPlayerId(code);
        const join = rosterId
            ? hubConnection.invoke("connectRosterPlayer", code, team, rosterId, playerId)
            : hubConnection.invoke("connectPlayer", code, team, name, playerId);
        void join
            .then(() => {
                if (this.state.hubConnection !== hubConnection || connectionId !== hubConnection.connectionId) return;
                if (
                    this.rosterVersion === version ||
                    !this.confirmedConnection ||
                    this.confirmedConnection !== connectionId
                ) {
                    this.noGame();
                    return;
                }
                this.setState((state) => ({
                    registeredConnection: hubConnection,
                    registering: false,
                    registrationError: undefined,
                    playerPageState:
                        state.playerPageState === PlayerPageState.FinalJeffpardy
                            ? state.playerPageState
                            : PlayerPageState.Buzzer,
                }));
            })
            .catch(() => {
                if (this.state.hubConnection !== hubConnection) return;
                this.setState({
                    registering: false,
                    name: null,
                    team: null,
                    registeredConnection: null,
                    playerPageState: PlayerPageState.Lobby,
                    registrationError: "Could not confirm your place. Check the connection and try again.",
                });
            });
    }

    registerPlayer = () => {
        const rosterPlayer = this.roomRoster.find((player) => player.id === this.selectedRosterId);
        const name = rosterPlayer?.name ?? this.nameTemp.trim();
        const team = this.teamTemp.trim();
        if (!name || !team || this.state.registering) return;
        this.setState({ name, team, registering: true, registrationError: undefined }, () =>
            this.joinPlayer(this.state.hubConnection, team, name, rosterPlayer?.id)
        );
    };

    setGameCode = () => {
        if (this.state.joiningLobby || this.gameCodeTemp.length !== 6) return;
        const gameCode = this.gameCodeTemp.toUpperCase();
        const version = this.rosterVersion;
        const hubConnection = this.state.hubConnection;
        const connectionId = hubConnection.connectionId;
        this.setState({ joiningLobby: true, joinError: undefined });
        hubConnection
            .invoke("joinPlayerLobby", gameCode, this.getPlayerId(gameCode))
            .then(() => {
                if (this.state.hubConnection !== hubConnection || connectionId !== hubConnection.connectionId) return;
                if (this.rosterVersion === version) {
                    this.noGame();
                    return;
                }
                window.location.hash = gameCode;
                this.setState(
                    { gameCode, joiningLobby: false, loadingRoster: true, playerPageState: PlayerPageState.Lobby },
                    () => this.loadRoster(gameCode)
                );
            })
            .catch(() => {
                if (this.state.hubConnection === hubConnection)
                    this.returnToCode("Could not reach the lobby. Check your connection and try again.");
            });
    };

    buzzIn = (e?: React.PointerEvent) => {
        if (this.state.dailyDouble) return;
        // Prevent the browser from treating this as a text selection or context-menu gesture
        if (e) {
            e.preventDefault();
        }

        if (!this.state.registeredConnection) return;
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
        if (this.state.playerPageState !== PlayerPageState.Buzzer || !this.state.registeredConnection) return;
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
        return (
            <div className="withAttribution">
                {this.renderPage()}
                <Attribution />
            </div>
        );
    }

    private renderPage() {
        if (this.state.removed)
            return (
                <main className="removedPlayer" role="status">
                    <h1>The host removed you from this game.</h1>
                    <a href="/Player">Join another game</a>
                </main>
            );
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

        const team = this.state.teams[this.state.team];
        const me = team?.players?.find((p) => p.connectionId === this.state.hubConnection?.connectionId);
        const displayName = me ? playerLabel(me, team) : this.state.name;
        const winner = this.state.buzzedInUser;
        if (winner) {
            buzzerButtonText = this.state.isWinner ? "You buzzed in" : "Locked out";
            showBuzzerReactionTime = this.state.buzzed;
        } else if (this.state.buzzerEarlyClickLock) {
            buzzerButtonText = "Too early";
        } else if (this.state.buzzerLocked) {
            buzzerButtonText = "Locked out";
        } else if (this.state.buzzed) {
            buzzerButtonText = "Buzzed";
        }

        const { playerPageState, gameOver, scores } = this.state;
        const entry = playerPageState === PlayerPageState.FrontPage || playerPageState === PlayerPageState.Lobby;
        // The waiting screen reuses the live buzzer. Keep its touch target and placement intact.
        const waiting = playerPageState === PlayerPageState.Buzzer && !scores && !this.state.buzzerActive;
        const pageClass = gameOver ? "jpPage jpResults" : entry ? "jpPage" : waiting ? "jpWaiting" : undefined;
        return (
            <div id="playerPage" className={pageClass}>
                {this.state.playerPageState == PlayerPageState.FrontPage && (
                    <button className="backButton" onClick={() => (window.location.href = "/")}>
                        <UiIcon name="back" /> Back
                    </button>
                )}
                {this.state.playerPageState == PlayerPageState.Lobby && (
                    <button className="backButton" onClick={() => (window.location.href = "/player")}>
                        <UiIcon name="back" /> Exit
                    </button>
                )}
                {this.state.toastMessage && (
                    <div className="toast" role="alert">
                        {this.state.toastMessage}
                    </div>
                )}
                {this.state.connectionStatus !== ConnectionStatus.Connected && (
                    <div className="connectionBanner" role="status">
                        {this.state.connectionStatus === ConnectionStatus.Reconnecting
                            ? "Reconnecting..."
                            : "Disconnected. Check your network."}
                        {this.state.connectionStatus === ConnectionStatus.Disconnected && (
                            <button
                                type="button"
                                onClick={() => {
                                    this.setState({ connectionStatus: ConnectionStatus.Reconnecting });
                                    this.buildAndStartConnection(this.reregisterWithGame);
                                }}
                            >
                                Retry connection
                            </button>
                        )}
                    </div>
                )}
                <img src="/images/JeffpardyTitle.png" className="title" alt="Jeffpardy" />
                <div className="gameCode jeffpardy-label">{this.state.gameCode}</div>

                {this.state.playerPageState == PlayerPageState.FrontPage && (
                    <div className="gameCodeEntry jpCard">
                        <h1>Enter Game Code</h1>
                        <p>Use the six characters on the host’s lobby screen.</p>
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
                                ref={this.codeInput}
                                value={this.gameCodeTemp}
                                aria-describedby={this.state.joinError ? "codeError" : undefined}
                                autoComplete="off"
                                autoCapitalize="characters"
                                spellCheck={false}
                                readOnly={this.state.joiningLobby}
                                onChange={(e) => {
                                    this.gameCodeTemp = e.target.value;
                                    this.setState({ gameCodeInputLength: e.target.value.length, joinError: undefined });
                                }}
                            />
                            <button
                                className="jpAction"
                                type="submit"
                                disabled={
                                    this.state.gameCodeInputLength !== 6 ||
                                    this.state.joiningLobby ||
                                    this.state.connectionStatus !== ConnectionStatus.Connected
                                }
                            >
                                {this.state.joiningLobby ? "Joining…" : "Continue"}
                            </button>
                        </form>
                        {this.state.joinError && (
                            <p id="codeError" role="alert">
                                {this.state.joinError}
                            </p>
                        )}
                        <div className="flexGrowSpacer" />
                    </div>
                )}
                {this.state.playerPageState != PlayerPageState.FrontPage && (
                    <div id="playerPageMain">
                        <div className="buzzerCurrentUserView" hidden={this.state.gameOver}>
                            {this.state.playerPageState == PlayerPageState.Lobby && (
                                <div>
                                    <h1>Register</h1>
                                    {!this.state.gameCode ? (
                                        <p role="status">Joining the lobby…</p>
                                    ) : (
                                        <PlayerRegistration
                                            pending={
                                                this.state.registering ||
                                                this.state.connectionStatus !== ConnectionStatus.Connected
                                            }
                                            error={this.state.registrationError}
                                            loadingRoster={this.state.loadingRoster}
                                            teams={Object.keys(this.state.teams).sort()}
                                            roster={this.roomRoster}
                                            selectedId={this.selectedRosterId}
                                            team={this.teamTemp}
                                            name={this.nameTemp}
                                            onTeam={(team) => (this.teamTemp = team)}
                                            onName={(name) => (this.nameTemp = name)}
                                            onSelect={(id) => {
                                                this.selectedRosterId = id;
                                                this.forceUpdate();
                                            }}
                                            onSubmit={this.registerPlayer}
                                        />
                                    )}
                                </div>
                            )}
                            {this.state.playerPageState == PlayerPageState.Buzzer && (
                                <div>
                                    <h1>{displayName}</h1>
                                    <h2>{this.state.team}</h2>

                                    <PlayerCategoryVoting
                                        connection={this.state.registeredConnection}
                                        gameCode={this.state.gameCode}
                                    >
                                        {this.state.dailyDouble ? (
                                            <div role="status" className="dailyDoubleStatus">
                                                <strong>Daily Double</strong>
                                                {this.state.dailyDouble.team === this.state.team
                                                    ? this.state.dailyDouble.answering
                                                        ? "Your team answers aloud. No buzzing."
                                                        : "Tell the host your team’s wager, then wait for the clue."
                                                    : this.state.dailyDouble.team
                                                    ? this.state.dailyDouble.answering
                                                        ? this.state.dailyDouble.team +
                                                          " is answering. Wait for the next clue."
                                                        : "Wait for " + this.state.dailyDouble.team + " to wager."
                                                    : "Wait for the host to choose a team."}
                                            </div>
                                        ) : (
                                            <>
                                                {" "}
                                                <div className="buzzerHint">
                                                    {!this.state.buzzedInUser &&
                                                        !this.state.buzzed &&
                                                        !this.state.buzzerLocked &&
                                                        !this.state.buzzerEarlyClickLock &&
                                                        (this.state.buzzerActive
                                                            ? "Tap Buzz or press Space."
                                                            : "Wait for the host to enable buzzing.")}
                                                </div>
                                                <button
                                                    id="buzzer"
                                                    className={buzzerClassName}
                                                    onPointerDown={this.buzzIn}
                                                >
                                                    <div role="status">{buzzerButtonText}</div>
                                                    {showBuzzerReactionTime && (
                                                        <div className="reactionTime">{this.state.reactionTime} ms</div>
                                                    )}
                                                </button>
                                                <div className="handicapSection">
                                                    Handicap:
                                                    <select
                                                        id="handicap"
                                                        aria-label="Buzzer handicap"
                                                        aria-describedby="handicapHelp"
                                                        onKeyDown={(event) => event.stopPropagation()}
                                                        defaultValue={this.handicap}
                                                        onChange={(e) =>
                                                            (this.handicap = Number.parseInt(e.target.value, 10))
                                                        }
                                                    >
                                                        <option value="0">0 ms</option>
                                                        <option value="50">50 ms</option>
                                                        <option value="100">100 ms</option>
                                                        <option value="150">150 ms</option>
                                                        <option value="200">200 ms</option>
                                                        <option value="250">250 ms</option>
                                                        <option value="300">300 ms</option>
                                                    </select>
                                                    <small id="handicapHelp">
                                                        Adds this many milliseconds to your buzz time. Choose 0 ms for
                                                        no delay.
                                                    </small>
                                                </div>
                                                {winner && !this.state.isWinner && (
                                                    <div className="buzzWinner" role="status">
                                                        {this.state.isTeamWinner ? "Teammate" : winner.team} ·{" "}
                                                        {winner.name} buzzed in
                                                        <div>{this.state.buzzedInUserReactionTime} ms</div>
                                                    </div>
                                                )}
                                            </>
                                        )}
                                    </PlayerCategoryVoting>
                                </div>
                            )}
                            {this.state.playerPageState == PlayerPageState.FinalJeffpardy && (
                                <div className="finalJeffpardy">
                                    <h1>{displayName}</h1>
                                    <h2>Team: {this.state.team}</h2>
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
                                                this.finalJeffpardyWagerTemp = Number.parseInt(e.target.value, 10);
                                            }}
                                            disabled={!this.state.finalJeffpardyWagerEnabled}
                                            defaultValue={this.state.finalJeffpardyMaxWager == 0 ? "0" : ""}
                                        />
                                        {this.state.finalJeffpardyMaxWager > 0 && (
                                            <div>
                                                <i>Enter a value up to {this.state.finalJeffpardyMaxWager}.</i>
                                            </div>
                                        )}
                                        {this.state.finalJeffpardyWagerEnabled && (
                                            <button type="submit">Submit Wager</button>
                                        )}
                                        {!this.state.finalJeffpardyWagerEnabled && (
                                            <div>Wager Locked {gameOver ? <UiIcon name="lock" /> : "🔒"}</div>
                                        )}
                                    </form>
                                    {this.state.finalJeffpardyWager >= 0 && <div className="finalTallyDivider"></div>}
                                    {this.state.finalJeffpardyWager >= 0 && (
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
                                                {!this.finalJeffpardyClueShownTime && (
                                                    <p role="status">Wait for the host to show the Final clue.</p>
                                                )}
                                                {(!this.finalJeffpardyClueShownTime ||
                                                    this.state.finalJeffpardyAnswerEnabled) && (
                                                    <button
                                                        disabled={!this.state.finalJeffpardyAnswerEnabled}
                                                        type="submit"
                                                    >
                                                        Submit Response
                                                    </button>
                                                )}
                                                {!this.state.finalJeffpardyAnswerEnabled &&
                                                    this.state.finalJeffpardyAnswer != null && (
                                                        <div>Response Submitted</div>
                                                    )}
                                                {!this.state.finalJeffpardyAnswerEnabled &&
                                                    this.finalJeffpardyClueShownTime &&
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
                                {playerPageState === PlayerPageState.Lobby && !Object.keys(this.state.teams).length && (
                                    <p>Players will appear here as they join.</p>
                                )}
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
            </div>
        );
    }
}

// Start the application
const root = document.createElement("div");
root.id = "main";
document.body.appendChild(root);
const reactRoot = createRoot(root);
const invitation = iosInvitation(new URL(window.location.href), navigator);
reactRoot.render(invitation ? <JoinChoice {...invitation} /> : <PlayerPage />);
