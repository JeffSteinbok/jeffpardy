// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Debug } from "../../../utilities/Debug";
import { JeffpardyHostController } from "../JeffpardyHostController";
import { hostInvitation } from "../../../utilities/HostInvitation";
import { HostWindowQrDialog } from "../scoreboard/HostWindowQrDialog";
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
vi.mock("qrcode.react", () => ({
    QRCodeCanvas: ({ value }: { value: string }) => <canvas data-testid="privateQr" data-value={value} />,
}));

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
    expect(document.querySelectorAll("li[aria-busy=true] .categoryDate")).toHaveLength(13);
    expect(screen.queryByTestId("privateQr")).toBeNull();
    await act(async () => reject(new Error("No categories")));
    expect(screen.getByRole("button", { name: "Retry loading categories" })).toHaveClass("primaryAction");
    fireEvent.click(screen.getByText("Retry loading categories"));
    expect(controller.loadGameData).toHaveBeenCalledTimes(2);
});

it("defaults on, registers the opt-out, and retains it only for this game", async () => {
    const { props, controller, request } = setup();
    const view = render(<HostStartScreen {...props} />);
    const toggle = await screen.findByRole("switch", { name: "Save stats" });
    expect(toggle).toBeChecked();
    const categories = view.container.querySelector(".categoryListContainer");
    expect(categories.nextElementSibling).toContainElement(toggle);
    expect(screen.getByRole("button", { name: "Game tools" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Enter Game Lobby" })).toHaveClass("primaryAction");
    fireEvent.click(toggle);
    expect(toggle).not.toBeChecked();
    expect(toggle).toHaveAccessibleDescription(/without recording stats/);
    await act(async () => fireEvent.click(screen.getByText("Enter Game Lobby")));
    expect(JSON.parse(String(request.mock.calls.at(-1)[1].body))).toMatchObject({ saveStats: false });
    expect(controller.historyId).toBe("room");
    expect(controller.roomAuthorized).toBe(true);
    controller.recordAnswer(null, "Blue", true);
    expect(controller.hostSignalRClient.recordAnswer).not.toHaveBeenCalled();
    view.unmount();
    render(<HostStartScreen {...props} />);
    expect(await screen.findByRole("switch", { name: "Save stats" })).not.toBeChecked();
    expect(new JeffpardyHostController("FRESH1", "FAKE43").saveStats).toBe(true);
});

it("keeps recording controls hidden when the service is disabled", async () => {
    const { props, controller, request } = setup(false);
    await act(async () => {
        render(<HostStartScreen {...props} />);
    });
    const vote = screen.getByRole("switch", { name: "Board voting" });
    expect(screen.queryByRole("button", { name: /About Board voting/ })).toBeNull();
    act(() => vote.focus());
    expect(screen.getByRole("tooltip")).toHaveTextContent("20 seconds");
    fireEvent.keyDown(vote, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(vote).not.toBeChecked();
    fireEvent.click(vote);
    expect(controller.voteOnSuperBoard).toBe(true);
    expect(controller.saveStats).toBe(true);
    expect(controller.allowPreviouslyPlayed).toBe(false);
    expect(screen.queryByRole("switch", { name: "Save stats" })).toBeNull();
    await controller.registerRoomGame();
    expect(request.mock.calls.at(-1)[0]).toBe("/api/RoomHistory/Register");
    expect(controller.historyId).toBeNull();
    expect(controller.roomAuthorized).toBe(true);
});

it("keeps repeats independent and rerolls immediately on one click", async () => {
    const { props, controller } = setup();
    const redraw = vi.spyOn(controller, "loadGameData").mockResolvedValue(undefined);

    render(<HostStartScreen {...props} />);
    const reuse = await screen.findByRole("switch", { name: "Allow repeats" });
    expect(reuse).not.toBeChecked();
    fireEvent.click(reuse);
    expect(reuse).toBeChecked();
    expect(controller.saveStats).toBe(true);
    expect(redraw).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Reroll all" })));
    expect(screen.queryByRole("dialog")).toBeNull();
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
    const reuse = await screen.findByRole("switch", { name: "Allow repeats" });
    expect(controller.randomCategoryQuery(false)).toBe("");
    fireEvent.click(reuse);
    controller.airDates = { from: "1995-05-10", to: "2001-02-03" };
    const expected = "?allowPreviouslyPlayed=true&from=1995-05-10&to=2001-02-03&exclude=round%2F1&exclude=final%2F2";
    let resolve: (result: Response) => void;
    const pending = new Promise<Response>((done) => {
        resolve = done;
    });
    request.mockReturnValueOnce(pending);
    const replace = screen.getByRole("button", { name: /Reroll category: A very long final/ });
    fireEvent.click(replace);
    expect(document.querySelectorAll("li[aria-busy=true]")).toHaveLength(1);
    expect(replace.closest("li")).toHaveAttribute("aria-busy", "true");
    fireEvent.click(replace);
    expect(screen.getByRole("status")).toHaveTextContent("Rerolling category");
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
    expect(request.mock.calls.at(-1)[0]).toBe(
        "/api/Categories/GameData?allowPreviouslyPlayed=true&from=1995-05-10&to=2001-02-03"
    );
    fireEvent.click(screen.getByRole("button", { name: /View category: A very long final/ }));
    expect(
        await screen.findByRole("heading", { name: controller.gameData.finalJeffpardyCategory.title })
    ).toBeVisible();
});

it("offers a choice via QR but opens the host window directly", async () => {
    const { props } = setup();
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    render(<HostStartScreen {...props} />);
    await screen.findByRole("switch", { name: "Save stats" });
    expect(screen.getByTestId("privateQr")).toHaveAttribute(
        "data-value",
        window.location.origin + "/hostSecondary?join#DEMO42FAKE42"
    );
    expect(screen.getByText(/Host only · Do not share/)).toBeVisible();
    expect(screen.getByRole("link", { name: "Jeffpardy for iOS" })).toBeVisible();
    expect(screen.getByText(/Scan with Camera/)).toHaveTextContent(/choose app or browser.*pair directly/);
    fireEvent.click(screen.getByText("Launch Host Window"));
    expect(open).toHaveBeenCalledWith(
        window.location.origin + "/hostSecondary#DEMO42FAKE42",
        "Jeffpardy Host Secondary Window",
        "width=600,height=600"
    );
});

it("keeps setup and gameplay QR destinations identical when the pairing changes", async () => {
    const { props } = setup();
    const view = render(<HostStartScreen {...props} />);
    await screen.findByRole("switch", { name: "Save stats" });
    for (const [gameCode, hostCode] of [
        ["DEMO42", "FAKE42"],
        ["SECOND", "NEW123"],
    ]) {
        view.rerender(<HostStartScreen {...props} gameCode={gameCode} hostCode={hostCode} />);
        const setupUrl = screen.getByTestId("privateQr").getAttribute("data-value");
        const fragment = "#" + gameCode + hostCode;
        const direct = window.location.origin + "/hostSecondary" + fragment;
        const dialog = render(<HostWindowQrDialog hostSecondaryWindowUri={direct} onClose={vi.fn()} />);
        fireEvent.click(screen.getByText("Reveal private QR"));
        expect(screen.getAllByTestId("privateQr").map((qr) => qr.getAttribute("data-value"))).toEqual([
            setupUrl,
            setupUrl,
        ]);
        expect(setupUrl).toBe(window.location.origin + "/hostSecondary?join" + fragment);
        expect(hostInvitation(new URL(setupUrl))).toEqual({
            mode: "choose",
            browserUrl: "/hostSecondary" + fragment,
            appUrl: window.location.origin + "/OpenHost" + fragment,
        });
        expect(document.body.textContent).not.toContain(hostCode);
        dialog.unmount();
    }
});

it("offers creation tools before loading and only shows print for an existing game", () => {
    const { props, controller } = setup();
    controller.accessCode = null;
    const view = render(<HostStartScreen {...props} gameData={null} />);
    expect(screen.getByRole("button", { name: "Load Categories" })).toHaveClass("primaryAction");
    expect(screen.queryByText("Game tools")).toBeNull();
    expect(
        screen.getAllByRole("button", { name: /Edit Game|Create Game|Use Excel/ }).map((item) => item.textContent)
    ).toEqual(["Edit Game Data JSON", "Create Game With AI", "Use Excel Template"]);
    view.unmount();
    render(<HostStartScreen {...props} />);
    fireEvent.click(screen.getByText("Game tools"));
    expect(screen.getByRole("menuitem", { name: "Printable Answer Key" })).toBeInTheDocument();
});

it("opens full custom titles and dates without exposing archive actions", () => {
    const { props, controller } = setup();
    controller.accessCode = null;
    const category = props.gameData.finalJeffpardyCategory;
    category.title = "Extra long title ".repeat(12).trim();
    category.airDate = "2024-07-10T12:00:00";
    render(<HostStartScreen {...props} />);
    expect(screen.queryByRole("button", { name: /Reroll/ })).toBeNull();
    expect(screen.getByText("07/10/2024")).toBeVisible();
    fireEvent.click(screen.getByText(category.title));
    expect(screen.getByRole("heading", { name: category.title })).toBeInTheDocument();
    expect(screen.getByText("Air date 07/10/2024")).toBeInTheDocument();
    expect(screen.queryByText("Category Picker")).toBeNull();
});

it("keeps unaffected rows visible while redrawing a round and restores dates after failure", async () => {
    const { props, controller } = setup();
    const first = props.gameData.rounds[0];
    const final = props.gameData.finalJeffpardyCategory;
    final.title = "A specific synthetic Final";
    final.airDate = "2024-01-01T00:00:00Z";

    let reject: () => void;
    vi.spyOn(controller, "updateRound").mockReturnValue(
        new Promise<void>((_, fail) => {
            reject = fail;
        })
    );
    render(<HostStartScreen {...props} />);
    await screen.findByRole("switch", { name: "Save stats" });
    const reroll = screen.getByRole("button", { name: "Reroll round: " + first.name });
    reroll.focus();
    fireEvent.click(reroll);
    expect(document.querySelectorAll("li[aria-busy=true]")).toHaveLength(first.categories.length);
    expect(screen.getByText("01/01/2024")).toBeVisible();
    expect(screen.getByText(final.title)).toBeVisible();
    await act(async () => reject());
    expect(screen.getByRole("dialog")).toHaveTextContent("Reroll failed");
    fireEvent.click(screen.getByText("Close"));
    expect(document.querySelectorAll("li[aria-busy=true]")).toHaveLength(0);
    expect(reroll).toHaveFocus();
});

it("keeps saved boards out of guest setup and its tools", () => {
    const { props, controller } = setup();
    controller.accessCode = null;
    render(<HostStartScreen {...props} />);
    expect(screen.queryByText("Save Game")).toBeNull();
    fireEvent.click(screen.getByText("Game tools"));
    expect(screen.queryByText("Load saved game")).toBeNull();
});

it("clears the picker immediately on room change and cancels stale responses", async () => {
    const { props, controller } = setup(false);
    const fetcher = vi.fn(async (url: string) =>
        url.endsWith("Enabled")
            ? Response.json({ enabled: false })
            : Response.json([{ id: "id", title: "Old room", savedAt: "2026-01-01T00:00:00Z" }])
    );
    vi.stubGlobal("fetch", fetcher);
    const view = render(<HostStartScreen {...props} />);
    fireEvent.click(screen.getByText("Game tools"));
    fireEvent.click(screen.getByText("Load saved game"));
    expect(await screen.findByText("Old room")).toBeInTheDocument();
    fetcher.mockResolvedValueOnce(Response.json([]));
    controller.accessCode = "second";
    view.rerender(<HostStartScreen {...props} />);
    expect(screen.queryByText("Old room")).toBeNull();
    expect(await screen.findByText(/No games saved/)).toBeVisible();
});

it("saves prepared values and Daily Doubles without identifiers or live state", async () => {
    const { props, controller } = setup(false);
    const game = props.gameData;
    Object.assign(game, { teams: { private: true }, hostCode: "not-saved" });
    const clue = game.rounds[0].categories[0].clues[0];
    Object.assign(clue, { value: 750, isDailyDouble: true, isAsked: true });
    controller.saveStats = false;
    const fetcher = vi.fn(async (_url: string, _options?: RequestInit) => Response.json({ enabled: false }));
    vi.stubGlobal("fetch", fetcher);
    render(<HostStartScreen {...props} />);
    fireEvent.click(screen.getByText("Save Game"));
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();
    const input = screen.getByRole("textbox", { name: /Game name/ });
    fireEvent.change(input, { target: { value: "  " } });
    expect(save).toBeDisabled();
    fireEvent.change(input, { target: { value: "  Friday  " } });
    await act(async () => fireEvent.click(save));
    const [, request] = fetcher.mock.calls.find(([url]) => url === "/api/PreparedGames");
    const body = String(request.body);
    expect(body).not.toMatch(/hostCode|gameCode|teams|players|isAsked/);
    expect(JSON.parse(body).board.rounds[0].categories[0].clues[0]).toMatchObject({ value: 750, isDailyDouble: true });
    expect(JSON.parse(body).title).toBe("Friday");
    expect(request.headers).toMatchObject({
        "X-Access-Code": "synthetic",
        "X-Host-Code": "FAKE42",
        "X-Game-Code": "DEMO42",
    });
});

it("applies air dates only on the next draw, supports open ends, and keeps failed boards", async () => {
    const { props, controller, request } = setup();
    controller.gameData = props.gameData;
    render(<HostStartScreen {...props} />);
    await screen.findByRole("switch", { name: "Save stats" });
    const button = (name: string | RegExp) => screen.getByRole("button", { name });
    const open = () => fireEvent.click(button(/Air dates/));
    open();
    fireEvent.click(button("2000s"));
    expect(screen.getByLabelText("From")).toHaveValue("2000-01-01");
    expect(screen.getByLabelText("To")).toHaveValue("2009-12-31");
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "1999-01-01" } });
    expect(button("Apply dates")).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("on or after");
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "" } });
    fireEvent.click(button("Apply dates"));
    await screen.findByRole("button", { name: /Air dates · From 01\/01\/2000/ });
    expect(controller.randomCategoryQuery(false)).toBe("?from=2000-01-01");
    expect(request.mock.calls.some(([url]) => url.includes("Categories/"))).toBe(false);
    open();
    fireEvent.click(button("Clear"));
    fireEvent.click(button("Cancel"));
    await screen.findByRole("button", { name: /Air dates · From/ });
    request.mockResolvedValueOnce(new Response(null, { status: 409 }));
    fireEvent.click(button("Reroll all"));
    expect(await screen.findByText(/Not enough eligible categories/)).toHaveTextContent("unchanged");
    expect(request.mock.calls.at(-1)[0]).toBe("/api/Categories/GameData?from=2000-01-01");
    expect(controller.gameData).toBe(props.gameData);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await screen.findByRole("button", { name: /Air dates · From/ });
    open();
    fireEvent.click(button("Clear"));
    fireEvent.click(button("Apply dates"));
    await screen.findByRole("button", { name: /Air dates · Any time/ });
    expect(controller.randomCategoryQuery(false)).toBe("");
});
