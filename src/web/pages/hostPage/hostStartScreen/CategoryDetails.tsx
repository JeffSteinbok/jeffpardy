// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import * as React from "react";
import { ICategory, ICategoryMetadata } from "../../../Types";
import { RoundDescriptor } from "../Types";
import { Logger } from "../../../utilities/Logger";
import CircularProgress from "@mui/material/CircularProgress";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import Snackbar from "@mui/material/Snackbar";
import Alert from "@mui/material/Alert";
import Stack from "@mui/material/Stack";
import List from "@mui/material/List";

import ListItem from "@mui/material/ListItem";
import ListItemText from "@mui/material/ListItemText";
import ListItemButton from "@mui/material/ListItemButton";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import { TextField } from "@mui/material";
import { Debug, DebugFlags } from "../../../utilities/Debug";
import { WebServerApiManager, IApiExecutionContext } from "../../../utilities/WebServerApiManager";

export interface ICategoryDetailsProps {
    roundDescriptor: RoundDescriptor;
    category: ICategory;
    randomExclusions?: string;
    accessCode: string;
    onSave: (category: ICategory) => void;
    onCancel: () => void;
}

export interface ICategoryDetailsState {
    category: ICategory;
    categorySearchResults: ICategoryMetadata[];
    searchInProgress: boolean;
    snackbarOpen: boolean;
}

/** Dialog for viewing and replacing a single game category, with random selection and archive search capabilities. */
export class CategoryDetails extends React.Component<ICategoryDetailsProps, ICategoryDetailsState> {
    categorySearchTerm: string;

    constructor(props: ICategoryDetailsProps) {
        super(props);

        this.state = {
            category: this.props.category,
            categorySearchResults: null,
            searchInProgress: false,
            snackbarOpen: false,
        };
    }

    public render() {
        Logger.debug("CategoryDetails:render", this.state.category);

        return (
            <Dialog
                open={true}
                keepMounted
                fullWidth
                maxWidth="lg"
                onClose={() => this.props.onCancel()}
                PaperProps={{ className: "gameDialog", style: { height: "90vh" } }}
            >
                <DialogTitle>
                    Category Details
                    {this.state.searchInProgress && (
                        <span className="categorySpinner">
                            <CircularProgress size={20} aria-label="Loading category results" />
                        </span>
                    )}
                </DialogTitle>
                <DialogContent>
                    <div id="categoryDetails">
                        <div id="viewCategory">
                            <h2 style={{ marginBottom: 0 }}>{this.state.category.title}</h2>
                            {this.state.category.lastPlayed && (
                                <p>
                                    Last played{" "}
                                    {this.state.category.lastPlayedDate ??
                                        new Date(this.state.category.lastPlayed).toLocaleDateString()}
                                </p>
                            )}
                            {this.state.category.airDate && (
                                <div className="airDate" style={{ marginTop: "0.2em", marginBottom: "1em" }}>
                                    {new Date(this.state.category.airDate).toLocaleDateString()}
                                </div>
                            )}

                            <ul className="clueList">
                                {this.state.category.clues.map((clue, index) => {
                                    return (
                                        <li key={index}>
                                            <div className="value">{clue.value}</div>
                                            <div className="clue" dangerouslySetInnerHTML={{ __html: clue.clue }} />
                                            <div
                                                className="question"
                                                dangerouslySetInnerHTML={{ __html: clue.question }}
                                            />
                                        </li>
                                    );
                                })}
                            </ul>
                        </div>
                        <div id="changeCategory">
                            <h2>Category Picker</h2>

                            <Stack direction="column" spacing={2}>
                                <Stack direction="row" spacing={2}>
                                    <Button
                                        variant="contained"
                                        disabled={this.state.searchInProgress}
                                        onClick={this.loadRandomCategory}
                                    >
                                        Get Random Category
                                    </Button>
                                </Stack>
                                <h3 style={{ marginTop: "1.5em" }}>Get Category by Topic</h3>

                                <Stack direction="row" spacing={2} alignItems="center">
                                    <TextField
                                        label="Search Term"
                                        size="small"
                                        sx={{ flex: 1 }}
                                        onChange={(event) => (this.categorySearchTerm = event.target.value)}
                                        onKeyDown={(event) => {
                                            if (event.key === "Enter") {
                                                this.searchForCategory();
                                            }
                                        }}
                                    />
                                    <Button
                                        variant="contained"
                                        disabled={this.state.searchInProgress}
                                        onClick={this.searchForCategory}
                                        sx={{ whiteSpace: "nowrap" }}
                                    >
                                        Search Jeopardy Archive
                                    </Button>
                                </Stack>
                            </Stack>

                            {this.state.categorySearchResults && (
                                <List className="categorySearchResults" dense={true}>
                                    {this.state.categorySearchResults.map((categoryMetaData, index) => {
                                        const airDate: Date = new Date(categoryMetaData.airDate);
                                        return (
                                            <ListItem key={index} disablePadding={true}>
                                                <ListItemButton
                                                    disabled={this.state.searchInProgress}
                                                    onClick={(_e) => {
                                                        this.loadCategory(categoryMetaData);
                                                    }}
                                                >
                                                    <ListItemText>
                                                        {categoryMetaData.title} -{" "}
                                                        {airDate.getMonth() +
                                                            1 +
                                                            "/" +
                                                            airDate.getDate() +
                                                            "/" +
                                                            airDate.getFullYear()}
                                                        {categoryMetaData.lastPlayed && (
                                                            <>
                                                                {" "}
                                                                · Last played{" "}
                                                                {categoryMetaData.lastPlayedDate ??
                                                                    new Date(
                                                                        categoryMetaData.lastPlayed
                                                                    ).toLocaleDateString()}
                                                            </>
                                                        )}
                                                    </ListItemText>
                                                </ListItemButton>
                                            </ListItem>
                                        );
                                    })}
                                </List>
                            )}
                        </div>
                    </div>
                </DialogContent>
                <DialogActions>
                    <Button
                        onClick={() => {
                            this.props.onCancel();
                        }}
                        style={{ backgroundColor: "#555", color: "white" }}
                    >
                        Cancel
                    </Button>
                    <Button
                        onClick={() => {
                            this.props.onSave(this.state.category);
                        }}
                        disabled={this.state.searchInProgress}
                        color="primary"
                    >
                        Save
                    </Button>
                </DialogActions>
                <Snackbar
                    open={this.state.snackbarOpen}
                    autoHideDuration={4000}
                    onClose={() => this.setState({ snackbarOpen: false })}
                    anchorOrigin={{ vertical: "top", horizontal: "center" }}
                    sx={{ zIndex: 9999 }}
                >
                    <Alert onClose={() => this.setState({ snackbarOpen: false })} severity="warning" variant="filled">
                        Could not load category results. Please try again.
                    </Alert>
                </Snackbar>
            </Dialog>
        );
    }

