// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { parseGameDataFromTsv } from "./TsvCategoryParser";
import { IGameData } from "../Types";
import { UiDialog } from "../../../components/UiDialog";
import * as React from "react";
import { DialogContent, DialogActions, Button, TextField, Link } from "@mui/material";

export interface IExcelTemplateDialogProps {
    onLoad: (data: IGameData) => void;
    onClose: () => void;
}

interface IExcelTemplateDialogState {
    tsv: string;
    error?: string;
}

/** Dialog for loading custom game data by pasting tab-separated content copied from the Excel template. */
export class ExcelTemplateDialog extends React.Component<IExcelTemplateDialogProps, IExcelTemplateDialogState> {
    constructor(props: IExcelTemplateDialogProps) {
        super(props);
        this.state = { tsv: "" };
    }

    private load = () => {
        let data: IGameData;
        try {
            data = parseGameDataFromTsv(this.state.tsv);
        } catch (error) {
            this.setState({ error: error instanceof Error ? error.message : "Check the template and try again." });
            return;
        }
        this.props.onLoad(data);
    };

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
                    <Link href="/JeffpardyGameDataTemplate.xlsx" target="_blank" rel="noreferrer">
                        Download Excel Template
                    </Link>
                    <p>
                        Copy cells A1–F30 from Excel and paste below. Excel separates columns with tabs. Keep the round
                        headings and blank rows 13 and 26.
                    </p>
                    <p>
                        Use six categories per round, one per column. Under each title, alternate five clues and
                        responses. For example, enter Planets in A2, The red planet in A3 and What is Mars? in A4. Put
                        the Final title, clue and response in A28–A30.
                    </p>
                    {this.state.error && (
                        <div id="excelError" role="alert">
                            {this.state.error}
                        </div>
                    )}
                    <TextField
                        error={Boolean(this.state.error)}
                        inputProps={{ "aria-describedby": this.state.error ? "excelError" : undefined }}
                        label="Paste Excel content here."
                        fullWidth
                        multiline
                        minRows={5}
                        sx={{ flex: 1, mt: 1, "& .MuiInputBase-root": { flex: 1, alignItems: "flex-start" } }}
                        onChange={(event) => this.setState({ tsv: event.target.value, error: undefined })}
                    />
                </DialogContent>
                <DialogActions>
                    <Button onClick={this.props.onClose} className="jpCancel">
                        Cancel
                    </Button>
                    <Button onClick={this.load} color="primary">
                        Load
                    </Button>
                </DialogActions>
            </UiDialog>
        );
    }
}
