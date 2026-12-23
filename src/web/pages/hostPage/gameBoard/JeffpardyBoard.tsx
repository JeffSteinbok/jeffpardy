// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import * as React from "react";
import { Logger } from "../../../utilities/Logger";
import { JeffpardyHostController } from "../JeffpardyHostController";
import { playerViewEnabled } from "../../../utilities/playerView";
import { Timer } from "./Timer";
import { FinalJeffpardyAnswerDictionary, FinalJeffpardyWagerDictionary } from "../Types";
import { ICategory, IClue, ITeam, TeamDictionary } from "../../../Types";
import { Debug, DebugFlags } from "../../../utilities/Debug";
import { FinalJeffpardySubmissionList } from "./FinalJeffpardySubmissionList";
import { FinalClueLayout } from "./FinalClueLayout";
import { FinalJeffpardyTally } from "./FinalJeffpardyTally";
import { HostPageViewMode } from "../HostPage";
import { GameBoardGrid } from "./GameBoardGrid";
import { CategoryReveal } from "./CategoryReveal";
import { DailyDoubleReveal } from "./DailyDoubleReveal";
import { ClueDisplay } from "./ClueDisplay";
import { HostCategoryVoting } from "../HostCategoryVoting";
import { RoundIntermission } from "./RoundIntermission";
import { EndGame } from "./EndGame";

export enum JeopardyBoardView {
    Board,
    CategoryReveal,
    DailyDouble,
    Clue,
    Question,
    Intermission,
    FinalCategory,
    FinalClue,
    FinalTally,
    EndGame,
}

export interface IJeffpardyBoardProps {
    gameCode?: string;
    jeffpardyHostController: JeffpardyHostController;
    round: number;
    categories: ICategory[];
    controllingTeam: ITeam;
    teams: TeamDictionary;
    finalJeffpardyWagers: FinalJeffpardyWagerDictionary;
    finalJeffpardyAnswers: FinalJeffpardyAnswerDictionary;
    onScoreChange: (team: ITeam, newScore: number) => void;
}

export interface IJeffpardyBoardState {
    activeClue: IClue;
    activeCategory: ICategory;
    jeopardyBoardView: JeopardyBoardView;
    timerPercentageRemaining: number;
    finalJeffpardyTimerActive: boolean;
    revealCategoryIndex: number;
    revealShowingName: boolean;
    dailyDoubleRevealed: boolean;
    wagerError: string;
    boardFillRevealed: Set<number>;
    finalCategoryRevealing: boolean;
    finalCategorySettling: boolean;
}

export interface IJeffpardyBoard {
    showClue: (category: ICategory, clue: IClue) => void;
    showQuestion: () => void;
    showBoard: () => boolean;
    startTimer: () => void;
    stopTimer: () => void;
    endRound: () => void;
    startNewRound: () => void;
    advanceCategoryReveal: () => void;
    showFinalJeffpardyClue: () => void;
    startFinalJeffpardyTimer: () => void;
}

