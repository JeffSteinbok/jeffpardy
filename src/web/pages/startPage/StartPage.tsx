// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import * as React from "react";
import { createRoot } from "react-dom/client";
import "../../Jeffpardy.css";
import "../../NonGame.css";
import { Attribution } from "../../components/attribution/Attribution";
import { IosDownload } from "../../components/IosDownload";
import { UiIcon } from "../../components/UiIcon";

/**
 * Root page for the application, begins the rendering.
 */
export class StartPage extends React.Component {
    private root = React.createRef<HTMLDivElement>();

    private fallback: number;
    componentDidMount() {
        // Never delay navigation for a stalled logo download.
        this.fallback = window.setTimeout(this.finishIntro, 800);
    }

    componentWillUnmount() {
        window.clearTimeout(this.fallback);
    }

    private finishIntro = () => this.root.current?.classList.remove("homeIntro", "logoReady");

    private startIntro = (event: React.SyntheticEvent<HTMLImageElement>) => {
        const root = this.root.current;
        if (!root?.classList.contains("homeIntro")) return;
        window.clearTimeout(this.fallback);
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return this.finishIntro();
        const logo = event.currentTarget.getBoundingClientRect();
        root.style.setProperty("--intro-y", (root.clientHeight - logo.height) / 2 - logo.top + "px");
        root.style.setProperty("--intro-scale", String(Math.min(2, (root.clientWidth * 0.88) / logo.width)));
        root.classList.add("logoReady");
    };

    public render() {
        return (
            <div
                className="withAttribution homeIntro"
                ref={this.root}
                onFocus={this.finishIntro}
                onWheel={this.finishIntro}
                onPointerDown={this.finishIntro}
                onKeyDown={this.finishIntro}
            >
                {this.renderPage()}
                <Attribution />
            </div>
        );
    }

    private renderPage() {
        return (
            <div id="startPage" className="jpPage">
                <main className="startPageContent">
                    <h1>
                        <span className="introCaption" aria-hidden="true">
                            This is
                        </span>
                        <img
                            onLoad={this.startIntro}
                            onError={this.finishIntro}
                            onAnimationEnd={this.finishIntro}
                            width={1216}
                            height={323}
                            fetchPriority="high"
                            src="/images/JeffpardyTitle.png"
                            className="startPageLogo"
                            alt="Jeffpardy"
                        />
                    </h1>
                    <div className="startPageButtons">
                        <a href="/host" className="jpCard startPageButton" aria-label="Host a Game">
                            <UiIcon name="host" />
                            <span>
                                <strong>Host a Game</strong>
                                <small>Set up the board and run the game.</small>
                            </span>
                            <UiIcon name="next" />
                        </a>
                        <a href="/player" className="jpCard startPageButton" aria-label="Join a Game">
                            <UiIcon name="players" />
                            <span>
                                <strong>Join a Game</strong>
                                <small>Enter your code and get a buzzer.</small>
                            </span>
                            <UiIcon name="next" />
                        </a>
                    </div>
                    <a href="/HowToPlay" className="howToPlayLink">
                        How to Play <UiIcon name="next" />
                    </a>
                    <IosDownload />
                </main>
            </div>
        );
    }
}

// Start the application
const root = document.createElement("div");
root.id = "main";
document.body.appendChild(root);
createRoot(document.getElementById("main")!).render(<StartPage />);
