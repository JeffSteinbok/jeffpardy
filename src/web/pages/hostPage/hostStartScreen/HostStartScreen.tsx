// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import * as React from "react";
import { ICategory } from "../../../Types";
import { IGameData, IGameRound, RoundDescriptor } from "../Types";
import { Logger } from "../../../utilities/Logger";
import { AnswerKey } from "./AnswerKey";
import { RoomHistory } from "../RoomHistory";
import { formatAirDate } from "./airDate";
import { UiDialog } from "../../../components/UiDialog";
import { CategoryGrid, RedrawTarget } from "./CategoryGrid";
import { CategoryDetails } from "./CategoryDetails";
import { Attribution } from "../../../components/attribution/Attribution";
import { TeamDictionary } from "../../../Types";
import { JeffpardyHostController } from "../JeffpardyHostController";
import { CustomCategoryDialog } from "./CustomCategoryDialog";
import { ExcelTemplateDialog } from "./ExcelTemplateDialog";
import { CreateWithAIDialog } from "./CreateWithAIDialog";

import { CircularProgress, Snackbar, Alert, DialogContent, DialogActions, Button, Menu, MenuItem } from "@mui/material";

import "./HostSetup.css";
import { UiIcon } from "../../../components/UiIcon";
import { HostControls } from "./HostControls";

export enum HostStartScreenViewMode {
    Normal,
    AnswerKey,
}

export interface IHostStartScreenProps {
    gameCode: string;
    hostCode: string;
    gameData: IGameData;
    teams: TeamDictionary;
    jeffpardyHostController: JeffpardyHostController;
    onModifyGameData: (gameData: IGameData) => void;
    onEnterLobby: () => Promise<void>;
}

export interface IHostStartScreenState {
    viewMode: HostStartScreenViewMode;
    selectedCategory: ICategory;
    selectedCategoryRoundDescriptor: RoundDescriptor;
    isCustomCategoryDialogOpen: boolean;
    isCustomCategoryPasteMode: boolean;
    isCustomCategoryTsvDialogOpen: boolean;
    isCreateWithAIDialogOpen: boolean;
    isCategoryDetailsDialogOpen: boolean;
    snackbarOpen: boolean;
    accessCodeInput: string;
    accessCodeError: boolean;
    isLoadingGameData: boolean;
    enteringLobby: boolean;
    statsEnabled: boolean;
    toolsAnchor: HTMLElement | null;
    redrawing: RedrawTarget;
    boardPrompt?: "confirm" | "failed" | null;
}

/**
 * Pre-game setup screen where the host can review and modify categories, load custom game data, and enter the lobby.
 */
export class HostStartScreen extends React.Component<IHostStartScreenProps, IHostStartScreenState> {
    constructor(props: IHostStartScreenProps) {
        super(props);

        this.state = {
            viewMode: HostStartScreenViewMode.Normal,
            selectedCategory: null,
            selectedCategoryRoundDescriptor: null,
            isCustomCategoryDialogOpen: false,
            isCustomCategoryPasteMode: false,
            isCustomCategoryTsvDialogOpen: false,
            isCreateWithAIDialogOpen: false,
            isCategoryDetailsDialogOpen: false,
            snackbarOpen: false,
            accessCodeInput: "",
            accessCodeError: false,
            enteringLobby: false,
            statsEnabled: false,
            redrawing: null,
            toolsAnchor: null,
            isLoadingGameData: this.props.jeffpardyHostController.hasStoredAccessCode(),
        };
    }

    public loadCustomCategories = (json: string) => {
        this.props.onModifyGameData(JSON.parse(json));
        this.setState({ isCustomCategoryDialogOpen: false, isCustomCategoryPasteMode: false, snackbarOpen: true });
    };

    public loadCustomCategoriesFromExcelPaste = (gameData: IGameData) => {
        this.props.onModifyGameData(gameData);
        this.setState({ isCustomCategoryTsvDialogOpen: false, snackbarOpen: true });
    };

    public updateSingleCategory = (category: ICategory) => {
        void this.redraw(category, () => this.props.jeffpardyHostController.updateSingleCategory(category));
    };

    public updateRound = (round: IGameRound) => {
        void this.redraw(round, () => this.props.jeffpardyHostController.updateRound(round));
    };