/** Manages the main game board view, including clue display, category reveal, daily doubles, and Final Jeffpardy phases. */
export class JeffpardyBoard
    extends React.Component<IJeffpardyBoardProps, IJeffpardyBoardState>
    implements IJeffpardyBoard
{
    private categories: ICategory = null;
    private categoryVotingBlocksRound = false;
    private votedRoundReady = false;
    private startingVotedRound = false;
    private timerHandle: ReturnType<typeof setInterval>;
    private timerDurationInSeconds: number;
    private timerRemainingDurationInSeconds: number;
    private dailyDoubleBetTemp: string;
    private revealNameTimeout: ReturnType<typeof setTimeout>;
    private boardFillTimeout: ReturnType<typeof setTimeout>;
    private dailyDoubleRevealTimeout: ReturnType<typeof setTimeout>;
    private finalCategoryTimeout: ReturnType<typeof setTimeout>;
    private finalCategorySettlingTimeout: ReturnType<typeof setTimeout>;
    private wagerErrorTimeout: ReturnType<typeof setTimeout>;

    // Pre-cache all sound effects
    private finalRevealSound: HTMLAudioElement = new Audio("/sounds/finalJeffpardyReveal.mp3");
    private boardFillSound: HTMLAudioElement = new Audio("/sounds/boardFill.mp3");
    private dailyDoubleSound: HTMLAudioElement = new Audio("/sounds/dailyDouble.mp3");
    private finalJeopardySound: HTMLAudioElement = new Audio("/sounds/finalJeopardy.mp3");
    private timesUpSound: HTMLAudioElement = new Audio("/sounds/times-up.mp3");

    private getRoundLogoSrc = (): string => {
        const roundName = this.props.jeffpardyHostController.gameData.rounds[this.props.round].name;
        if (roundName.toLowerCase().includes("super")) return "/images/SuperJeffpardy.png";
        if (roundName.toLowerCase().includes("final")) return "/images/FinalJeffpardy.png";
        return "/images/Jeffpardy.png";
    };

    constructor(props: IJeffpardyBoardProps) {
        super(props);

        Logger.debug("JeffpardyBoard:constructor", this.props.categories);

        this.timerDurationInSeconds = 5;
        if (Debug.IsFlagSet(DebugFlags.ShortTimers)) {
            this.timerDurationInSeconds = 1;
        }

        // HACK HACK
        let boardView: JeopardyBoardView = JeopardyBoardView.CategoryReveal;
        if (Debug.IsFlagSet(DebugFlags.SkipCategoryReveal)) {
            boardView = JeopardyBoardView.Board;
        }
        if (Debug.IsFlagSet(DebugFlags.FinalJeffpardy)) {
            boardView = JeopardyBoardView.Intermission;
        }

        this.state = {
            jeopardyBoardView: boardView,
            activeClue: null,
            activeCategory: null,
            timerPercentageRemaining: 1,
            finalJeffpardyTimerActive: false,
            revealCategoryIndex: -1, // -1 = showing placeholder board, 0+ = filmstrip reveal
            revealShowingName: false,
            dailyDoubleRevealed: false,
            wagerError: null,
            boardFillRevealed: new Set<number>(),
            // Animation state machine for Final Jeffpardy category reveal:
            // revealing (3s zoom/scale CSS) → settling (0.8s ease-out transition) → idle
            finalCategoryRevealing: false,
            finalCategorySettling: false,
        };

        this.props.jeffpardyHostController.setJeffpardyBoard(this);
    }

    // Publish only changes to the public presentation. Board fill, timer ticks,
    // team updates and private Final submissions don't change this projection.
    private review: { team: string; correct: boolean | null };
    private countdownEnds = 0;
    private present = () => {
        const { categories, gameCode, jeffpardyHostController } = this.props;
        const { jeopardyBoardView, activeCategory, activeClue, revealCategoryIndex, revealShowingName } = this.state;
        const phase = JeopardyBoardView[jeopardyBoardView];
        const column = activeCategory
            ? categories.indexOf(activeCategory)
            : revealShowingName
            ? revealCategoryIndex
            : -1;
        const cells =
            phase === "Board"
                ? categories.map((category) => category.clues.map((cell) => (cell.isAsked ? null : cell.value)))
                : null;
        void jeffpardyHostController.hostSignalRClient.hubConnection
            .invoke("PresentBoard", gameCode, {
                phase,
                ...(phase === "FinalTally" ? this.review : { team: this.props.controllingTeam?.name }),
                column,
                cells,
                value: activeClue?.value ?? 0,
                dailyDouble: !!activeClue?.isDailyDouble,
                remainingMs: Math.max(0, this.countdownEnds - Date.now()),
            })
            .catch((err) => console.error(err));
    };

    componentDidUpdate(previous: IJeffpardyBoardProps, state: IJeffpardyBoardState) {
        if (playerViewEnabled) {
            const daily = JeopardyBoardView.DailyDouble;
            if (state.jeopardyBoardView !== daily && this.state.jeopardyBoardView === daily)
                this.props.jeffpardyHostController.presentMedia("dailyDouble");
            if (!state.finalJeffpardyTimerActive && this.state.finalJeffpardyTimerActive)
                this.props.jeffpardyHostController.presentMedia("finalJeopardy");
            if (
                (state.jeopardyBoardView === daily && this.state.jeopardyBoardView !== daily) ||
                (state.finalJeffpardyTimerActive && !this.state.finalJeffpardyTimerActive)
            )
                this.props.jeffpardyHostController.presentMedia("stop");
        }
        if (
            playerViewEnabled &&
            (state.jeopardyBoardView !== this.state.jeopardyBoardView ||
                previous.round !== this.props.round ||
                previous.controllingTeam?.name !== this.props.controllingTeam?.name ||
                state.revealShowingName !== this.state.revealShowingName ||
                state.finalJeffpardyTimerActive !== this.state.finalJeffpardyTimerActive)
        )
            this.present();
    }

    componentDidMount() {
        if (playerViewEnabled) {
            this.props.jeffpardyHostController.hostSignalRClient.categoryVotingRejoined.addEventListener(
                "rejoined",
                this.present
            );
            this.present();
        }
        // Pre-cache all sound effects
        this.finalRevealSound.load();
        this.boardFillSound.load();
        this.dailyDoubleSound.load();
        this.finalJeopardySound.load();
        this.timesUpSound.load();

        // Start board fill animation for round 1
        if (this.state.jeopardyBoardView === JeopardyBoardView.CategoryReveal && this.props.round === 0) {
            this.startBoardFill();
        }
    }

    componentWillUnmount() {
        if (playerViewEnabled)
            this.props.jeffpardyHostController.hostSignalRClient.categoryVotingRejoined.removeEventListener(
                "rejoined",
                this.present
            );
        if (this.boardFillTimeout) clearTimeout(this.boardFillTimeout);
        if (this.revealNameTimeout) clearTimeout(this.revealNameTimeout);
        if (this.timerHandle) clearTimeout(this.timerHandle);
        if (this.dailyDoubleRevealTimeout) clearTimeout(this.dailyDoubleRevealTimeout);
        if (this.finalCategoryTimeout) clearTimeout(this.finalCategoryTimeout);
        if (this.finalCategorySettlingTimeout) clearTimeout(this.finalCategorySettlingTimeout);
        if (this.wagerErrorTimeout) clearTimeout(this.wagerErrorTimeout);
    }

    private startBoardFill = () => {
        if (!this.props.categories) return;
        const totalCells = this.props.categories.length * this.props.categories[0].clues.length;
        const interval = 3600 / totalCells;

        // Build shuffled indices
        const indices: number[] = [];
        for (let i = 0; i < totalCells; i++) indices.push(i);
        for (let i = indices.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [indices[i], indices[j]] = [indices[j], indices[i]];
        }

        this.boardFillSound.play();
        this.props.jeffpardyHostController.presentMedia("boardFill");
        let count = 0;
        const revealNext = () => {
            this.setState((prev) => {
                const revealed = new Set(prev.boardFillRevealed);
                revealed.add(indices[count]);
                count++;
                return { boardFillRevealed: revealed };
            });
            if (count < totalCells) {
                this.boardFillTimeout = setTimeout(revealNext, interval);
            }
        };
        this.boardFillTimeout = setTimeout(revealNext, interval);
    };

    public advanceCategoryReveal = () => {
        if (this.revealNameTimeout) {
            clearTimeout(this.revealNameTimeout);
            this.revealNameTimeout = null;
        }

        if (this.state.revealCategoryIndex === -1) {
            // Move from placeholder board to first category filmstrip
            if (this.boardFillTimeout) clearTimeout(this.boardFillTimeout);
            this.boardFillSound.pause();
            this.props.jeffpardyHostController.presentMedia("stop");
            this.boardFillSound.currentTime = 0;
            this.setState({ revealCategoryIndex: 0, revealShowingName: false });
            this.scheduleNameReveal();
        } else {
            const nextIndex = this.state.revealCategoryIndex + 1;
            if (this.props.categories && nextIndex >= this.props.categories.length) {
                // Done revealing — show the real board, notify scoreboard
                this.setState({
                    jeopardyBoardView: JeopardyBoardView.Board,
                    revealCategoryIndex: -1,
                    revealShowingName: false,
                });
                this.props.jeffpardyHostController.onCategoryRevealComplete();
            } else {
                this.setState({ revealCategoryIndex: nextIndex, revealShowingName: false });
                this.scheduleNameReveal();
            }
        }
    };

    private scheduleNameReveal = () => {
        this.revealNameTimeout = setTimeout(() => {
            this.setState({ revealShowingName: true });
        }, 600);
    };

    public showClue = (category: ICategory, clue: IClue) => {
        if (clue.isDailyDouble && this.state.jeopardyBoardView == JeopardyBoardView.Board) {
            this.setState({
                activeClue: clue,
                activeCategory: category,
                jeopardyBoardView: JeopardyBoardView.DailyDouble,
                dailyDoubleRevealed: false,
            });
            // After the sound/animation plays, reveal the wager form
            this.dailyDoubleRevealTimeout = setTimeout(() => {
                this.setState({ dailyDoubleRevealed: true });
            }, 3000);
        } else {
            this.setState({
                activeClue: clue,
                activeCategory: category,
                jeopardyBoardView: JeopardyBoardView.Clue,
            });
            this.props.jeffpardyHostController.showClue(clue, category);
        }
    };

    public showQuestion = () => {
        this.stopTimer();

        this.setState({
            jeopardyBoardView: JeopardyBoardView.Question,
        });
    };

    public showBoard = (): boolean => {
        this.clearTimer();

        // Are all the clues used?
        let boardEmpty: boolean = true;
        for (let i = 0; i < this.props.categories.length; i++) {
            if (!this.props.categories[i].isAsked) {
                boardEmpty = false;
            }
        }

        if (boardEmpty) {
            this.props.jeffpardyHostController.startIntermission();
        }

        this.setState({
            activeClue: null,
            activeCategory: null,
            jeopardyBoardView: boardEmpty ? JeopardyBoardView.Intermission : JeopardyBoardView.Board,
        });

        // Report whether the round just ended (board emptied). The caller uses this to
        // avoid overwriting the intermission state that startIntermission() just set.
        return boardEmpty;
    };

    public startNewRound = () => {
        if (this.categoryVotingBlocksRound || this.startingVotedRound) return;
        if (this.votedRoundReady) {
            this.startingVotedRound = true;
            const controller = this.props.jeffpardyHostController;
            const round = controller.gameData.rounds[this.props.round + 1];
            void controller.hostSignalRClient
                .startRound(round)
                .then(() => {
                    this.votedRoundReady = false;
                    this.advanceRound(true);
                })
                .catch(() => alert("Could not start the voted round. Reconnect and try again."))
                .finally(() => {
                    this.startingVotedRound = false;
                });
            return;
        }
        this.advanceRound();
    };

    private setCategoryVotingRoundBlocked = (blocked: boolean) => {
        this.categoryVotingBlocksRound = blocked;
    };

    private applyCategoryPollWinners = (winners: ICategory[]) => {
        const round = this.props.jeffpardyHostController.gameData.rounds[this.props.round + 1];
        round.categories = round.categories.map((category, index) => {
            const winner = winners[index];
            if (!winner) return category;
            return {
                ...winner,
                hasDailyDouble: category.hasDailyDouble,
                isAsked: category.isAsked,
                clues: winner.clues.map((clue, clueIndex) => ({
                    ...clue,
                    value: category.clues[clueIndex]?.value ?? (clueIndex + 1) * 100 * (round.id + 1),
                    isAsked: category.clues[clueIndex]?.isAsked ?? false,
                    isDailyDouble: category.clues[clueIndex]?.isDailyDouble ?? false,
                })),
            };
        });
        this.votedRoundReady = true;
    };

    private advanceRound = (serverAlreadyStarted = false) => {
        const numRounds: number = this.props.jeffpardyHostController.gameData.rounds.length;

        if (this.props.round < numRounds - 1) {
            this.props.jeffpardyHostController.startNewRound(serverAlreadyStarted);
            if (Debug.IsFlagSet(DebugFlags.SkipCategoryReveal)) {
                this.setState({
                    jeopardyBoardView: JeopardyBoardView.Board,
                });
            } else {
                this.setState({
                    jeopardyBoardView: JeopardyBoardView.CategoryReveal,
                    revealCategoryIndex: -1,
                    revealShowingName: false,
                });
            }
        } else {
            // Final Jeffpardy category reveal animation: a chained setTimeout drives the
            // state machine: revealing (3s) → settling (0.8s) → idle.
            // CSS classes are applied based on these flags (see render).
            this.finalRevealSound.play();
            this.props.jeffpardyHostController.presentMedia("finalJeffpardyReveal");
            this.props.jeffpardyHostController.startFinalJeffpardy();
            this.setState({
                jeopardyBoardView: JeopardyBoardView.FinalCategory,
                finalCategoryRevealing: true,
                finalCategorySettling: false,
            });
            this.finalCategoryTimeout = setTimeout(() => {
                // Transition from revealing → settling (ease-out)
                this.setState({
                    finalCategoryRevealing: false,
                    finalCategorySettling: true,
                });
                this.finalCategorySettlingTimeout = setTimeout(() => {
                    // Animation complete — UI elements hidden during animation are now shown
                    this.setState({ finalCategorySettling: false });
                }, 800);
            }, 3000);
        }
    };

    public endRound = () => {
        // Mark all the questions completed and show the board.
        for (let i = 0; i < this.props.categories.length; i++) {
            this.props.categories[i].isAsked = true;
        }

        this.showBoard();
    };

    showFinalJeffpardyClue = () => {
        // Block advancing to the clue while the category reveal animation is still playing
        if (this.state.finalCategoryRevealing || this.state.finalCategorySettling) return;
        this.props.jeffpardyHostController.showFinalJeffpardyClue(this.props.categories[0].clues[0]);
        this.props.jeffpardyHostController.scoreboard.onShowFinalJeffpardyClue();
        this.setState({
            jeopardyBoardView: JeopardyBoardView.FinalClue,
        });
    };

    startFinalJeffpardyTimer = () => {
        this.setState({
            finalJeffpardyTimerActive: true,
        });
        // Extra time for the song to end.
        this.timerDurationInSeconds = Debug.IsFlagSet(DebugFlags.FastFinalJeffpardy) ? 5 : 31;
        this.startTimer();
    };

    public validateAndSubmitDailyDoubleBet = (maxBet: number) => {
        const ddBet = Number.parseInt(this.dailyDoubleBetTemp, 10);
        if (isNaN(ddBet) || ddBet > maxBet || ddBet < 0) {
            this.setState({ wagerError: "Please enter a wager between 0 and " + maxBet + "." });
            this.wagerErrorTimeout = setTimeout(() => {
                this.setState({ wagerError: null });
            }, 3000);
            return;
        } else {
            this.setState({ wagerError: null });
            this.props.jeffpardyHostController.setDailyDoubleWager(ddBet);
            this.showClue(this.state.activeCategory, this.state.activeClue);
        }
    };

    public startTimer = () => {
        if (playerViewEnabled) {
            this.countdownEnds = Date.now() + this.timerDurationInSeconds * 1000;
            // Let activateBuzzer go first. Final publishes via its state transition.
            if (this.state.jeopardyBoardView === JeopardyBoardView.Clue) queueMicrotask(this.present);
        }
        this.timerRemainingDurationInSeconds = this.timerDurationInSeconds;
        this.timerHandle = setTimeout(this.onTimerFire, 250);
    };

    public stopTimer = () => {
        this.countdownEnds = 0;
        clearTimeout(this.timerHandle);
    };

    public clearTimer = () => {
        this.setState({
            timerPercentageRemaining: 1,
        });
    };

    public onTimerFire = () => {
        // A duplicate tick can arrive before React commits the view change.
        if (this.timerRemainingDurationInSeconds <= 0) return;

        this.timerRemainingDurationInSeconds = this.timerRemainingDurationInSeconds - 0.25;
        const percentRemaing = this.timerRemainingDurationInSeconds / this.timerDurationInSeconds;
        if (percentRemaing != this.state.timerPercentageRemaining) {
            this.setState({
                timerPercentageRemaining: percentRemaing,
            });
        }
        if (percentRemaing > 0) {
            this.timerHandle = setTimeout(this.onTimerFire, 250);
        } else {
            // Time's up!
            if (this.state.jeopardyBoardView == JeopardyBoardView.FinalClue) {
                this.props.jeffpardyHostController.endFinalJeffpardy();
                if (Object.keys(this.props.teams).length === 0) {
                    this.onTallyCompleted();
                } else {
                    this.setState({
                        jeopardyBoardView: JeopardyBoardView.FinalTally,
                        finalJeffpardyTimerActive: false,
                    });
                }
            } else {
                // Stop honoring buzzes the instant the timer ends. The answer
                // reveal below is still delayed so the "time's up" sound can
                // play, but buzzerActive must flip now so a late in-flight buzz
                // can't light up the host after the clue window closed.
                this.props.jeffpardyHostController.buzzerActive = false;
                this.timesUpSound.play();
                this.props.jeffpardyHostController.presentMedia("times-up");
                // Delay showing the answer until after the sound plays
                setTimeout(() => {
                    this.props.jeffpardyHostController.buzzerTimeout();
                }, 750);
            }
        }
    };

    onTallyCompleted = () => {
        Logger.debug("JeffpardyBoard:onTallyCompleted");
        this.props.jeffpardyHostController.setViewMode(HostPageViewMode.End);
        this.setState({
            jeopardyBoardView: JeopardyBoardView.EndGame,
            finalJeffpardyTimerActive: false,
        });
    };

    onBroadcastScores = () => {
        this.props.jeffpardyHostController.broadcastScores();
    };

    /** The highest clue value on this round's board, which is the floor for a Daily Double wager. */
    private getHighestClueValue = (): number => {
        let highest: number = 0;
        (this.props.categories ?? []).forEach((category: ICategory) => {
            (category.clues ?? []).forEach((clue: IClue) => {
                if (clue.value > highest) {
                    highest = clue.value;
                }
            });
        });

        // Fall back to the standard top row value if the board isn't loaded yet.
        return highest > 0 ? highest : 500 * (this.props.round + 1);
    };

    private getDailyDoubleMaxBet = (): number => {
        if (this.props.controllingTeam != null) {
            const currentTeamScore: number = this.props.controllingTeam.score;
            return Math.max(currentTeamScore, this.getHighestClueValue());
        }
        return 0;
    };

    public render() {
        Logger.debug("JeffpardyBoard:render", this.props.categories);

        const dailyDoubleMaxBet =
            this.state.activeClue != null && this.state.activeClue.isDailyDouble ? this.getDailyDoubleMaxBet() : 0;
        const showingFinalClue = this.state.jeopardyBoardView == JeopardyBoardView.FinalClue;
        const showingFinalTally = this.state.jeopardyBoardView == JeopardyBoardView.FinalTally;

        return (
            <div id="jeffpardyBoardFrame">
                <div id="jeffpardyBoardInnerFrame">
                    <div id="jeffpardyBoard">
                        {this.state.jeopardyBoardView == JeopardyBoardView.Board &&
                            this.props.categories &&
                            this.state.activeClue == null && (
                                <GameBoardGrid categories={this.props.categories} jeffpardyBoard={this} />
                            )}
                        {this.state.jeopardyBoardView == JeopardyBoardView.CategoryReveal && (
                            <CategoryReveal
                                categories={this.props.categories}
                                round={this.props.round}
                                revealCategoryIndex={this.state.revealCategoryIndex}
                                revealShowingName={this.state.revealShowingName}
                                boardFillRevealed={this.state.boardFillRevealed}
                                roundLogoSrc={this.getRoundLogoSrc()}
                            />
                        )}

                        {(this.state.jeopardyBoardView == JeopardyBoardView.Clue ||
                            this.state.jeopardyBoardView == JeopardyBoardView.Question) && (
                            <ClueDisplay
                                activeCategory={this.state.activeCategory}
                                activeClue={this.state.activeClue}
                                showQuestion={this.state.jeopardyBoardView == JeopardyBoardView.Question}
                                timerPercentageRemaining={this.state.timerPercentageRemaining}
                            />
                        )}
                        {this.state.jeopardyBoardView == JeopardyBoardView.DailyDouble && (
                            <DailyDoubleReveal
                                activeCategory={this.state.activeCategory}
                                activeClue={this.state.activeClue}
                                dailyDoubleMaxBet={dailyDoubleMaxBet}
                                dailyDoubleRevealed={this.state.dailyDoubleRevealed}
                                wagerError={this.state.wagerError}
                                onWagerInputChange={(value) => {
                                    this.dailyDoubleBetTemp = value;
                                }}
                                onSubmitWager={(maxBet) => {
                                    this.validateAndSubmitDailyDoubleBet(maxBet);
                                }}
                            />
                        )}
                        {this.state.jeopardyBoardView == JeopardyBoardView.Intermission && (
                            <RoundIntermission
                                round={this.props.round}
                                totalNonFinalRounds={this.props.jeffpardyHostController.gameData.rounds.length}
                                onStartNewRound={this.startNewRound}
                                categoryVoting={
                                    this.props.round === 0 &&
                                    this.props.jeffpardyHostController.gameData.rounds[1]?.categories.length >= 2 &&
                                    this.props.jeffpardyHostController.gameData.rounds[1]?.categories.length <= 6 &&
                                    this.props.gameCode ? (
                                        <HostCategoryVoting
                                            controller={this.props.jeffpardyHostController}
                                            gameCode={this.props.gameCode}
                                            round={this.props.jeffpardyHostController.gameData.rounds[1]}
                                            onStartRound={this.startNewRound}
                                            setRoundBlocked={this.setCategoryVotingRoundBlocked}
                                            onWinners={this.applyCategoryPollWinners}
                                        />
                                    ) : undefined
                                }
                            />
                        )}
                        {/* Final views share a wrapper; "revealing"/"settling" CSS classes
                            drive the zoom-in and ease-out animations for the category name */}
                        {(this.state.jeopardyBoardView == JeopardyBoardView.FinalCategory ||
                            showingFinalClue ||
                            showingFinalTally) && (
                            <div
                                className={
                                    "jeffpardyFinal" +
                                    (this.state.finalCategoryRevealing ? " revealing" : "") +
                                    (this.state.finalCategorySettling ? " settling" : "")
                                }
                            >
                                {!this.state.finalCategoryRevealing && (
                                    <>
                                        The category for Final Jeffpardy is:
                                        <br />
                                    </>
                                )}
                                <div className="category jeffpardy-label">{this.props.categories[0].title}</div>
                                {!this.state.finalCategoryRevealing && (
                                    <div className="categoryDate">
                                        {new Date(this.props.categories[0].airDate).toLocaleDateString()}
                                    </div>
                                )}
                                {!this.state.finalCategoryRevealing && !this.state.finalCategorySettling && (
                                    <div className="finalTallyDivider"></div>
                                )}

                                {!this.state.finalCategoryRevealing &&
                                    !this.state.finalCategorySettling &&
                                    this.state.jeopardyBoardView == JeopardyBoardView.FinalCategory && (
                                        <div className="jeffpardyFinalCategory">
                                            <FinalJeffpardySubmissionList
                                                teams={this.props.teams}
                                                submissions={this.props.finalJeffpardyWagers}
                                                waitingText="⏳"
                                                receivedText="🔒"
                                            />

                                            <div className="categoryRevealHint jeffpardy-label">
                                                Hit Space to Show Clue
                                            </div>
                                        </div>
                                    )}
                                {(showingFinalClue || showingFinalTally) && (
                                    <FinalClueLayout
                                        reviewing={showingFinalTally}
                                        clue={this.props.categories[0].clues[0].clue}
                                    >
                                        {showingFinalClue ? (
                                            <>
                                                {this.state.finalJeffpardyTimerActive ? (
                                                    <audio autoPlay>
                                                        <source src="/sounds/finalJeopardy.mp3" type="audio/mp3" />
                                                    </audio>
                                                ) : (
                                                    <div className="categoryRevealHint jeffpardy-label">
                                                        Hit Space to Start Timer
                                                    </div>
                                                )}
                                                <Timer percentageRemaining={this.state.timerPercentageRemaining} />
                                            </>
                                        ) : (
                                            <FinalJeffpardyTally
                                                teams={this.props.teams}
                                                wagers={this.props.finalJeffpardyWagers}
                                                answers={this.props.finalJeffpardyAnswers}
                                                onReview={
                                                    playerViewEnabled
                                                        ? (team, correct) => {
                                                              const first = !this.review;
                                                              this.review = { team, correct };
                                                              // Initial mount is published by the parent phase change.
                                                              if (!first) this.present();
                                                          }
                                                        : undefined
                                                }
                                                onRuling={(team, correct) =>
                                                    this.props.jeffpardyHostController.recordAnswer(null, team, correct)
                                                }
                                                onScoreChange={this.props.onScoreChange}
                                                onBroadcastScores={this.onBroadcastScores}
                                                onTallyCompleted={this.onTallyCompleted}
                                            />
                                        )}
                                    </FinalClueLayout>
                                )}
                            </div>
                        )}
                        {this.state.jeopardyBoardView == JeopardyBoardView.EndGame && (
                            <EndGame controller={this.props.jeffpardyHostController} />
                        )}
                    </div>
                </div>
            </div>
        );
    }
}
