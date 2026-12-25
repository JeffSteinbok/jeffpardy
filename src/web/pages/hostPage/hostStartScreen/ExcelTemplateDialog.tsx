// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { UiDialog } from "../../../components/UiDialog";
import * as React from "react";
import { DialogContent, DialogActions, Button, TextField, Link } from "@mui/material";

export interface IExcelTemplateDialogProps {
    onLoad: (tsv: string) => void;
    onClose: () => void;
}

interface IExcelTemplateDialogState {
    tsv: string;
}

/** Dialog for loading custom game data by pasting tab-separated content copied from the Excel template. */
export class ExcelTemplateDialog extends React.Component<IExcelTemplateDialogProps, IExcelTemplateDialogState> {
    constructor(props: IExcelTemplateDialogProps) {
        super(props);
        this.state = { tsv: "" };
    }

    public render() {
        return (
            <UiDialog title="Use Excel Template" fullScreen open={true} keepMounted onClose={this.props.onClose}>
                <DialogContent
                    style={{
                        display: "flex",
                        flexDirection: "column",
                        overflow: "auto",
                        flex: 1,
                    }}
                >
                    <Link href="/JeffpardyGameDataTemplate.xlsx" target="#">
                        Download Excel Template
                    </Link>
                    <TextField
                        label="Paste Excel content here."
                        fullWidth
                        multiline
                        minRows={12}
                        sx={{ flex: 1, mt: 1, "& .MuiInputBase-root": { flex: 1, alignItems: "flex-start" } }}
                        onChange={(event) => this.setState({ tsv: event.target.value })}
                    />
                </DialogContent>
                <DialogActions>
                    <Button onClick={this.props.onClose} className="jpCancel">
                        Cancel
                    </Button>
                    <Button onClick={() => this.props.onLoad(this.state.tsv)} color="primary">
                        Load
                    </Button>
                </DialogActions>
            </UiDialog>
        );
    }
}