    public showCategoryDetails = (round: IGameRound, category: ICategory) => {
        let roundDescriptor: RoundDescriptor = RoundDescriptor.Jeffpardy;
        if (round == null) {
            roundDescriptor = RoundDescriptor.FinalJeffpardy;
        } else if (round.id == 1) {
            roundDescriptor = RoundDescriptor.SuperJeffpardy;
        }

        this.setState({
            selectedCategory: category,
            selectedCategoryRoundDescriptor: roundDescriptor,
            isCategoryDetailsDialogOpen: true,
        });
    };

    public showAnswerKey = () => {
        this.setState({
            toolsAnchor: null,
            viewMode: HostStartScreenViewMode.AnswerKey,
        });
    };

    private toolsTrigger = React.createRef<HTMLButtonElement>();
    public hideAnswerKey = () => {
        this.setState(
            {
                viewMode: HostStartScreenViewMode.Normal,
            },
            () => this.toolsTrigger.current?.focus()
        );
    };

    private showStatsOption = () => this.setState({ statsEnabled: true });

    public startGame = async () => {
        if (this.state.redrawing || this.state.enteringLobby) return;
        this.setState({ enteringLobby: true });
        try {
            await this.props.onEnterLobby();
        } finally {
            this.setState({ enteringLobby: false });
        }
    };

    public componentDidMount() {
        const controller = this.props.jeffpardyHostController;
        if (!this.props.gameData && controller.hasStoredAccessCode()) {
            controller.validateAccessCode(controller.accessCode, this.loadCategories, () => {
                controller.clearAccessCode();
                this.setState({ isLoadingGameData: false });
            });
        }
    }

    private loadCategories = async () => {
        this.setState({ isLoadingGameData: true });
        try {
            await this.props.jeffpardyHostController.loadGameData();
        } catch {
            this.setState({ isLoadingGameData: false });
        }
    };

    private rerollAllButton = React.createRef<HTMLButtonElement>();
    private async redraw(target: RedrawTarget, draw: () => Promise<void>) {
        if (this.state.redrawing || this.state.enteringLobby) return;
        const focused = target === "all" ? this.rerollAllButton.current : document.activeElement;
        this.setState({ redrawing: target });
        try {
            await draw();
        } catch {
            this.setState({ boardPrompt: "failed" });
        } finally {
            this.setState({ redrawing: null }, () => {
                if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
            });
        }
    }

    private redrawBoard = () => {
        this.setState({ boardPrompt: null });
        void this.redraw("all", () => this.props.jeffpardyHostController.loadGameData());
    };

    private renderGameTools() {
        const open = Boolean(this.state.toolsAnchor);
        return (
            <>
                <button
                    type="button"
                    ref={this.toolsTrigger}
                    aria-haspopup="menu"
                    aria-expanded={open}
                    onClick={(event) => this.setState({ toolsAnchor: event.currentTarget })}
                >
                    <UiIcon name="tools" /> Game tools <UiIcon name="down" />
                </button>
                <Menu
                    anchorEl={this.state.toolsAnchor}
                    open={open}
                    onClose={() => this.setState({ toolsAnchor: null })}
                    PaperProps={{ className: "jpToolsPaper" }}
                    MenuListProps={{ "aria-label": "Game tools", className: "jpMenu" }}
                >
                    <MenuItem onClick={() => this.setState({ toolsAnchor: null, isCustomCategoryDialogOpen: true })}>
                        Edit Game Data JSON
                    </MenuItem>
                    <MenuItem onClick={() => this.setState({ toolsAnchor: null, isCreateWithAIDialogOpen: true })}>
                        Create Game With AI
                    </MenuItem>
                    <MenuItem onClick={() => this.setState({ toolsAnchor: null, isCustomCategoryTsvDialogOpen: true })}>
                        Use Excel Template
                    </MenuItem>
                    {this.props.gameData && <MenuItem onClick={this.showAnswerKey}>Printable Answer Key</MenuItem>}
                </Menu>
            </>
        );
    }

