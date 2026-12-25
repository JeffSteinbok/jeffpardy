// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { useState } from "react";
import { Button, Dialog, DialogActions, DialogContent, DialogTitle } from "@mui/material";
import { QRCodeCanvas } from "qrcode.react";
import { TestFlightUrl } from "../../../utilities/IosApp";
import { SetupIcon } from "./SetupIcon";

export function HostControls({ uri }: { uri: string }) {
    const [open, setOpen] = useState(false);
    const [showQr, setShowQr] = useState(false);
    const close = () => {
        setOpen(false);
        setShowQr(false);
    };
    return (
        <>
            <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
                <SetupIcon name="lock" /> Host controls
            </button>
            <Dialog open={open} onClose={close} aria-labelledby="privateHostTitle" maxWidth="xs">
                <DialogTitle id="privateHostTitle">Private host controls</DialogTitle>
                <DialogContent>
                    <div className="privateHost">
                        <strong>
                            Stop screen sharing before opening the host window or showing the QR code. Both give access
                            to answers.
                        </strong>
                        <Button
                            variant="contained"
                            onClick={() => {
                                window.open(uri, "Jeffpardy Host Secondary Window", "width=600,height=600");
                                close();
                            }}
                        >
                            Launch Host Window
                        </Button>
                        <Button variant="outlined" aria-expanded={showQr} onClick={() => setShowQr(!showQr)}>
                            {showQr ? "Hide" : "Show"} private iOS QR code
                        </Button>
                        {showQr && (
                            <>
                                <strong>Do not share this QR code with players.</strong>
                                <QRCodeCanvas
                                    value={uri}
                                    size={216}
                                    marginSize={4}
                                    aria-label="Private host QR code"
                                    role="img"
                                />
                                <span>Scan in the iOS app to see answers.</span>
                            </>
                        )}
                        <a href={TestFlightUrl} target="_blank" rel="noreferrer">
                            Download Jeffpardy for iOS
                        </a>
                    </div>
                </DialogContent>
                <DialogActions>
                    <Button onClick={close}>Close</Button>
                </DialogActions>
            </Dialog>
        </>
    );
}
