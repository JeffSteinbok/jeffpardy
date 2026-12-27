// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { hostQrUrl } from "../../../utilities/HostInvitation";
import { QRCodeCanvas } from "qrcode.react";
import { TestFlightUrl } from "../../../utilities/IosApp";
import { UiIcon } from "../../../components/UiIcon";

export function HostControls({ uri }: { uri: string }) {
    return (
        <aside className="privateHost" aria-label="Private host controls">
            <QRCodeCanvas
                value={hostQrUrl(uri)}
                size={111}
                marginSize={4}
                aria-label="Private host QR code"
                role="img"
            />
            <div>
                <strong>
                    <UiIcon name="lock" /> Host only · Do not share
                </strong>
                <span>
                    Scan with Camera to choose app or browser. Or scan in{" "}
                    <a href={TestFlightUrl} target="_blank" rel="noreferrer">
                        Jeffpardy for iOS
                    </a>{" "}
                    to pair directly.
                </span>
                <span id="hostPlacement">Use a private screen beside the game.</span>
                <button
                    aria-describedby="hostPlacement"
                    type="button"
                    onClick={() => window.open(uri, "Jeffpardy Host Secondary Window", "width=600,height=600")}
                >
                    Launch Host Window <UiIcon name="external" />
                </button>
            </div>
        </aside>
    );
}
