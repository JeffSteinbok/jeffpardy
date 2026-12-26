// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { UiIcon } from "../../components/UiIcon";
import { TestFlightUrl } from "../../utilities/IosApp";

export function JoinChoice({ gameCode, appUrl }: { gameCode: string; appUrl: string }) {
    return (
        <div id="playerPage" className="jpPage">
            <img src="/images/JeffpardyTitle.png" className="title" alt="Jeffpardy" />
            <main className="joinChoice jpCard">
                <h1>Join game {gameCode}</h1>
                <a className="jpAction" href={"/player#" + gameCode}>
                    Play in browser
                </a>
                <a className="jpAction jpSecondary" href={appUrl}>
                    Open in app
                </a>
                <p>If the app doesn’t open, you can keep playing in your browser.</p>
                <a href={TestFlightUrl} target="_blank" rel="noreferrer">
                    Download the iOS beta on TestFlight <UiIcon name="external" />
                </a>
            </main>
        </div>
    );
}
