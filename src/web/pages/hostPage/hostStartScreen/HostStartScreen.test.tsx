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

it("shows loading until category requests finish and offers recovery only on failure", () => {
    const { props, controller } = setup();
    vi.spyOn(controller, "validateAccessCode").mockImplementation((_, valid) => valid());
    let fail: () => void;
    vi.spyOn(controller, "loadGameData").mockImplementation((onError) => {
        fail = onError;
    });
    render(<HostStartScreen {...props} gameData={null} />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading categories");
    expect(screen.queryByText(/Back to custom/)).toBeNull();
    act(() => fail());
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
    expect(await screen.findByRole("switch")).not.toBeChecked();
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
