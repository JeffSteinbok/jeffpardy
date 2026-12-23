// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { QRCodeCanvas } from "qrcode.react";
import { IosAppPath, TestFlightUrl } from "../utilities/IosApp";

export function IosDownload() {
    return (
        <section className="iosDownload" aria-label="iOS app download">
            <a href={TestFlightUrl} target="_blank" rel="noreferrer">
                <QRCodeCanvas value={TestFlightUrl} size={164} marginSize={4} aria-hidden="true" />
                <strong>Download Jeffpardy for iOS</strong>
            </a>
            <span>Scan with your iPhone camera to open TestFlight.</span>
            <a href={IosAppPath}>How to install the beta &rarr;</a>
        </section>
    );
}
