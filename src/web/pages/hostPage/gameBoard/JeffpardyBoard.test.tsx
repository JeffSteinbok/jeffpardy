// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import * as React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ITeam, TeamDictionary } from "../../../Types";
import { Debug } from "../../../utilities/Debug";
import { HostPageViewMode } from "../HostPage";
import { FinalJeffpardyWagerDictionary, FinalJeffpardyAnswerDictionary } from "../Types";
import { JeffpardyHostController } from "../JeffpardyHostController";
import { JeffpardyBoard, JeopardyBoardView } from "./JeffpardyBoard";

vi.mock("../HostPage", () => ({ HostPageViewMode: { End: "End" } }));
vi.mock("@microsoft/applicationinsights-web", () => ({
    ApplicationInsights: class {
        loadAppInsights() {}
        trackPageView() {}
        trackEvent() {}
    },
}));
vi.mock("../HostSignalRClient", () => ({
    HostSignalRClient: class {
        revealFinalClue = vi.fn().mockResolvedValue(undefined);
        showClue = vi.fn();
        clearClue = vi.fn();
        dailyDoublePhase = vi.fn();
        activateBuzzer = vi.fn();
        endFinalJeffpardy = vi.fn();
        endGame = vi.fn().mockResolvedValue(undefined);
        broadcastScores = vi.fn();
        recordAnswer = vi.fn();
    },
}));

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

function startFinal(
    teams: TeamDictionary,
    wagers: FinalJeffpardyWagerDictionary = {},
    answers: FinalJeffpardyAnswerDictionary = {},
    startTimer = true
) {
    vi.useFakeTimers();
    vi.stubGlobal(
        "ResizeObserver",
        class {
            observe() {}
            disconnect() {}
        }
    );
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
    const controller = new JeffpardyHostController("game", "host");
    controller.gameData = Debug.generateGameData();
    controller.teams = teams;
    controller.historyId = "synthetic";
    const setViewMode = vi.spyOn(controller, "setViewMode").mockImplementation(() => {});
    const onScoreChange = vi.fn((team: ITeam, score: number) => {
        team.score = score;
    });
    const ref = React.createRef<JeffpardyBoard>();
    render(
        <JeffpardyBoard
            ref={ref}
            jeffpardyHostController={controller}
            round={1}
            categories={[controller.gameData.finalJeffpardyCategory]}
            controllingTeam={null}
            teams={teams}
            finalJeffpardyWagers={wagers}
            finalJeffpardyAnswers={answers}
            onScoreChange={onScoreChange}
        />
    );
    const board = ref.current;
    act(() =>
        board.setState({
            jeopardyBoardView: startTimer ? JeopardyBoardView.FinalClue : JeopardyBoardView.FinalCategory,
        })
    );
    if (startTimer) act(() => board.startFinalJeffpardyTimer());
    return { board, controller, client: vi.mocked(controller.hostSignalRClient), setViewMode, onScoreChange };
}

async function advance(ms: number) {
    await act(async () => {
        vi.advanceTimersByTime(ms);
    });
}

const press = (key: string) => fireEvent.keyDown(window, { key });

it("ends Final once without a tally or score changes when there are no teams", async () => {
    const { board, client, setViewMode, onScoreChange } = startFinal({});
    await act(async () => {
        vi.advanceTimersByTime(31000);
        board.onTimerFire(); // Duplicate tick before React commits the view change.
    });
    expect(screen.getByText("Reload to start a new game")).toBeVisible();
    expect(board.state.finalJeffpardyTimerActive).toBe(false);
    press(" ");
    press("z");
    press("x");
    await advance(2000);
    expect(client.endFinalJeffpardy).toHaveBeenCalledTimes(1);
    expect(setViewMode).toHaveBeenCalledExactlyOnceWith(HostPageViewMode.End);
    expect(client.endGame).toHaveBeenCalledExactlyOnceWith({});
    expect(client.endFinalJeffpardy).toHaveBeenCalledBefore(client.endGame);
    expect(client.recordAnswer).not.toHaveBeenCalled();
    expect(onScoreChange).not.toHaveBeenCalled();
    expect(client.broadcastScores).not.toHaveBeenCalled();
});

it("waits for a manual ruling on a team without players", async () => {
    const { client } = startFinal({ Blue: { name: "Blue", score: 500, players: [] } });
    await advance(31000);
    expect(client.endFinalJeffpardy).toHaveBeenCalledTimes(1);
    expect(client.endGame).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /✓ Correct/ }));
    await advance(1000);
    expect(client.endGame).not.toHaveBeenCalled();
    expect(screen.getByText("Press Space to show final scores")).toBeVisible();
    press(" ");
    await advance(1);
    expect(client.endGame).toHaveBeenCalledExactlyOnceWith({ Blue: 500 });
});

