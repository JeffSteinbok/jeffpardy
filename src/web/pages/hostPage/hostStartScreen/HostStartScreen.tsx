// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import * as React from "react";
import { ICategory } from "../../../Types";
import { IGameData, IGameRound, RoundDescriptor } from "../Types";
import { Logger } from "../../../utilities/Logger";
import { AnswerKey } from "./AnswerKey";
import { RoomHistory } from "../RoomHistory";
import { CategoryGrid } from "./CategoryGrid";
import { CategoryDetails } from "./CategoryDetails";
import { Attribution } from "../../../components/attribution/Attribution";
import { TeamDictionary } from "../../../Types";
import { JeffpardyHostController } from "../JeffpardyHostController";
import { CustomCategoryDialog } from "./CustomCategoryDialog";
import { ExcelTemplateDialog } from "./ExcelTemplateDialog";
import { CreateWithAIDialog } from "./CreateWithAIDialog";
import { parseGameDataFromTsv } from "./TsvCategoryParser";
import { CircularProgress, Snackbar, Alert, Dialog, DialogTitle, DialogActions, Button } from "@mui/material";

import { TestFlightUrl } from "../../../utilities/IosApp";
import * as QRCode from "qrcode.react";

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
    redrawing: boolean;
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
            redrawing: false,
            isLoadingGameData: this.props.jeffpardyHostController.hasStoredAccessCode(),
        };
    }

    public loadCustomCategories = (json: string) => {
        this.props.onModifyGameData(JSON.parse(json));
        this.setState({ isCustomCategoryDialogOpen: false, isCustomCategoryPasteMode: false, snackbarOpen: true });
    };

    public loadCustomCategoriesFromExcelPaste = (tsv: string) => {
        this.setState({ isCustomCategoryTsvDialogOpen: false, snackbarOpen: true });
        const gameData = parseGameDataFromTsv(tsv);
        this.props.onModifyGameData(gameData);
    };

    public updateSingleCategory = (category: ICategory) => {
        void this.redraw(() => this.props.jeffpardyHostController.updateSingleCategory(category));
    };

    public updateRound = (round: IGameRound) => {
        void this.redraw(() => this.props.jeffpardyHostController.updateRound(round));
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
            viewMode: HostStartScreenViewMode.AnswerKey,
        });
    };

    public hideAnswerKey = () => {
        this.setState({
            viewMode: HostStartScreenViewMode.Normal,
        });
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

    private async redraw(draw: () => Promise<void>) {
        if (this.state.redrawing || this.state.enteringLobby) return;
        const focused = document.activeElement;
        this.setState({ redrawing: true });
        try {
            await draw();
        } catch {
            window.alert("Could not redraw categories. Your current board is unchanged.");
        } finally {
            this.setState({ redrawing: false }, () => {
                if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
            });
        }
    }

    private redrawBoard = () => {
        if (!window.confirm("Redraw all categories, including Final? This will replace any manual picks.")) return;
        void this.redraw(() => this.props.jeffpardyHostController.loadGameData());
    };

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
            <div>
                {this.state.viewMode == HostStartScreenViewMode.Normal && (
                    <div className="hostStartPage">
                        <button className="backButton" onClick={() => (window.location.href = "/")}>
                            ← Back
                        </button>
                        <div className="titleContainer">
                            <img src="/images/JeffpardyTitle.png" className="title" alt="Jeffpardy" />
                        </div>

                        {this.props.gameData == null && !this.props.jeffpardyHostController.hasStoredAccessCode() && (
                            <div className="accessCodeContainer">
                                <div className="accessCodePrompt">
                                    <h2>Enter Access Code</h2>
                                    <div className="accessCodeInputGroup">
                                        <input
                                            type="password"
                                            className="accessCodeInput"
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
                                            className="accessCodeSubmit"
                                            disabled={this.state.isLoadingGameData}
                                            onClick={this.submitAccessCode}
                                        >
                                            Load Categories
                                        </button>
                                    </div>
                                    {this.state.accessCodeError && (
                                        <div className="accessCodeError">Invalid access code. Please try again.</div>
                                    )}
                                </div>
                                <div className="accessCodeDivider">
                                    <span>or create a custom game</span>
                                </div>
                                <div className="accessCodeCustomButtons">
                                    <button
                                        onClick={() => {
                                            this.setState({ isCustomCategoryDialogOpen: true });
                                        }}
                                    >
                                        Edit Game Data JSON
                                    </button>
                                    <button
                                        onClick={() => {
                                            this.setState({ isCreateWithAIDialogOpen: true });
                                        }}
                                    >
                                        Create Game With AI
                                    </button>
                                    <button
                                        onClick={() => {
                                            this.setState({ isCustomCategoryTsvDialogOpen: true });
                                        }}
                                    >
                                        Use Excel Template
                                    </button>
                                </div>
                                {this.state.isCustomCategoryDialogOpen && (
                                    <CustomCategoryDialog
                                        gameData={null}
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
                                        onLoad={(tsv) => this.loadCustomCategoriesFromExcelPaste(tsv)}
                                        onClose={() => this.setState({ isCustomCategoryTsvDialogOpen: false })}
                                    />
                                )}
                                <div className="flexGrowSpacer"></div>
                                <Attribution />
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
                                Loading categories…
                            </div>
                        )}
                        {(loading || this.props.gameData != null) && (
                            <div className="gameDataLoaded" aria-busy={loading} inert={this.state.redrawing}>
                                <CategoryGrid
                                    gameData={this.props.gameData}
                                    canReroll={hasAccess}
                                    onRerollRound={this.updateRound}
                                    onReroll={this.updateSingleCategory}
                                    onDetails={this.showCategoryDetails}
                                />

                                {hasAccess && (
                                    <div className="statsOption">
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
                                                    disabled={this.state.enteringLobby}
                                                    onClick={this.redrawBoard}
                                                >
                                                    Redraw all categories
                                                </button>
                                            </>
                                        )}
                                    </div>
                                )}
                                <div className="customize">
                                    <div className="buttons">
                                        <button
                                            onClick={() => {
                                                this.setState({ isCustomCategoryDialogOpen: true });
                                            }}
                                        >
                                            Edit Game Data JSON
                                        </button>
                                        <button
                                            onClick={() => {
                                                this.setState({ isCreateWithAIDialogOpen: true });
                                            }}
                                        >
                                            Create Game With AI
                                        </button>
                                        <button
                                            onClick={() => {
                                                this.setState({ isCustomCategoryTsvDialogOpen: true });
                                            }}
                                        >
                                            Use Excel Template
                                        </button>
                                        <button onClick={this.showAnswerKey}>Printable Answer Key</button>
                                    </div>
                                </div>

                                <div className="lobbyButtons">
                                    <div className="lobbyButtonGroup">
                                        <button
                                            onClick={() => {
                                                window.open(
                                                    hostSecondaryWindowUri,
                                                    "Jeffpardy Host Secondary Window",
                                                    "width=600,height=600"
                                                );
                                            }}
                                        >
                                            Launch Host Window
                                        </button>
                                        <span className="lobbyButtonSubtext">Shows answers to the host only</span>
                                        <span className="lobbyButtonSubtext">Do not share this window</span>
                                        <div className="hostSecondaryQrRow">
                                            <div className="hostSecondaryQrCode">
                                                <QRCode.QRCodeCanvas
                                                    value={hostSecondaryWindowUri}
                                                    size={80}
                                                    includeMargin={false}
                                                />
                                            </div>
                                            <div className="hostSecondaryAppCallout">
                                                <strong>Private host QR · Do not share</strong>
                                                <span>Scan in the iOS app to see answers.</span>
                                                <a href={TestFlightUrl} target="_blank" rel="noreferrer">
                                                    Download Jeffpardy for iOS
                                                </a>
                                            </div>
                                        </div>
                                    </div>
                                    <div className="lobbyActions">
                                        <button
                                            className="primaryAction"
                                            disabled={this.state.enteringLobby}
                                            onClick={this.startGame}
                                        >
                                            Enter Game Lobby
                                        </button>
                                        {/* Keep this mounted during loading so history and categories load concurrently. */}
                                        {hasAccess && (
                                            <RoomHistory controller={controller} onEnabled={this.showStatsOption} />
                                        )}
                                    </div>
                                </div>

                                <div className="flexGrowSpacer"></div>
                                <Attribution
                                    showArchiveAttribution={this.props.jeffpardyHostController.hasStoredAccessCode()}
                                />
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
                                        onLoad={(tsv) => this.loadCustomCategoriesFromExcelPaste(tsv)}
                                        onClose={() => this.setState({ isCustomCategoryTsvDialogOpen: false })}
                                    />
                                )}

                                {this.state.isCategoryDetailsDialogOpen && !hasAccess && (
                                    <Dialog open onClose={() => this.setState({ isCategoryDetailsDialogOpen: false })}>
                                        <DialogTitle sx={{ overflowWrap: "anywhere" }}>
                                            {this.state.selectedCategory.title}
                                        </DialogTitle>
                                        <DialogActions>
                                            <Button
                                                onClick={() => this.setState({ isCategoryDetailsDialogOpen: false })}
                                            >
                                                Close
                                            </Button>
                                        </DialogActions>
                                    </Dialog>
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
                    </div>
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