    private renderReuseSwitch() {
        const controller = this.props.jeffpardyHostController;
        return (
            <button
                type="button"
                className="boardSwitch"
                role="switch"
                aria-label="Allow previously played categories"
                aria-checked={controller.allowPreviouslyPlayed}
                disabled={this.state.enteringLobby}
                onClick={() => {
                    controller.allowPreviouslyPlayed = !controller.allowPreviouslyPlayed;
                    this.forceUpdate();
                }}
            >
                Allow previously played categories{" "}
                <span className="switchState">{controller.allowPreviouslyPlayed ? "On" : "Off"}</span>
            </button>
        );
    }

    public submitAccessCode = () => {
        if (this.state.isLoadingGameData) return;
        this.setState({ accessCodeError: false, isLoadingGameData: true });
        this.props.jeffpardyHostController.validateAccessCode(this.state.accessCodeInput, this.loadCategories, () => {
            this.setState({ accessCodeError: true, isLoadingGameData: false });
        });
    };

    public render() {
        Logger.debug("HostStartScreen:render", this.props.gameData);

        const controller = this.props.jeffpardyHostController;
        const hasAccess = controller.hasStoredAccessCode();
        const loading = !this.props.gameData && hasAccess && this.state.isLoadingGameData;

        const hostSecondaryWindowUri: string =
            window.location.origin + "/hostSecondary#" + this.props.gameCode + this.props.hostCode;

        return (
            <div className={this.state.viewMode === HostStartScreenViewMode.Normal ? "withAttribution" : undefined}>
                {this.state.viewMode == HostStartScreenViewMode.Normal && (
                    <div className="hostStartPage hostSetup">
                        <button className="backButton" onClick={() => (window.location.href = "/")}>
                            <UiIcon name="back" /> Back
                        </button>
                        <div className="titleContainer">
                            <img src="/images/JeffpardyTitle.png" className="title" alt="Jeffpardy" />
                        </div>

                        {this.props.gameData == null && !hasAccess && (
                            <div className="accessCodeContainer">
                                <div className="accessCodePrompt">
                                    <h2>Enter Access Code</h2>
                                    <div className="accessCodeInputGroup">
                                        <input
                                            type="password"
                                            className="accessCodeInput"
                                            aria-label="Access code"
                                            placeholder="Access code"
                                            value={this.state.accessCodeInput}
                                            onChange={(e) =>
                                                this.setState({
                                                    accessCodeInput: e.target.value,
                                                    accessCodeError: false,
                                                })
                                            }
                                            onKeyDown={(e) => {
                                                if (e.key === "Enter") this.submitAccessCode();
                                            }}
                                            autoFocus
                                        />
                                        <button
                                            className="accessCodeSubmit primaryAction"
                                            disabled={this.state.isLoadingGameData}
                                            onClick={this.submitAccessCode}
                                        >
                                            Load Categories
                                        </button>
                                    </div>
                                    {this.state.accessCodeError && (
                                        <div role="alert" className="accessCodeError">
                                            Invalid access code. Please try again.
                                        </div>
                                    )}
                                </div>
                                <div className="accessCodeDivider">
                                    <span>or create a custom game</span>
                                </div>
                                <div className="setupTools customGameActions">
                                    <button
                                        type="button"
                                        onClick={() => this.setState({ isCustomCategoryDialogOpen: true })}
                                    >
                                        Edit Game Data JSON
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => this.setState({ isCreateWithAIDialogOpen: true })}
                                    >
                                        Create Game With AI
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => this.setState({ isCustomCategoryTsvDialogOpen: true })}
                                    >
                                        Use Excel Template
                                    </button>
                                </div>
                                <div className="flexGrowSpacer"></div>
                            </div>
                        )}
                        {this.props.gameData == null && hasAccess && !loading && (
                            <div className="lobbyActions">
                                <p role="alert">Could not load categories.</p>
                                <button className="primaryAction" onClick={this.loadCategories}>
                                    Retry loading categories
                                </button>
                                <button
                                    onClick={() => {
                                        controller.clearAccessCode();
                                        this.setState({ statsEnabled: false });
                                    }}
                                >
                                    Back to custom game setup
                                </button>
                                {this.state.statsEnabled && this.renderReuseSwitch()}
                                <RoomHistory controller={controller} onEnabled={this.showStatsOption} />
                            </div>
                        )}
                        {((!this.props.gameData && this.state.isLoadingGameData) || this.state.redrawing) && (
                            <div className="categoryProgress" role="status">
                                <CircularProgress size={20} color="inherit" aria-hidden="true" />
                                <span className="loadingText">
                                    {!this.state.redrawing
                                        ? "Loading categories…"
                                        : this.state.redrawing === "all"
                                        ? "Rerolling all…"
                                        : "categories" in this.state.redrawing
                                        ? "Rerolling round…"
                                        : "Rerolling category…"}
                                </span>
                            </div>
                        )}
                        {(loading || this.props.gameData != null) && (
                            <div
                                className="gameDataLoaded"
                                aria-busy={loading}
                                inert={loading || !!this.state.redrawing}
                            >
                                <header className="setupHeader">
                                    <div>
                                        <h1>Game setup</h1>
                                        <div className="setupHint">
                                            <UiIcon name="search" />
                                            Select a title for details
                                        </div>
                                    </div>
                                    <div className="setupTools">
                                        {hasAccess && (
                                            <div className="setupHistory">
                                                <RoomHistory controller={controller} onEnabled={this.showStatsOption} />
                                            </div>
                                        )}
                                        {this.renderGameTools()}
                                    </div>
                                </header>
                                <CategoryGrid
                                    gameData={this.props.gameData}
                                    canReroll={hasAccess}
                                    redrawing={this.state.redrawing}
                                    onRerollRound={this.updateRound}
                                    onReroll={this.updateSingleCategory}
                                    onDetails={this.showCategoryDetails}
                                />

                                {hasAccess && (
                                    <div className="statsOption">
                                        {controller.accessCode?.trim() && (
                                            <button
                                                type="button"
                                                role="switch"
                                                className="boardSwitch"
                                                aria-label="Vote on Super Jeffpardy board"
                                                aria-describedby="voteHint"
                                                aria-checked={controller.voteOnSuperBoard}
                                                disabled={this.state.enteringLobby}
                                                onClick={() => {
                                                    controller.voteOnSuperBoard = !controller.voteOnSuperBoard;
                                                    this.forceUpdate();
                                                }}
                                            >
                                                <span>
                                                    Vote on Super Jeffpardy board
                                                    <small id="voteHint">Prepared vs. random · 20 seconds</small>
                                                </span>
                                                <span className="switchState">
                                                    {controller.voteOnSuperBoard ? "On" : "Off"}
                                                </span>
                                            </button>
                                        )}
                                        {this.state.statsEnabled && (
                                            <>
                                                <button
                                                    type="button"
                                                    role="switch"
                                                    className="boardSwitch saveStats"
                                                    aria-label="Save game stats"
                                                    aria-checked={controller.saveStats}
                                                    disabled={this.state.enteringLobby}
                                                    aria-describedby={controller.saveStats ? undefined : "statsOff"}
                                                    onClick={() => {
                                                        controller.saveStats = !controller.saveStats;
                                                        this.forceUpdate();
                                                    }}
                                                >
                                                    <span className="statsLabel">
                                                        Save game stats
                                                        {!controller.saveStats && (
                                                            <small id="statsOff">This game won’t be saved.</small>
                                                        )}
                                                    </span>
                                                    <span className="switchState">
                                                        {controller.saveStats ? "On" : "Off"}
                                                    </span>
                                                </button>
                                                {this.renderReuseSwitch()}
                                                <button
                                                    type="button"
                                                    className="redrawBoard"
                                                    ref={this.rerollAllButton}
                                                    disabled={this.state.enteringLobby}
                                                    onClick={() => this.setState({ boardPrompt: "confirm" })}
                                                >
                                                    <UiIcon name="reroll" /> Reroll all
                                                </button>
                                            </>
                                        )}
                                    </div>
                                )}
                                <div className="setupFooter">
                                    {this.props.gameData && <HostControls uri={hostSecondaryWindowUri} />}
                                    <div className="lobbyEntry">
                                        <button
                                            className="primaryAction"
                                            disabled={loading || this.state.enteringLobby}
                                            onClick={this.startGame}
                                        >
                                            Enter Game Lobby
                                        </button>
                                    </div>
                                </div>
                                {this.state.isCategoryDetailsDialogOpen && !hasAccess && (
                                    <UiDialog
                                        open
                                        title="Category Details"
                                        onClose={() => this.setState({ isCategoryDetailsDialogOpen: false })}
                                    >
                                        <DialogContent>
                                            <h2>{this.state.selectedCategory.title}</h2>
                                            {this.state.selectedCategory.airDate && (
                                                <p>Air date {formatAirDate(this.state.selectedCategory.airDate)}</p>
                                            )}
                                        </DialogContent>
                                    </UiDialog>
                                )}
                                {this.state.isCategoryDetailsDialogOpen && hasAccess && (
                                    <CategoryDetails
                                        roundDescriptor={this.state.selectedCategoryRoundDescriptor}
                                        category={this.state.selectedCategory}
                                        randomExclusions={this.props.jeffpardyHostController.randomCategoryQuery()}
                                        accessCode={this.props.jeffpardyHostController.accessCode}
                                        onSave={(category: ICategory) => {
                                            this.props.jeffpardyHostController.replaceSingleCategory(
                                                this.state.selectedCategory,
                                                category
                                            );
                                            this.setState({ isCategoryDetailsDialogOpen: false });
                                        }}
                                        onCancel={() => {
                                            this.setState({ isCategoryDetailsDialogOpen: false });
                                        }}
                                    />
                                )}
                            </div>
                        )}
                        {this.state.boardPrompt && (
                            <UiDialog
                                open
                                title={
                                    this.state.boardPrompt === "confirm" ? "Reroll all categories?" : "Reroll failed"
                                }
                                onClose={() => this.setState({ boardPrompt: null })}
                            >
                                <DialogContent>
                                    {this.state.boardPrompt === "confirm"
                                        ? "This replaces all categories, including Final and any manual picks."
                                        : "Could not reroll categories. Your current board is unchanged."}
                                </DialogContent>
                                {this.state.boardPrompt === "confirm" && (
                                    <DialogActions>
                                        <Button onClick={() => this.setState({ boardPrompt: null })}>Cancel</Button>
                                        <Button onClick={this.redrawBoard}>Reroll all</Button>
                                    </DialogActions>
                                )}
                            </UiDialog>
                        )}
                        {this.state.isCustomCategoryDialogOpen && (
                            <CustomCategoryDialog
                                gameData={this.props.gameData}
                                pasteMode={this.state.isCustomCategoryPasteMode}
                                onLoad={(json) => this.loadCustomCategories(json)}
                                onClose={() =>
                                    this.setState({
                                        isCustomCategoryDialogOpen: false,
                                        isCustomCategoryPasteMode: false,
                                    })
                                }
                            />
                        )}

                        {this.state.isCreateWithAIDialogOpen && (
                            <CreateWithAIDialog
                                onComplete={() => {
                                    this.setState({
                                        isCreateWithAIDialogOpen: false,
                                        isCustomCategoryDialogOpen: true,
                                        isCustomCategoryPasteMode: true,
                                    });
                                }}
                                onClose={() => this.setState({ isCreateWithAIDialogOpen: false })}
                            />
                        )}

                        {this.state.isCustomCategoryTsvDialogOpen && (
                            <ExcelTemplateDialog
                                onLoad={this.loadCustomCategoriesFromExcelPaste}
                                onClose={() => this.setState({ isCustomCategoryTsvDialogOpen: false })}
                            />
                        )}
                    </div>
                )}
                {this.state.viewMode === HostStartScreenViewMode.Normal &&
                    (!hasAccess || loading || this.props.gameData) && (
                        <Attribution showArchiveAttribution={hasAccess} />
                    )}
                {this.state.viewMode == HostStartScreenViewMode.AnswerKey && (
                    <AnswerKey gameData={this.props.gameData} onHide={this.hideAnswerKey} />
                )}
                <Snackbar
                    open={this.state.snackbarOpen}
                    autoHideDuration={5000}
                    onClose={() => this.setState({ snackbarOpen: false })}
                    anchorOrigin={{ vertical: "top", horizontal: "center" }}
                >
                    <Alert onClose={() => this.setState({ snackbarOpen: false })} severity="info" variant="filled">
                        Please check the answer key to see if this loaded correctly.
                    </Alert>
                </Snackbar>
            </div>
        );
    }
}
