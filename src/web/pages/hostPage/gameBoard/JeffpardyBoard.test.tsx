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

const flags = vi.hoisted(() => ({ playerViewEnabled: false }));
vi.mock("../../../utilities/playerView", () => flags);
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
        categoryVotingRejoined = new EventTarget();
        hubConnection = { invoke: vi.fn().mockResolvedValue(undefined) };
        endFinalJeffpardy = vi.fn();
        endGame = vi.fn().mockResolvedValue(undefined);
        broadcastScores = vi.fn();
        recordAnswer = vi.fn();
    },
}));

afterEach(() => {
    flags.playerViewEnabled = false;
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

function startFinal(
    teams: TeamDictionary,
    wagers: FinalJeffpardyWagerDictionary = {},
    answers: FinalJeffpardyAnswerDictionary = {}
) {
    vi.stubGlobal(
        "ResizeObserver",
        class {
            observe() {}
            disconnect() {}
        }
    );
    vi.useFakeTimers();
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
    act(() => board.setState({ jeopardyBoardView: JeopardyBoardView.FinalClue }));
    act(() => board.startFinalJeffpardyTimer());
    return { board, client: vi.mocked(controller.hostSignalRClient), setViewMode, onScoreChange };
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
    await advance(2000);
    expect(onScoreChange).toHaveBeenCalledTimes(2);
    expect(client.endGame).toHaveBeenCalledExactlyOnceWith({ Red: 100, Blue: score });
});

it("sends the Final clock once, without publishing private submissions or timer ticks", async () => {
    flags.playerViewEnabled = true;
    const { client } = startFinal({}, { alice: 312 }, { alice: { answer: "private answer", responseTime: 31 } });
    const invoke = vi.mocked(client.hubConnection.invoke);
    expect(invoke).toHaveBeenCalledWith("PresentMedia", "game", "finalJeopardy");
    expect(invoke).toHaveBeenLastCalledWith(
        "PresentBoard",
        undefined,
        expect.objectContaining({ phase: "FinalClue", remainingMs: 31000 })
    );
    expect(JSON.stringify(invoke.mock.calls)).not.toContain("private answer");
    invoke.mockClear();
    await advance(12500);
    expect(invoke).not.toHaveBeenCalled();
});