const player = { name: "Ada", team: "Blue", connectionId: "p1" };
const answer = { p1: { answer: "Paris", responseTime: 2 } };

it("keeps an answer without a wager off the card but still requires a ruling", async () => {
    const { client } = startFinal({ Blue: { name: "Blue", score: 500, players: [player] } }, {}, answer);
    await advance(31000);
    expect(screen.queryByText("Ada")).not.toBeInTheDocument();
    expect(client.endGame).not.toHaveBeenCalled();
    press("x");
    await advance(1000);
    expect(client.endGame).not.toHaveBeenCalled();
    expect(screen.getByText("Press Space to show final scores")).toBeVisible();
    press(" ");
    await advance(1);
    expect(client.endGame).toHaveBeenCalledExactlyOnceWith({ Blue: 500 });
});

it.each([
    { wager: 100, answers: {}, response: "[BLANK]", score: 400 },
    { wager: 0, answers: answer, response: "Paris", score: 500 },
])("requires both reveals for a $wager wager after an empty team", async ({ wager, answers, response, score }) => {
    const { client, onScoreChange } = startFinal(
        {
            Red: { name: "Red", score: 100, players: [] },
            Blue: { name: "Blue", score: 500, players: [player] },
        },
        { p1: wager },
        answers
    );
    await advance(31000);
    expect(screen.getByText("Red")).toBeVisible();
    press("z");
    expect(screen.getByText("Press Space to review next team")).toBeVisible();
    press(" ");
    await advance(1300);
    expect(screen.getByText("Blue")).toBeVisible();
    press("z");
    press(" ");
    expect(screen.getByText(String(wager))).toBeVisible();
    expect(screen.getByText(response)).not.toBeVisible();
    press("x");
    expect(onScoreChange).toHaveBeenCalledTimes(1);
    expect(client.endGame).not.toHaveBeenCalled();
    press(" ");
    expect(screen.getByText(response)).toBeVisible();
    press("x");
    press("z");
    press(" ");
    await advance(2000);
    expect(onScoreChange).toHaveBeenCalledTimes(2);
    expect(client.endGame).toHaveBeenCalledExactlyOnceWith({ Red: 100, Blue: score });
});

it("publishes the selected clue before the buzzer without rendering the response", () => {
    const { board, controller, client } = startFinal({}, {}, {}, false);
    const category = controller.gameData.rounds[0].categories[0];
    const clue = { ...category.clues[0], clue: "Synthetic clue", question: "Hidden response", isDailyDouble: false };
    controller.scoreboard = { onClueShown: vi.fn() } as unknown as typeof controller.scoreboard;
    act(() => board.showClue(category, clue));
    expect(client.showClue).toHaveBeenCalledWith(expect.objectContaining({ clue: clue.clue, question: clue.question }));
    expect(client.activateBuzzer).not.toHaveBeenCalled();
    expect(screen.queryByText(clue.question)).toBeNull();
    act(() => controller.activateBuzzer());
    expect(client.showClue).toHaveBeenCalledBefore(client.activateBuzzer);
    expect(client.clearClue).not.toHaveBeenCalled();
    act(() => {
        board.showBoard();
    });
    expect(client.clearClue).toHaveBeenCalledOnce();
});

it("publishes a Daily Double only after a valid wager and never activates the buzzer", () => {
    const { board, controller, client } = startFinal({}, {}, {}, false);
    const category = controller.gameData.rounds[0].categories[0];
    const clue = { ...category.clues[0], isDailyDouble: true, question: "Private response" };
    controller.scoreboard = {
        onClueShown: vi.fn(),
        onSetDailyDoubleWager: vi.fn(),
    } as unknown as typeof controller.scoreboard;
    act(() => board.setState({ jeopardyBoardView: JeopardyBoardView.Board }));
    act(() => board.showClue(category, clue));
    expect(client.dailyDoublePhase).toHaveBeenCalledExactlyOnceWith("", false);
    const input = screen.getByLabelText("Daily Double wager");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(client.showClue).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "0" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(client.dailyDoublePhase).toHaveBeenLastCalledWith("", true);
    expect(client.dailyDoublePhase.mock.invocationCallOrder[1]).toBeLessThan(
        client.showClue.mock.invocationCallOrder[0]
    );
    expect(client.showClue).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ question: clue.question }));
    expect(client.activateBuzzer).not.toHaveBeenCalled();
    expect(screen.queryByText(clue.question)).toBeNull();
});

