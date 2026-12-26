// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { sanitizeHtml } from "../../../utilities/sanitize";
import { formatAirDate } from "./airDate";
import * as React from "react";
import { ICategory, ICategoryMetadata } from "../../../Types";
import { RoundDescriptor } from "../Types";
import { Logger } from "../../../utilities/Logger";
import CircularProgress from "@mui/material/CircularProgress";
import Button from "@mui/material/Button";
import { UiDialog } from "../../../components/UiDialog";
import { UiIcon } from "../../../components/UiIcon";
import Alert from "@mui/material/Alert";

import List from "@mui/material/List";

import ListItem from "@mui/material/ListItem";
import ListItemText from "@mui/material/ListItemText";
import ListItemButton from "@mui/material/ListItemButton";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";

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
    selectedResult?: ICategoryMetadata;
    searchInProgress: boolean;
    loadFailed: boolean;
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
            loadFailed: false,
        };
    }

    public render() {
        Logger.debug("CategoryDetails:render", this.state.category);

        return (
            <UiDialog open fullScreen title="Category Details" onClose={this.props.onCancel}>
                <DialogContent dividers>
                    <div id="categoryDetails" aria-busy={this.state.searchInProgress}>
                        <div id="changeCategory">
                            <div className="categoryActions">
                                <Button
                                    startIcon={<UiIcon name="reroll" />}
                                    disabled={this.state.searchInProgress}
                                    onClick={this.loadRandomCategory}
                                >
                                    Reroll category
                                </Button>
                                <TextField
                                    label="Search Term"
                                    size="small"
                                    onChange={(event) => (this.categorySearchTerm = event.target.value)}
                                    onKeyDown={(event) => {
                                        if (event.key === "Enter") this.searchForCategory();
                                    }}
                                />
                                <Button disabled={this.state.searchInProgress} onClick={this.searchForCategory}>
                                    Search Jeopardy Archive
                                </Button>
                            </div>
                            <div className="categorySpinner">
                                {this.state.searchInProgress && (
                                    <CircularProgress color="inherit" size={18} aria-label="Loading category results" />
                                )}
                            </div>
                            {this.state.loadFailed && (
                                <Alert severity="warning" onClose={() => this.setState({ loadFailed: false })}>
                                    Archive unavailable. Your category is unchanged. Try again later.
                                </Alert>
                            )}
                            {this.state.categorySearchResults?.length === 0 && (
                                <p role="status">No matching categories in this round.</p>
                            )}
                            {this.state.categorySearchResults && (
                                <List className="categorySearchResults" dense={true}>
                                    {this.state.categorySearchResults.map((categoryMetaData, index) => {
                                        return (
                                            <ListItem key={index} disablePadding={true}>
                                                <ListItemButton
                                                    selected={this.state.selectedResult === categoryMetaData}
                                                    aria-pressed={this.state.selectedResult === categoryMetaData}
                                                    disabled={this.state.searchInProgress}
                                                    onClick={(_e) => {
                                                        this.loadCategory(categoryMetaData);
                                                    }}
                                                >
                                                    <ListItemText>
                                                        {categoryMetaData.title} -{" "}
                                                        {formatAirDate(categoryMetaData.airDate)}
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
                        <div id="viewCategory">
                            <header aria-live="polite">
                                <h2>{this.state.category.title}</h2>
                                {this.state.category.lastPlayed && (
                                    <p>
                                        Last played{" "}
                                        {this.state.category.lastPlayedDate ??
                                            new Date(this.state.category.lastPlayed).toLocaleDateString()}
                                    </p>
                                )}
                                {this.state.category.airDate && (
                                    <div className="airDate">{formatAirDate(this.state.category.airDate)}</div>
                                )}
                            </header>
                            <table className="clueList" aria-label="Category clues and responses">
                                <thead>
                                    <tr>
                                        <th scope="col">Value</th>
                                        <th scope="col">Clue</th>
                                        <th scope="col">Response</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {this.state.category.clues.map((clue, index) => {
                                        return (
                                            <tr key={index}>
                                                <th scope="row" className="value">
                                                    {this.props.roundDescriptor === RoundDescriptor.FinalJeffpardy
                                                        ? "Final"
                                                        : clue.value}
                                                </th>
                                                <td
                                                    className="clue"
                                                    dangerouslySetInnerHTML={{ __html: sanitizeHtml(clue.clue) }}
                                                />
                                                <td
                                                    className="question"
                                                    dangerouslySetInnerHTML={{ __html: sanitizeHtml(clue.question) }}
                                                />
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </DialogContent>
                <DialogActions>
                    <Button
                        onClick={() => {
                            this.props.onCancel();
                        }}
                        className="jpCancel"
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
            </UiDialog>
        );
    }

    private getAccessCodeHeaders(): Record<string, string> {
        return { "X-Access-Code": this.props.accessCode ?? "" };
    }

    public loadRandomCategory = () => {
        if (this.state.searchInProgress) return;

        if (!Debug.IsFlagSet(DebugFlags.LocalCategories)) {
            this.setState({ searchInProgress: true, loadFailed: false });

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
                    this.setState({ searchInProgress: false, loadFailed: true });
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
            this.setCategory(category);
        }
    };

    public loadCategory = (categoryMetadata: ICategoryMetadata) => {
        if (this.state.searchInProgress) return;

        if (!Debug.IsFlagSet(DebugFlags.LocalCategories)) {
            this.setState({ searchInProgress: true, loadFailed: false });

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
                    this.setCategory(results, categoryMetadata);
                    this.setState({ searchInProgress: false });
                },
                error: () => {
                    this.setState({ searchInProgress: false, loadFailed: true });
                },
            };

            const wsam: WebServerApiManager = new WebServerApiManager();
            wsam.executeApi(context);
        } else {
            this.setState({ loadFailed: true });
        }
    };

    public searchForCategory = () => {
        if (this.state.searchInProgress || !this.categorySearchTerm?.trim()) return;

        if (!Debug.IsFlagSet(DebugFlags.LocalCategories)) {
            this.setState({ searchInProgress: true, loadFailed: false });

            const context: IApiExecutionContext = {
                apiName:
                    "/api/CategoryMetadata/Search/" +
                    this.props.roundDescriptor +
                    "/" +
                    encodeURIComponent(this.categorySearchTerm.trim()),
                json: true,
                headers: this.getAccessCodeHeaders(),
                success: (results: ICategoryMetadata[]) => {
                    this.setState({ categorySearchResults: results, selectedResult: undefined });
                    this.setState({ searchInProgress: false });
                },
                error: () => {
                    this.setState({ searchInProgress: false, loadFailed: true });
                },
            };

            const wsam: WebServerApiManager = new WebServerApiManager();
            wsam.executeApi(context);
        } else {
            this.setState({ loadFailed: true });
        }
    };

    public setCategory = (category: ICategory, selectedResult?: ICategoryMetadata) => {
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
        this.setState({ category, loadFailed: false, selectedResult });
    };
}
