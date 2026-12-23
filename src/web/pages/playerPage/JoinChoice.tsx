// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { TestFlightUrl } from "../../utilities/IosApp";

export function JoinChoice({ gameCode, appUrl }: { gameCode: string; appUrl: string }) {
    return (
        <div id="playerPage">
            <img src="/images/JeffpardyTitle.png" className="title" alt="Jeffpardy" />
            <main className="joinChoice">
                <h1>Join game {gameCode}</h1>
                <a className="joinAction" href={"/player#" + gameCode}>
                    Play in browser
                </a>
                <a className="joinAction openApp" href={appUrl}>
                    Open in app
                </a>
                <p>If the app doesn’t open, you can keep playing in your browser.</p>
                <a href={TestFlightUrl} target="_blank" rel="noreferrer">
                    Download the iOS beta on TestFlight ↗
                </a>
            </main>
        </div>
    );
}