it("waits for the private Final reveal before advancing and keeps the response off the board", async () => {
    const { board, controller, client } = startFinal({}, {}, {}, false);
    const clue = controller.gameData.finalJeffpardyCategory.clues[0];
    clue.question = "Private response";
    controller.scoreboard = { onShowFinalJeffpardyClue: vi.fn() } as unknown as typeof controller.scoreboard;
    expect(client.revealFinalClue).not.toHaveBeenCalled();
    await act(async () => {
        const reveal = board.showFinalJeffpardyClue();
        await board.showFinalJeffpardyClue();
        await reveal;
    });
    expect(client.revealFinalClue).toHaveBeenCalledExactlyOnceWith(clue);
    expect(client.revealFinalClue).toHaveBeenCalledBefore(vi.mocked(controller.scoreboard.onShowFinalJeffpardyClue));
    expect(client.activateBuzzer).not.toHaveBeenCalled();
    expect(screen.queryByText(clue.question)).toBeNull();
    expect(board.state.jeopardyBoardView).toBe(JeopardyBoardView.FinalClue);
});

it("deducts 600 only once and waits for Space before ending Final", async () => {
    const { client, onScoreChange } = startFinal(
        { Blue: { name: "Blue", score: 1000, players: [player] } },
        { p1: 600 },
        answer
    );
    await advance(31000);
    press(" ");
    press(" ");
    press("x");
    press("x");
    press("z");
    expect(onScoreChange).toHaveBeenCalledTimes(1);
    expect(client.broadcastScores).toHaveBeenCalledExactlyOnceWith({ Blue: 400 });
    await advance(3000);
    expect(client.endGame).not.toHaveBeenCalled();
    press(" ");
    await advance(1);
    expect(client.endGame).toHaveBeenCalledExactlyOnceWith({ Blue: 400 });
});

it("keeps a wager and response when the player reconnects before judging", async () => {
    const { client } = startFinal(
        { Blue: { name: "Blue", score: 1000, players: [{ ...player, playerId: "ada", connectionId: "new-socket" }] } },
        { "player:ada": 600 },
        { "player:ada": answer.p1 }
    );
    await advance(31000);
    press(" ");
    press(" ");
    expect(screen.getByText(answer.p1.answer)).toBeVisible();
    press("x");
    expect(client.broadcastScores).toHaveBeenCalledExactlyOnceWith({ Blue: 400 });
});

it("closes buzzing at the deadline, cues once and waits 750 ms before revealing", async () => {
    const { board, controller } = startFinal({}, {}, {}, false);
    const onBuzzerTimeout = vi.fn();
    const onAssignBuzzedInUser = vi.fn();
    controller.scoreboard = { onBuzzerTimeout, onAssignBuzzedInUser } as unknown as typeof controller.scoreboard;
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => {
        expect(controller.buzzerActive).toBe(false);
        return Promise.resolve();
    });
    controller.activateBuzzer();
    await advance(4999);
    expect(controller.buzzerActive).toBe(true);
    expect(play).not.toHaveBeenCalled();
    await advance(1);
    board.onTimerFire();
    controller.assignBuzzedInUser(player, []);
    expect(onAssignBuzzedInUser).not.toHaveBeenCalled();
    expect(play).toHaveBeenCalledOnce();
    await advance(749);
    expect(onBuzzerTimeout).not.toHaveBeenCalled();
    await advance(1);
    expect(onBuzzerTimeout).toHaveBeenCalledOnce();
});

it("cancels the cue for a winner just before expiry", async () => {
    const { controller } = startFinal({}, {}, {}, false);
    const onAssignBuzzedInUser = vi.fn();
    controller.scoreboard = { onAssignBuzzedInUser } as unknown as typeof controller.scoreboard;
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    controller.activateBuzzer();
    await advance(4999);
    controller.assignBuzzedInUser(player, []);
    await advance(1000);
    expect(onAssignBuzzedInUser).toHaveBeenCalledOnce();
    expect(play).not.toHaveBeenCalled();
});

it("rejects a late winner even when the expiry callback is still queued", () => {
    const { controller, board } = startFinal({}, {}, {}, false);
    const onAssignBuzzedInUser = vi.fn();
    controller.scoreboard = { onAssignBuzzedInUser } as unknown as typeof controller.scoreboard;
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    controller.activateBuzzer();
    vi.spyOn(performance, "now").mockReturnValue(performance.now() + 5001);
    controller.assignBuzzedInUser(player, []);
    expect(onAssignBuzzedInUser).not.toHaveBeenCalled();
    act(() => board.onTimerFire());
    expect(play).toHaveBeenCalledOnce();
    expect(board.state.timerPercentageRemaining).toBe(0);
});

it("catches up after a delayed tick without shortening the last second", async () => {
    const { controller, board } = startFinal({}, {}, {}, false);
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    const now = performance.now.bind(performance);
    controller.activateBuzzer();
    // Simulate a busy frame that delays the first callback by 350 ms.
    vi.spyOn(performance, "now").mockImplementation(() => now() + 350);
    await advance(250);
    expect(board.state.timerPercentageRemaining).toBeCloseTo(0.88);
    await advance(4399);
    expect(play).not.toHaveBeenCalled();
    await advance(1);
    expect(play).toHaveBeenCalledOnce();
});