    private getAccessCodeHeaders(): Record<string, string> {
        return { "X-Access-Code": this.props.accessCode ?? "" };
    }

    public loadRandomCategory = () => {
        if (this.state.searchInProgress) return;

        if (!Debug.IsFlagSet(DebugFlags.LocalCategories)) {
            this.setState({ searchInProgress: true });

            const context: IApiExecutionContext = {
                apiName:
                    "/api/Categories/RandomCategory/" +
                    this.props.roundDescriptor +
                    (this.props.randomExclusions ?? ""),
                json: true,
                headers: this.getAccessCodeHeaders(),
                success: (results: ICategory) => {
                    this.setCategory(results);
                    this.setState({ searchInProgress: false });
                },
                error: () => {
                    this.setState({ searchInProgress: false, snackbarOpen: true });
                },
            };

            const wsam: WebServerApiManager = new WebServerApiManager();
            wsam.executeApi(context);
        } else {
            let category: ICategory;
            if (this.props.roundDescriptor != RoundDescriptor.FinalJeffpardy) {
                category = Debug.generateCategory();
            } else {
                category = Debug.generateFinalCategory();
            }
            this.setState({ category: category });
        }
    };

    public loadCategory = (categoryMetadata: ICategoryMetadata) => {
        if (this.state.searchInProgress) return;

        if (!Debug.IsFlagSet(DebugFlags.LocalCategories)) {
            this.setState({ searchInProgress: true });

            const context: IApiExecutionContext = {
                apiName:
                    "/api/Categories/" +
                    categoryMetadata.season +
                    "/" +
                    categoryMetadata.fileName +
                    "?index=" +
                    categoryMetadata.index,
                json: true,
                headers: this.getAccessCodeHeaders(),
                success: (results: ICategory) => {
                    this.setCategory(results);
                    this.setState({ searchInProgress: false });
                },
                error: () => {
                    this.setState({ searchInProgress: false, snackbarOpen: true });
                },
            };

            const wsam: WebServerApiManager = new WebServerApiManager();
            wsam.executeApi(context);
        } else {
            // TODO
            this.setState({ snackbarOpen: true });
        }
    };

    public searchForCategory = () => {
        if (this.state.searchInProgress || !this.categorySearchTerm?.trim()) return;

        if (!Debug.IsFlagSet(DebugFlags.LocalCategories)) {
            this.setState({ searchInProgress: true });

            const context: IApiExecutionContext = {
                apiName:
                    "/api/CategoryMetadata/Search/" +
                    this.props.roundDescriptor +
                    "/" +
                    encodeURIComponent(this.categorySearchTerm),
                json: true,
                headers: this.getAccessCodeHeaders(),
                success: (results: ICategoryMetadata[]) => {
                    this.setState({ categorySearchResults: results });
                    this.setState({ searchInProgress: false });
                },
                error: () => {
                    this.setState({ searchInProgress: false, snackbarOpen: true });
                },
            };

            const wsam: WebServerApiManager = new WebServerApiManager();
            wsam.executeApi(context);
        } else {
            // TODO
            this.setState({ snackbarOpen: true });
        }
    };

    public setCategory = (category: ICategory) => {
        // This sucks that I have to do this here too and in the controller

        if (this.props.roundDescriptor != RoundDescriptor.FinalJeffpardy) {
            let roundMultiplier: number = 1;
            if (this.props.roundDescriptor == RoundDescriptor.SuperJeffpardy) {
                roundMultiplier = 2;
            }
            // Assign the scores
            for (let i: number = 0; i < category.clues.length; i++) {
                category.clues[i].value = (i + 1) * 100 * roundMultiplier;
            }
        }
        this.setState({ category: category });
    };
}
