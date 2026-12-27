// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { act, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

const connection = {
    start: vi.fn().mockResolvedValue(undefined),
    invoke: vi.fn().mockResolvedValue(undefined),
    on: vi.fn(),
    onreconnecting: vi.fn(),
    onreconnected: vi.fn(),
};

vi.mock("@microsoft/signalr", () => ({
    HubConnectionBuilder: class {
        withUrl = vi.fn().mockReturnThis();
        withAutomaticReconnect = vi.fn().mockReturnThis();
        build = () => connection;
    },
}));

it("clears the private display and rejoins as host for active clue replay", async () => {
    window.history.replaceState(null, "", "/hostSecondary#GAME01SECRET");
    await act(async () => {
        await import("./HostSecondaryPage");
    });
    const events = Object.fromEntries(connection.on.mock.calls);
    const clue = { clue: "Synthetic clue", question: "Private response" };
    act(() => events.startRound({ id: 0, categories: [] }));
    act(() => events.showClue(clue));
    expect(screen.getByText(clue.question)).toBeTruthy();
    act(() => events.clearClue());
    expect(screen.queryByText(clue.question)).toBeNull();
    expect(screen.queryByText(clue.clue)).toBeNull();

    act(() => events.showClue(clue));
    act(() => connection.onreconnecting.mock.calls[0][0]());
    expect(screen.queryByText(clue.question)).toBeNull();
    await act(async () => connection.onreconnected.mock.calls[0][0]());
    expect(connection.invoke).toHaveBeenCalledTimes(2);
    expect(connection.invoke).toHaveBeenLastCalledWith("connectHost", "GAME01", "SECRET");
    act(() => events.showClue(clue));
    expect(screen.getByText(clue.question)).toBeTruthy();
});
