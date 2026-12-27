// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { afterEach, describe, expect, it, vi } from "vitest";
import type * as signalR from "@microsoft/signalr";
import type { IPlayerPageState } from "./PlayerPage";

const handlers = new Map<string, (...args: unknown[]) => void>();
const mockInvoke = vi.fn();
const mockConnection = {
    connectionId: "test-socket",
    start: vi.fn().mockResolvedValue(undefined),
    stop: vi.fn().mockResolvedValue(undefined),
    invoke: mockInvoke,
    on: vi.fn((eventName: string, handler: (...args: unknown[]) => void) => {
        handlers.set(eventName, handler);
    }),
    onclose: vi.fn(),
};

vi.mock("@microsoft/signalr", () => ({
    HubConnectionBuilder: class {
        withUrl = vi.fn().mockReturnThis();
        withAutomaticReconnect = vi.fn().mockReturnThis();
        build = vi.fn(() => mockConnection);
    },
}));

import { PlayerPage } from "./PlayerPage";

describe("PlayerPage", () => {
    afterEach(() => {
        handlers.clear();
        vi.clearAllMocks();
    });

    it("uses the private slot acknowledgement for winner feedback and supports older servers", () => {
        const page = new PlayerPage({});
        const hubConnection = mockConnection as unknown as signalR.HubConnection;
        page.state = { ...page.state, hubConnection, team: "Blue", name: "Sam" };
        page.setState = ((update: Partial<IPlayerPageState>) => {
            page.state = { ...page.state, ...update };
        }) as typeof page.setState;
        page.registerHubHandlers(hubConnection);
        const winner = { team: "Blue", name: "Sam", connectionId: "test-socket", playerId: "other" };
        handlers.get("assignWinner")(winner, 100);
        expect(page.state.isWinner).toBe(true);
        handlers.get("resetBuzzer")();
        handlers.get("playerRegistered")("own");
        handlers.get("assignWinner")(winner, 100);
        expect(page.state.isWinner).toBe(false);
        handlers.get("resetBuzzer")();
        handlers.get("assignWinner")({ ...winner, playerId: "own", connectionId: "new" }, 100);
        expect(page.state.isWinner).toBe(true);
    });

    it("requires an actual lobby roster even after the hub completes the call", async () => {
        const page = new PlayerPage({});
        const hubConnection = mockConnection as unknown as signalR.HubConnection;
        page.state = { ...page.state, hubConnection };
        page.setState = ((update: Partial<IPlayerPageState>, callback?: () => void) => {
            page.state = { ...page.state, ...update };
            callback?.();
        }) as typeof page.setState;
        page.registerHubHandlers(hubConnection);
        page.gameCodeTemp = "ABC123";
        mockInvoke.mockResolvedValueOnce(undefined);
        page.setGameCode();
        await Promise.resolve();
        expect(page.state.joinError).toContain("No game found");
        expect(page.state.gameCode).toBe("");
        expect(page.state.registeredConnection).toBeNull();
    });

    it("rejects a completed registration when the roster only includes another socket", async () => {
        const page = new PlayerPage({});
        const hubConnection = mockConnection as unknown as signalR.HubConnection;
        page.state = { ...page.state, hubConnection, gameCode: "ABC123" };
        page.teamTemp = "Blue";
        page.nameTemp = "Guest";
        page.getPlayerId = vi.fn().mockReturnValue("slot");
        page.setState = ((update: Partial<IPlayerPageState>, callback?: () => void) => {
            page.state = { ...page.state, ...update };
            callback?.();
        }) as typeof page.setState;
        page.registerHubHandlers(hubConnection);
        mockInvoke.mockImplementationOnce(async () => {
            handlers.get("updateUsers")?.({ Blue: { players: [{ connectionId: "other" }] } });
        });
        page.registerPlayer();
        await Promise.resolve();
        expect(page.state.joinError).toContain("No game found");
        expect(page.state.registeredConnection).toBeNull();
        expect(page.state.registering).toBe(false);
    });

    it("keeps the server-synchronized Final Jeffpardy screen after registration completes", async () => {
        const page = new PlayerPage({});
        const hubConnection = mockConnection as unknown as signalR.HubConnection;
        page.state = {
            ...page.state,
            gameCode: "GAME1",
            hubConnection,
        };
        page.nameTemp = "Alice";
        page.teamTemp = "TeamA";
        page.getPlayerId = vi.fn().mockReturnValue("player-alice");
        page.setState = ((update: Partial<IPlayerPageState>, callback?: () => void) => {
            page.state = { ...page.state, ...update };
            callback?.();
        }) as typeof page.setState;
        page.registerHubHandlers(hubConnection);

        let synchronizedPageState: IPlayerPageState["playerPageState"] = page.state.playerPageState;
        mockInvoke.mockImplementation(() => {
            handlers.get("updateUsers")?.({ TeamA: { players: [{ connectionId: "test-socket" }] } });
            handlers.get("startFinalJeffpardy")?.({ TeamA: 1200 });
            synchronizedPageState = page.state.playerPageState;
            return Promise.resolve();
        });

        page.registerPlayer();
        await Promise.resolve();

        expect(mockInvoke).toHaveBeenCalledWith("connectPlayer", "GAME1", "TeamA", "Alice", "player-alice");
        expect(page.state.playerPageState).toBe(synchronizedPageState);
        expect(page.state.finalJeffpardyMaxWager).toBe(1200);
    });

    it("blocks buzzing through both Daily Double phases and clears guidance on dismissal", () => {
        const page = new PlayerPage({});
        const hubConnection = mockConnection as unknown as signalR.HubConnection;
        page.state = { ...page.state, hubConnection, registeredConnection: hubConnection, buzzerActive: true };
        page.setState = ((update: Partial<IPlayerPageState>) => {
            page.state = { ...page.state, ...update };
        }) as typeof page.setState;
        page.registerHubHandlers(hubConnection);
        for (const answering of [false, true]) {
            handlers.get("dailyDoublePhase")?.("Blue", answering);
            expect(page.state.dailyDouble).toEqual({ team: "Blue", answering });
            expect(page.state.buzzerActive).toBe(false);
            page.buzzIn();
            expect(page.state.buzzerEarlyClickLock).toBe(false);
            expect(mockInvoke).not.toHaveBeenCalled();
        }
        handlers.get("dailyDoublePhase")?.(null, false);
        expect(page.state.dailyDouble).toBeUndefined();
    });

    it("automatically submits a zero wager when a late player's team has no score", async () => {
        const page = new PlayerPage({});
        const hubConnection = mockConnection as unknown as signalR.HubConnection;
        page.state = {
            ...page.state,
            gameCode: "GAME1",
            hubConnection,
            name: "Bob",
            team: "New Team",
        };
        page.getPlayerId = vi.fn().mockReturnValue("player-bob");
        page.setState = ((update: Partial<IPlayerPageState>, callback?: () => void) => {
            page.state = { ...page.state, ...update };
            callback?.();
        }) as typeof page.setState;
        page.registerHubHandlers(hubConnection);
        mockInvoke.mockResolvedValue(undefined);

        handlers.get("startFinalJeffpardy")?.({ TeamA: 1200 });
        await Promise.resolve();

        expect(page.state.finalJeffpardyMaxWager).toBe(0);
        expect(page.state.finalJeffpardyWager).toBe(0);
        expect(page.state.finalJeffpardyWagerEnabled).toBe(false);
        expect(mockInvoke).toHaveBeenCalledWith("submitWager", "GAME1", 0, "player-bob");
        expect(page.state.finalJeffpardyAnswerEnabled).toBe(false);
        handlers.get("showFinalJeffpardyClue")?.();
        expect(page.state.finalJeffpardyAnswerEnabled).toBe(true);
        page.finalJeffpardyAnswerTemp = "Paris";
        page.submitFinalJeffpardyAnswer();
        handlers.get("showFinalJeffpardyClue")?.();
        expect(page.state.finalJeffpardyAnswerEnabled).toBe(false);
        expect(page.state.finalJeffpardyAnswer).toBe("Paris");
    });
});
