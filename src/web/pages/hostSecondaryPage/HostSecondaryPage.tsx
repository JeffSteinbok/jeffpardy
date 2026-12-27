// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import * as React from "react";
import { createRoot } from "react-dom/client";
import "../../Jeffpardy.css";
import "../../NonGame.css";
import * as signalR from "@microsoft/signalr";
import { hostInvitation } from "../../utilities/HostInvitation";
import { isIos } from "../../utilities/isIos";
import { Logger } from "../../utilities/Logger";
import { IClue, IPlayer, IBuzzerAttempt } from "../../Types";
import { sanitizeHtml } from "../../utilities/sanitize";
import { Debug } from "../../utilities/Debug";
import { WakeLock } from "../../utilities/WakeLock";

import { formatAirDate } from "../hostPage/hostStartScreen/airDate";
import { IGameRound } from "../hostPage/Types";

enum HostSecondardyPageState {
    None,
    StartRound,
    ShowClue,
}

export type IHostSecondaryPageProps = Record<string, never>;

export interface IHostSecondaryPageState {
    hostSecondardyPageState: HostSecondardyPageState;
    hubConnection: signalR.HubConnection;
    clue: IClue;
    round: IGameRound;
    topBuzzers: IBuzzerAttempt[];
}

/**
 * Secondary Host Page
 */
export class HostSecondaryPage extends React.Component<IHostSecondaryPageProps, IHostSecondaryPageState> {
    wakeLock: WakeLock = new WakeLock();
    constructor(props: IHostSecondaryPageProps) {
        super(props);

        const urlParams = new URLSearchParams(window.location.search);
        const debugParam: string = urlParams.get("debugMode");
        Debug.SetFlags(Number.parseInt(debugParam, 16));

        this.state = {
            hostSecondardyPageState: HostSecondardyPageState.None,
            clue: null,
            round: null,
            hubConnection: null,
            topBuzzers: [],
        };
    }

    componentDidMount = () => {
        // Keep the secondary/TV display awake for the duration of the game.
        void this.wakeLock.enable();

        const hubConnection: signalR.HubConnection = new signalR.HubConnectionBuilder()
            .withUrl("/hub/game")
            .withAutomaticReconnect()
            .build();

        this.setState({ hubConnection }, () => {
            const connectHost = () => {
                if (window.location.hash.length !== 13) return;
                const gameCode = window.location.hash.substring(1, 7);
                const hostCode = window.location.hash.substring(7);
                return hubConnection.invoke("connectHost", gameCode, hostCode).catch((err) => console.error(err));
            };
            const clearClue = () => {
                this.setState(({ round }) => ({
                    hostSecondardyPageState: round ? HostSecondardyPageState.StartRound : HostSecondardyPageState.None,
                    clue: null,
                    topBuzzers: [],
                }));
            };
            hubConnection.on("clearClue", clearClue);
            hubConnection.onreconnecting(clearClue);
            hubConnection.onreconnected(connectHost);
            hubConnection
                .start()
                .then(connectHost)
                .catch((err) => console.error(err));

            this.state.hubConnection.on("startRound", (round: IGameRound) => {
                Logger.debug("on startRound");

                // Rounds don't have names on the server for some reason.
                round.name = round.id == 0 ? "Jeffpardy" : round.id == 1 ? "Super Jeffpardy" : "Final Jeffpardy";

                this.setState({
                    hostSecondardyPageState: HostSecondardyPageState.StartRound,
                    round: round,
                    clue: null,
                    topBuzzers: [],
                });
            });

            this.state.hubConnection.on("showClue", (clue: IClue) => {
                Logger.debug("on showClue");

                this.setState({
                    hostSecondardyPageState: HostSecondardyPageState.ShowClue,
                    clue: clue,
                    topBuzzers: [],
                });
            });

            this.state.hubConnection.on(
                "assignWinner",
                (_user: IPlayer, _winningTime: number, topBuzzers: IBuzzerAttempt[]) => {
                    Logger.debug("on assignWinner", topBuzzers);
                    this.setState({ topBuzzers: topBuzzers || [] });
                }
            );

            this.state.hubConnection.on("resetBuzzer", () => {
                this.setState({ topBuzzers: [] });
            });
        });
    };

