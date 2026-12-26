// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { HostCategoryVoting } from "./HostCategoryVoting";
import type { JeffpardyHostController } from "./JeffpardyHostController";
import type { IGameRound } from "./Types";
import { PlayerCategoryVoting } from "../playerPage/PlayerCategoryVoting";
import type { HubConnection } from "@microsoft/signalr";

const options = ["Prepared", "Random"].map((name, index) => {
    const titles = Array.from({ length: 6 }, (_, i) => `${name} ${i}`);
    return { id: String(index), titles, title: titles.join(" • ") };
});
const round = {
    id: 1,
    categories: options[0].titles.map((title) => ({ title, clues: [] })),
} as unknown as IGameRound;

function connection(poll: object | null) {
    return {
        on: vi.fn(),
        off: vi.fn(),
        invoke: vi.fn(async (method: string) => {
            if (method === "GetCategoryPoll") return { version: 1, poll };
            if (method === "ConfirmCategoryPoll") return { winners: round.categories };
            if (method === "CastCategoryBallot")
                return { status: "accepted", state: { poll: { acceptedOptionId: "1" } } };
        }),
    };
}

function host(roomAuthorized: boolean, poll: object | null = null) {
    const hubConnection = connection(poll);
    const controller = {
        roomAuthorized,
        gameData: {},
        airDates: { from: "1990-01-01", to: "" },
        allowPreviouslyPlayed: true,
        hasStoredAccessCode: () => false,
        hostSignalRClient: { hubConnection, categoryVotingRejoined: new EventTarget() },
    } as unknown as JeffpardyHostController;
    const onStartRound = vi.fn();
    const onWinners = vi.fn();
    render(
        <HostCategoryVoting
            controller={controller}
            round={round}
            gameCode="GAME"
            onStartRound={onStartRound}
            setRoundBlocked={vi.fn()}
            onWinners={onWinners}
        />
    );
    return { controller, invoke: hubConnection.invoke, onStartRound, onWinners };
}

it("keeps public category voting separate from the authorized board vote", async () => {
    const { invoke } = host(false);
    expect(await screen.findByText("Set up category vote")).toBeEnabled();
    expect(screen.queryByText("Start vote")).toBeNull();
    expect(invoke).toHaveBeenCalledTimes(1);
});

it("falls back to normal Start when no board vote is available", async () => {
    const { controller, onStartRound, invoke } = host(true);
    expect(await screen.findByRole("status")).toBeVisible();
    const start = await screen.findByText("Start");
    await act(async () => {
        for (let i = 0; i < 3; ++i)
            controller.hostSignalRClient.categoryVotingRejoined.dispatchEvent(new Event("rejoined"));
    });
    fireEvent.click(start);
    expect(onStartRound).toHaveBeenCalledOnce();
    expect(screen.getByRole("status")).toHaveTextContent("unavailable");
    expect(invoke.mock.calls.filter(([method]) => method === "OpenRoundPoll")).toHaveLength(1);
});

it("explains a short Super draw while keeping the prepared round playable", async () => {
    const { invoke, onStartRound } = host(true);
    const original = invoke.getMockImplementation();
    invoke.mockImplementation(async (method) => {
        if (method === "OpenRoundPoll")
            throw new Error("HubException: Fewer than six eligible Super categories match the air dates.");
        return original(method);
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("Fewer than six");
    fireEvent.click(await screen.findByText("Start"));
    expect(onStartRound).toHaveBeenCalledOnce();
});

it("sends only the prepared six categories and lets the server draw the alternative", async () => {
    const { invoke } = host(true);
    expect(screen.queryByText("Start vote")).toBeNull();
    await waitFor(() =>
        expect(invoke).toHaveBeenCalledWith("OpenRoundPoll", "GAME", 1, {
            prepared: round.categories,
            finalArchiveId: undefined,
            from: "1990-01-01",
            to: undefined,
            allowPreviouslyPlayed: true,
        })
    );
});

it("names the Super Jeffpardy board in the open host vote", async () => {
    const { invoke } = host(true, {
        id: "poll",
        status: "open",
        remainingMilliseconds: 20000,
        winnerSlots: 1,
        options,
    });
    expect(await screen.findByRole("heading", { name: "Choose a Super Jeffpardy board" })).toBeVisible();
    expect(invoke.mock.calls.map(([method]) => method)).toEqual(["GetCategoryPoll"]);
});

it("locks confirmation to the most popular board", async () => {
    const { invoke, onWinners } = host(true, { id: "poll", status: "closed", counts: [1, 3], winnerSlots: 1, options });
    expect(await screen.findByText("Winning board")).toBeVisible();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByText("Board 1")).toBeNull();
    expect(screen.getByText("Board 2")).toBeVisible();
    expect(screen.queryByText(/votes?\b/i)).toBeNull();
    fireEvent.click(screen.getByText("Confirm board"));
    await waitFor(() => expect(onWinners).toHaveBeenCalledOnce());
    expect(invoke).toHaveBeenCalledWith("ConfirmCategoryPoll", "GAME", 1, "poll", ["1"]);
});

it.each([
    [0, 0],
    [2, 2],
])("explains the host choice for a %i–%i result", async (a, b) => {
    const { invoke, onWinners } = host(true, { id: "poll", status: "closed", counts: [a, b], winnerSlots: 1, options });
    const confirm = await screen.findByText("Confirm board");
    const hint = a === 0 ? "Choose a board to continue." : "Choose a board to break the tie.";
    expect(screen.getByRole("heading", { name: a === 0 ? "No votes received" : "Tie" })).toBeVisible();
    expect(screen.getByText(hint)).toBeVisible();
    expect(confirm).toHaveAccessibleDescription(hint);
    expect(confirm).toBeDisabled();
    fireEvent.click(confirm);
    expect(invoke.mock.calls.some(([method]) => method === "ConfirmCategoryPoll")).toBe(false);
    expect(screen.getAllByRole("radio")[1]).toHaveAccessibleDescription(hint);
    fireEvent.click(screen.getAllByRole("radio")[1]);
    expect(confirm).toBeEnabled();
    expect(confirm).toHaveAccessibleDescription("Confirm your choice to continue.");
    fireEvent.click(screen.getAllByRole("radio")[0]);
    fireEvent.click(confirm);
    await waitFor(() => expect(onWinners).toHaveBeenCalledWith(round.categories));
    expect(invoke).toHaveBeenCalledWith("ConfirmCategoryPoll", "GAME", 1, "poll", ["0"]);
});

it("shows both sets of titles and submits one board ID through v1", async () => {
    const hub = connection({ id: "poll", status: "open", canVote: true, remainingMilliseconds: 20000, options });
    render(
        <PlayerCategoryVoting connection={hub as unknown as HubConnection} gameCode="GAME">
            Buzzer
        </PlayerCategoryVoting>
    );
    const choices = await screen.findAllByRole("radio");
    expect(screen.getByRole("heading", { name: "Choose a Super Jeffpardy board" })).toBeVisible();
    expect(choices).toHaveLength(2);
    for (const option of options) for (const title of option.titles) expect(screen.getByText(title)).toBeVisible();
    expect(screen.getByText("Choose one full board to enable Vote.")).toBeVisible();
    expect(screen.getByText("Vote")).toBeDisabled();
    fireEvent.click(choices[1]);
    expect(screen.getByText("Vote")).toBeEnabled();
    fireEvent.click(screen.getByText("Vote"));
    expect(await screen.findByRole("status")).toHaveTextContent("Board 2");
    expect(hub.invoke).toHaveBeenCalledWith("CastCategoryBallot", "GAME", 1, "poll", "1");
});
