// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import * as React from "react";
import { Button, Dialog, DialogActions, DialogContent, DialogTitle } from "@mui/material";
import * as QRCode from "qrcode.react";

export interface IHostWindowQrDialogProps {
    hostSecondaryWindowUri: string;
    onClose: () => void;
}

/** Displays the private secondary host-window link as a QR code during gameplay. */
export class HostWindowQrDialog extends React.Component<IHostWindowQrDialogProps> {
    state = { revealed: false };
    public render() {
        return (
            <Dialog
                onKeyDown={(event) => event.stopPropagation()}
                open={true}
                maxWidth="xs"
                onClose={this.props.onClose}
                PaperProps={{ className: "gameDialog" }}
            >
                <DialogTitle>Private Host Window</DialogTitle>
                <DialogContent>
                    <div className="hostWindowQr">
                        <strong>Stop sharing your screen before revealing this code.</strong>
                        <span>Anyone who scans it can see the answers. Keep this window private.</span>
                        {this.state.revealed && (
                            <QRCode.QRCodeCanvas value={this.props.hostSecondaryWindowUri} size={240} marginSize={4} />
                        )}
                        <Button
                            aria-expanded={this.state.revealed}
                            onClick={() => this.setState({ revealed: !this.state.revealed })}
                        >
                            {this.state.revealed ? "Hide private QR" : "Reveal private QR"}
                        </Button>
                    </div>
                </DialogContent>
                <DialogActions>
                    <Button onClick={this.props.onClose} color="primary" autoFocus>
                        Close
                    </Button>
                </DialogActions>
            </Dialog>
        );
    }
}