    componentWillUnmount() {
        void this.wakeLock.disable();
        this.state.hubConnection.stop();
    }

    public render() {
        return (
            <div id="hostSecondaryPage" className="jpPage">
                <header>
                    <img src="/images/JeffpardyTitle.png" className="title" alt="Jeffpardy" />
                    <strong>Host only · Do not share</strong>
                </header>
                <main>
                    {this.state.hostSecondardyPageState == HostSecondardyPageState.None && (
                        <section className="jpCard">
                            <h1>Private host window</h1>

                            <p>
                                Keep this window on a private screen beside the game. Clues and answers will appear here
                                when the round starts.
                            </p>
                        </section>
                    )}
                    {this.state.hostSecondardyPageState == HostSecondardyPageState.StartRound && (
                        <div>
                            <div className="roundName">{this.state.round.name} Round</div>
                            <ul className="categories">
                                {this.state.round.categories.map((category, index) => {
                                    return (
                                        <li key={index}>
                                            <div className="privateCategory">
                                                <span className="categoryTitle">{category.title}</span>
                                                <span>{formatAirDate(category.airDate)}</span>
                                            </div>
                                            <div>{category.comment}</div>
                                        </li>
                                    );
                                })}
                            </ul>
                        </div>
                    )}
                    {this.state.hostSecondardyPageState == HostSecondardyPageState.ShowClue && (
                        <div className="privateClue">
                            <h2>Clue</h2>
                            <div
                                className="clue"
                                dangerouslySetInnerHTML={{ __html: sanitizeHtml(this.state.clue.clue) }}
                            />
                            <h2>Correct response</h2>
                            <div
                                className="question"
                                dangerouslySetInnerHTML={{ __html: sanitizeHtml(this.state.clue.question) }}
                            />
                        </div>
                    )}
                    {this.state.topBuzzers.length > 0 && (
                        <div className="buzzerResults">
                            {this.state.topBuzzers.map((attempt, i) => (
                                <div key={i} className={"buzzerResult" + (i === 0 ? " buzzerWinner" : "")}>
                                    <span className="buzzerRank">{i + 1}</span>
                                    <span className="buzzerName">
                                        {attempt.player.name} ({attempt.player.team})
                                    </span>
                                    <span className="buzzerTime">{attempt.time}ms</span>
                                </div>
                            ))}
                        </div>
                    )}
                </main>
            </div>
        );
    }
}

export function PrivateHost({ url }: { url: URL }) {
    const invitation = hostInvitation(url);
    if (invitation?.mode === "direct") return <HostSecondaryPage />;

    return (
        <div className="jpPage">
            <main className="hostChoice">
                <img src="/images/JeffpardyTitle.png" alt="Jeffpardy" />
                <section className="jpCard">
                    <h1>Private host window</h1>
                    {invitation ? (
                        <>
                            <p>Host only · Keep answers off the shared screen.</p>
                            {invitation.mode === "choose" ? (
                                <a className="jpAction" href={invitation.appUrl} rel="noreferrer">
                                    Open in app
                                </a>
                            ) : isIos(navigator) ? (
                                <>
                                    <p>Open the scanner in Jeffpardy and scan the private host QR code again.</p>
                                    <a className="jpAction" href="jeffpardy://host" rel="noreferrer">
                                        Open host scanner
                                    </a>
                                </>
                            ) : (
                                <p>The app didn’t open. Continue here on your private screen.</p>
                            )}
                            <a className="jpAction jpSecondary" href={invitation.browserUrl} rel="noreferrer">
                                Open in browser
                            </a>
                        </>
                    ) : (
                        <p>Invalid host link. Scan the private host QR code again or use Launch Host Window.</p>
                    )}
                </section>
            </main>
        </div>
    );
}

// Start the application
const root = document.createElement("div");
root.id = "main";
document.body.appendChild(root);
createRoot(document.getElementById("main")!).render(<PrivateHost url={new URL(window.location.href)} />);
