// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Debug } from "../../../utilities/Debug";
import { JeffpardyHostController } from "../JeffpardyHostController";
import { HostStartScreen } from "./HostStartScreen";

vi.mock("../HostPage", () => ({}));
vi.mock("../HostSignalRClient", () => ({
    HostSignalRClient: class {
        recordAnswer = vi.fn();
    },
}));
vi.mock("@microsoft/applicationinsights-web", () => ({
    ApplicationInsights: class {
        loadAppInsights() {}
        trackPageView() {}
        trackEvent() {}
    },
}));
vi.mock("qrcode.react", () => ({ QRCodeCanvas: () => null }));

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

function setup(enabled = true) {
    const controller = new JeffpardyHostController("DEMO42", "FAKE42");
    controller.accessCode = "synthetic";
    const request = vi.fn(async (path: string, init?: RequestInit) =>
        Response.json(
            path.endsWith("Enabled")
                ? { enabled }
                : {
                      id: enabled ? "room" : null,
                      roomAuthorized: true,
                      saveStats: enabled && JSON.parse(String(init.body)).saveStats,
                  }
        )
    );
    vi.stubGlobal("fetch", request);
    const props = {
        gameCode: "DEMO42",
        hostCode: "FAKE42",
        teams: {},
        gameData: Debug.generateGameData(),
        jeffpardyHostController: controller,
        onModifyGameData: vi.fn(),
        onEnterLobby: () => controller.registerRoomGame(),
    };
    return { props, controller, request };
}

it("shows loading until category requests finish and offers recovery only on failure", async () => {
    const { props, controller } = setup();
    vi.spyOn(controller, "validateAccessCode").mockImplementation((_, valid) => valid());
    let reject: (reason: Error) => void;
    const request = new Promise<void>((_, fail) => {
        reject = fail;
    });
    vi.spyOn(controller, "loadGameData").mockReturnValueOnce(request).mockResolvedValue(undefined);
    render(<HostStartScreen {...props} gameData={null} />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading categories");
    expect(screen.queryByText(/Back to custom/)).toBeNull();
    expect(document.querySelectorAll(".categoryTitle")).toHaveLength(13);
    await act(async () => reject(new Error("No categories")));
    fireEvent.click(screen.getByText("Retry loading categories"));
    expect(controller.loadGameData).toHaveBeenCalledTimes(2);
});

it("defaults on, registers the opt-out, and retains it only for this game", async () => {
    const { props, controller, request } = setup();
    const view = render(<HostStartScreen {...props} />);
    const toggle = await screen.findByRole("switch", { name: "Save game stats" });
    expect(toggle).toBeChecked();
    const categories = view.container.querySelector(".categoryListContainer");
    expect(categories.nextElementSibling).toContainElement(toggle);
    expect(categories.nextElementSibling.nextElementSibling).toHaveClass("customize");
    fireEvent.click(toggle);
    expect(toggle).not.toBeChecked();
    expect(screen.getByText(/won’t be saved/)).toBeVisible();
    await act(async () => fireEvent.click(screen.getByText("Enter Game Lobby")));
    expect(JSON.parse(String(request.mock.calls.at(-1)[1].body))).toMatchObject({ saveStats: false });
    expect(controller.historyId).toBe("room");
    expect(controller.roomAuthorized).toBe(true);
    controller.recordAnswer(null, "Blue", true);
    expect(controller.hostSignalRClient.recordAnswer).not.toHaveBeenCalled();
    view.unmount();
    render(<HostStartScreen {...props} />);
    expect(await screen.findByRole("switch", { name: "Save game stats" })).not.toBeChecked();
    expect(new JeffpardyHostController("FRESH1", "FAKE43").saveStats).toBe(true);
});

it("keeps recording controls hidden when the service is disabled", async () => {
    const { props, controller, request } = setup(false);
    await act(async () => {
        render(<HostStartScreen {...props} />);
    });
    expect(screen.queryByRole("switch")).toBeNull();
    await controller.registerRoomGame();
    expect(request.mock.calls.at(-1)[0]).toBe("/api/RoomHistory/Register");
    expect(controller.historyId).toBeNull();
    expect(controller.roomAuthorized).toBe(true);
});

it("keeps redraw opt-in independent and does not replace manual categories on toggle or cancellation", async () => {
    const { props, controller } = setup();
    const redraw = vi.spyOn(controller, "loadGameData").mockResolvedValue(undefined);
    vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    render(<HostStartScreen {...props} />);
    const reuse = await screen.findByRole("switch", { name: "Allow previously played categories" });
    expect(reuse).not.toBeChecked();
    fireEvent.click(reuse);
    expect(reuse).toBeChecked();
    expect(controller.saveStats).toBe(true);
    fireEvent.click(screen.getByText("Redraw all categories"));
    expect(redraw).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByText("Redraw all categories")));
    expect(redraw).toHaveBeenCalledTimes(1);
    expect(controller.allowPreviouslyPlayed).toBe(true);
});

it("passes reuse to all random draws, preserves current exclusions and blocks duplicate rerolls", async () => {
    const { props, controller, request } = setup();
    controller.gameData = props.gameData;
    controller.gameData.rounds[0].categories[0].archiveId = "round/1";
    controller.gameData.finalJeffpardyCategory.archiveId = "final/2";
    controller.gameData.finalJeffpardyCategory.title = "A very long final name ".repeat(6).trim();
    vi.spyOn(controller, "onGameDataLoaded").mockImplementation(() => {});
    render(<HostStartScreen {...props} />);
    const reuse = await screen.findByRole("switch", { name: "Allow previously played categories" });
    expect(controller.randomCategoryQuery(false)).toBe("");
    fireEvent.click(reuse);
    const expected = "?allowPreviouslyPlayed=true&exclude=round%2F1&exclude=final%2F2";
    let resolve: (result: Response) => void;
    const pending = new Promise<Response>((done) => {
        resolve = done;
    });
    request.mockReturnValueOnce(pending);
    const replace = screen.getByRole("button", { name: /Replace category: A very long final/ });
    fireEvent.click(replace);
    fireEvent.click(replace);
    expect(screen.getByRole("status")).toHaveTextContent("Loading categories");
    expect(request.mock.calls.filter(([path]) => path.includes("RandomCategory")).map(([path]) => path)).toEqual([
        "/api/Categories/RandomCategory/2" + expected,
    ]);
    await act(async () => resolve(Response.json(controller.gameData.finalJeffpardyCategory)));
    expect(screen.queryByRole("status")).toBeNull();
    request.mockResolvedValueOnce(Response.json(controller.gameData.rounds[0]));
    await controller.updateRound(controller.gameData.rounds[0]);
    expect(request.mock.calls.at(-1)[0]).toBe("/api/Categories/RandomRound/0" + expected);
    request.mockResolvedValueOnce(Response.json(controller.gameData));
    await controller.loadGameData();
    expect(request.mock.calls.at(-1)[0]).toBe("/api/Categories/GameData?allowPreviouslyPlayed=true");
    fireEvent.click(screen.getByRole("button", { name: /View category: A very long final/ }));
    expect(
        await screen.findByRole("heading", { name: controller.gameData.finalJeffpardyCategory.title })
    ).toBeVisible();
});
