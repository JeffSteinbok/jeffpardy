// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { describe, it, expect, vi, afterEach } from "vitest";
import { render, fireEvent } from "@testing-library/react";
import * as React from "react";
import { TeamDictionary } from "../../Types";

vi.mock("qrcode.react", () => ({
    QRCodeCanvas: (props: { value: string }) => <div data-testid="qrcode" data-value={props.value} />,
}));

const mockLoad = vi.fn();
const MockAudio = vi.fn(function () {
    this.load = mockLoad;
});
vi.stubGlobal("Audio", MockAudio);

import type { JeffpardyHostController } from "./JeffpardyHostController";
import { HostLobby } from "./HostLobby";

function makeTeams(): TeamDictionary {
    return {
        Alpha: {
            name: "Alpha",
            score: 0,
            players: [{ name: "Alice", team: "Alpha", connectionId: "c1" }],
        },
    };
}

describe("HostLobby", () => {
    afterEach(() => {
        vi.restoreAllMocks();
        MockAudio.mockClear();
        mockLoad.mockClear();
    });

    it("renders the game code text", () => {
        const { container } = render(
            <HostLobby teams={makeTeams()} gameCode="ABC123" onStartGame={vi.fn()} onBack={vi.fn()} />
        );
        const codeEl = container.querySelector(".gameCode");
        expect(codeEl).toBeInTheDocument();
        expect(codeEl!.textContent).toContain("ABC123");
    });

    it("offers a single join QR with the room code and no host credentials", () => {
        const { getByRole, getAllByTestId } = render(
            <HostLobby teams={makeTeams()} gameCode="XYZ789" onStartGame={vi.fn()} onBack={vi.fn()} />
        );
        const url = window.location.origin + "/Player#XYZ789";
        expect(getByRole("link", { name: "Join this game" })).toHaveAttribute("href", url);
        expect(getAllByTestId("qrcode")).toHaveLength(1);
        expect(getAllByTestId("qrcode")[0]).toHaveAttribute("data-value", url);
    });

    it("keeps history on authorized hosts and leaves lobby events active beneath the dialog", async () => {
        const fetchMock = vi
            .spyOn(globalThis, "fetch")
            .mockImplementation(async (path) =>
                Response.json(String(path).endsWith("Enabled") ? { enabled: true } : [])
            );
        const controller = {
            roomAuthorized: false,
            hasStoredAccessCode: () => true,
            getAccessCodeHeaders: () => ({}),
        } as unknown as JeffpardyHostController;
        const props = { controller, teams: {}, gameCode: "DEMO42", onStartGame: vi.fn(), onBack: vi.fn() };
        const view = render(<HostLobby {...props} />);
        expect(fetchMock).not.toHaveBeenCalled();
        controller.roomAuthorized = true;
        view.rerender(<HostLobby {...props} />);
        const history = await view.findByRole("button", { name: "View Room History" });
        fireEvent.keyDown(history, { key: "Enter" });
        fireEvent.click(history);
        await view.findByText("No completed games saved yet.");
        view.rerender(<HostLobby {...props} teams={makeTeams()} />);
        expect(view.getByRole("dialog")).not.toHaveTextContent("DEMO42");
        expect(view.getByRole("dialog").querySelector("canvas")).toBeNull();
        fireEvent.keyDown(view.getByRole("dialog"), { key: "Enter" });
        expect(props.onStartGame).not.toHaveBeenCalled();
        fireEvent.click(view.getByText("Close"));
        expect(view.getByText("Alice")).toBeInTheDocument();
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("renders a Start Game button", () => {
        const { container } = render(
            <HostLobby teams={makeTeams()} gameCode="CODE" onStartGame={vi.fn()} onBack={vi.fn()} />
        );
        const button = container.querySelector("button:not(.backButton)");
        expect(button).toBeInTheDocument();
        expect(button!.textContent).toBe("Start Game");
    });

    it("clicking Start Game calls onStartGame callback", () => {
        const onStartGame = vi.fn();
        const { container } = render(
            <HostLobby teams={makeTeams()} gameCode="CODE" onStartGame={onStartGame} onBack={vi.fn()} />
        );
        const button = container.querySelector("button:not(.backButton)")!;
        fireEvent.click(button);
        expect(onStartGame).toHaveBeenCalledTimes(1);
    });

    it("renders PlayerList with teams prop", () => {
        const { container } = render(
            <HostLobby teams={makeTeams()} gameCode="CODE" onStartGame={vi.fn()} onBack={vi.fn()} />
        );
        const playerListBox = container.querySelector(".playerListBox");
        expect(playerListBox).toBeInTheDocument();
        expect(playerListBox!.querySelector(".playerList")).toBeInTheDocument();
    });

    it("renders Attribution component", () => {
        const { container } = render(
            <HostLobby teams={makeTeams()} gameCode="CODE" onStartGame={vi.fn()} onBack={vi.fn()} />
        );
        expect(container.querySelector(".attribution")).toBeInTheDocument();
    });

    it("warms gameplay images and sounds on lobby entry", () => {
        render(<HostLobby teams={makeTeams()} gameCode="CODE" onStartGame={vi.fn()} onBack={vi.fn()} />);
        expect(document.querySelectorAll('link[rel="prefetch"][as="image"]')).toHaveLength(5);
        expect(MockAudio).toHaveBeenCalledWith("/sounds/times-up.wav");
        expect(MockAudio).toHaveBeenCalledTimes(5);
        expect(mockLoad).toHaveBeenCalledTimes(5);
    });
});
