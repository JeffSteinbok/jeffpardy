// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { describe, it, expect, vi, afterEach } from "vitest";
import { render, fireEvent, waitFor, within } from "@testing-library/react";
import * as React from "react";
import { TeamFixupDialog } from "./TeamFixupDialog";
import { TeamDictionary } from "../../../Types";
import { JeffpardyHostController } from "../JeffpardyHostController";

vi.mock("react-dom/client", async (importOriginal) => {
    const actual = await importOriginal<typeof import("react-dom/client")>();
    return {
        ...actual,
        createRoot: vi.fn(() => ({ render: vi.fn(), unmount: vi.fn() })),
    };
});

afterEach(() => {
    vi.restoreAllMocks();
});

function makeTeams(): TeamDictionary {
    return {
        Alpha: { name: "Alpha", score: 100, players: [] },
        Beta: { name: "Beta", score: 200, players: [] },
    };
}

function makeMockController(): JeffpardyHostController {
    return {
        controllingTeamChange: vi.fn(),
    } as unknown as JeffpardyHostController;
}

describe("TeamFixupDialog", () => {
    it("confirms a unique slot independently of score edits and reconnects", async () => {
        const teams = makeTeams();
        teams.Alpha.players = [
            { team: "Alpha", name: "Sam", seat: 1, playerId: "one", connectionId: "a", saved: true },
            { team: "Alpha", name: "Sam", seat: 2, playerId: "two", connectionId: "b", connected: false },
        ];
        const removePlayer = vi.fn().mockResolvedValue(undefined);
        const controller = Object.assign(makeMockController(), { hostSignalRClient: { removePlayer } });
        const props = {
            teams,
            controllingTeam: teams.Alpha,
            jeffpardyHostController: controller,
            onControllingUserClear: vi.fn(),
            onClose: vi.fn(),
        };
        const view = render(<TeamFixupDialog {...props} />);
        expect(view.getByText("Saved · Connected")).toBeVisible();
        expect(view.getByText("Guest · Disconnected")).toBeVisible();
        fireEvent.change(view.getByLabelText("Score for Alpha"), { target: { value: "300" } });
        fireEvent.click(view.getByRole("button", { name: "Remove Sam #2 from Alpha" }));
        expect(removePlayer).not.toHaveBeenCalled();
        teams.Alpha.players[1] = { ...teams.Alpha.players[1], connectionId: "new", connected: true };
        view.rerender(<TeamFixupDialog {...props} />);
        const confirm = within(view.getByRole("dialog", { name: /Remove player/ }));
        fireEvent.click(confirm.getByRole("button", { name: "Remove" }));
        await waitFor(() => expect(view.queryByText("Remove player?")).toBeNull());
        expect(removePlayer).toHaveBeenCalledWith("two");
        expect(teams.Alpha.score).toBe(100);
        expect(view.getByLabelText("Score for Alpha")).toHaveValue("300");
    });

    it("renders team names sorted", () => {
        const teams = makeTeams();
        const { baseElement } = render(
            <TeamFixupDialog
                teams={teams}
                controllingTeam={teams["Alpha"]}
                jeffpardyHostController={makeMockController()}
                onControllingUserClear={vi.fn()}
                onClose={vi.fn()}
            />
        );

        const names = baseElement.querySelectorAll(".teamFixupName");
        expect(names.length).toBe(2);
        expect(names[0].textContent).toBe("Alpha");
        expect(names[1].textContent).toBe("Beta");
    });

    it("renders score inputs with current scores", () => {
        const teams = makeTeams();
        const { baseElement } = render(
            <TeamFixupDialog
                teams={teams}
                controllingTeam={teams["Alpha"]}
                jeffpardyHostController={makeMockController()}
                onControllingUserClear={vi.fn()}
                onClose={vi.fn()}
            />
        );

        const scoreInputs = baseElement.querySelectorAll(".teamFixupScore") as NodeListOf<HTMLInputElement>;
        expect(scoreInputs.length).toBe(2);
        expect(scoreInputs[0].defaultValue).toBe("100");
        expect(scoreInputs[1].defaultValue).toBe("200");
    });

    it("calls onClose when Cancel button is clicked", () => {
        const onClose = vi.fn();
        const { baseElement } = render(
            <TeamFixupDialog
                teams={makeTeams()}
                controllingTeam={null}
                jeffpardyHostController={makeMockController()}
                onControllingUserClear={vi.fn()}
                onClose={onClose}
            />
        );

        const buttons = baseElement.querySelectorAll("button");
        const cancelButton = Array.from(buttons).find((b) => b.textContent === "Cancel");
        fireEvent.click(cancelButton);
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("calls onClose when OK button is clicked", () => {
        const onClose = vi.fn();
        const { baseElement } = render(
            <TeamFixupDialog
                teams={makeTeams()}
                controllingTeam={null}
                jeffpardyHostController={makeMockController()}
                onControllingUserClear={vi.fn()}
                onClose={onClose}
            />
        );

        const buttons = baseElement.querySelectorAll("button");
        const okButton = Array.from(buttons).find((b) => b.textContent === "OK");
        fireEvent.click(okButton);
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("renders the dialog title", () => {
        render(
            <TeamFixupDialog
                teams={makeTeams()}
                controllingTeam={null}
                jeffpardyHostController={makeMockController()}
                onControllingUserClear={vi.fn()}
                onClose={vi.fn()}
            />
        );

        expect(document.body.textContent).toContain("Adjust Control");
        expect(document.body.textContent).toContain("Scores");
    });

    it("updates the team score and notifies onScoresChanged only after OK", () => {
        const teams = makeTeams();
        const onScoresChanged = vi.fn();
        const { baseElement } = render(
            <TeamFixupDialog
                teams={teams}
                controllingTeam={teams["Alpha"]}
                jeffpardyHostController={makeMockController()}
                onControllingUserClear={vi.fn()}
                onScoresChanged={onScoresChanged}
                onClose={vi.fn()}
            />
        );

        const scoreInputs = baseElement.querySelectorAll(".teamFixupScore") as NodeListOf<HTMLInputElement>;
        fireEvent.change(scoreInputs[0], { target: { value: "550" } });

        expect(teams.Alpha.score).toBe(100);
        expect(onScoresChanged).not.toHaveBeenCalled();
        fireEvent.click(Array.from(baseElement.querySelectorAll("button")).find((b) => b.textContent === "OK"));
        expect(teams["Alpha"].score).toBe(550);
        expect(onScoresChanged).toHaveBeenCalledTimes(1);
    });

    it("ignores non-numeric score input without changing the score", () => {
        const teams = makeTeams();
        const onScoresChanged = vi.fn();
        const { baseElement } = render(
            <TeamFixupDialog
                teams={teams}
                controllingTeam={teams["Alpha"]}
                jeffpardyHostController={makeMockController()}
                onControllingUserClear={vi.fn()}
                onScoresChanged={onScoresChanged}
                onClose={vi.fn()}
            />
        );

        const scoreInputs = baseElement.querySelectorAll(".teamFixupScore") as NodeListOf<HTMLInputElement>;
        fireEvent.change(scoreInputs[0], { target: { value: "abc" } });

        fireEvent.click(Array.from(baseElement.querySelectorAll("button")).find((b) => b.textContent === "OK"));
        expect(baseElement.querySelector("[role=alert]")).toBeVisible();
        expect(teams["Alpha"].score).toBe(100);
        expect(onScoresChanged).not.toHaveBeenCalled();
    });

    it("keeps both team control and every intermediate score private until confirmation", () => {
        const teams = makeTeams(),
            controller = makeMockController(),
            changed = vi.fn(),
            clear = vi.fn();
        const { getByRole, getByLabelText } = render(
            <TeamFixupDialog
                teams={teams}
                controllingTeam={teams.Alpha}
                jeffpardyHostController={controller}
                onControllingUserClear={clear}
                onScoresChanged={changed}
                onClose={vi.fn()}
            />
        );
        fireEvent.click(getByLabelText("Select Beta as controlling team"));
        for (const value of ["1", "10", "100", "1000"])
            fireEvent.change(getByLabelText("Score for Alpha"), { target: { value } });
        fireEvent.click(getByRole("button", { name: "Cancel" }));
        expect(changed).not.toHaveBeenCalled();
        expect(clear).not.toHaveBeenCalled();
        expect(teams.Alpha.score).toBe(100);
    });
});
