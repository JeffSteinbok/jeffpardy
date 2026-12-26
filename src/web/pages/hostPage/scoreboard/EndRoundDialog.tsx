// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { UiDialog } from "../../../components/UiDialog";
import * as React from "react";
import { DialogContent, DialogActions, Button } from "@mui/material";

export interface IEndRoundDialogProps {
    onConfirm: () => void;
    onClose: () => void;
}

/** Confirmation dialog that prompts the host before forcibly ending the current round. */
export class EndRoundDialog extends React.Component<IEndRoundDialogProps> {
    public render() {
        return (
            <UiDialog
                title="End Round"
                focusClose={false}
                open={true}
                onClose={this.props.onClose}
                onKeyDown={(e) => {
                    if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) {
                        e.preventDefault();
                        this.props.onConfirm();
                    }
                }}
                PaperProps={{ className: "gameDialog" }}
            >
                <DialogContent>Are you sure you want to end the current round?</DialogContent>
                <DialogActions>
                    <Button onClick={this.props.onClose} className="jpCancel">
                        Cancel
                    </Button>
                    <Button onClick={this.props.onConfirm} color="primary" autoFocus>
                        End Round
                    </Button>
                </DialogActions>
            </UiDialog>
        );
    }
}
