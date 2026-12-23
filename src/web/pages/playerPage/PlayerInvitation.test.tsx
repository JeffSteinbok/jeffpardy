// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { fireEvent, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { iosInvitation } from "../../utilities/PlayerInvitation";
import { JoinChoice } from "./JoinChoice";
import { PlayerRegistration } from "./PlayerRegistration";

const qr = new URL("https://jeffpardy.net/Player#DEMO42");
const phone = { userAgent: "iPhone", maxTouchPoints: 5 };

it.each(["iPhone", "iPad", "Macintosh"])("offers explicit choices on %s with touch", (userAgent) => {
    const invitation = iosInvitation(qr, { userAgent, maxTouchPoints: 5 });
    const { getByRole } = render(<JoinChoice {...invitation} />);
    expect(getByRole("link", { name: "Play in browser" })).toHaveAttribute("href", "/player#DEMO42");
    expect(getByRole("link", { name: "Open in app" })).toHaveAttribute(
        "href",
        "https://jeffpardy.azurewebsites.net/player#DEMO42"
    );
    expect(getByRole("link", { name: /TestFlight/ })).toHaveAttribute(
        "href",
        "https://testflight.apple.com/join/bakcPktu"
    );
    expect(iosInvitation(new URL(invitation.appUrl), phone)).toBeNull();
});

it("keeps old links, web fallback, other platforms and invalid codes out of the chooser", () => {
    expect(iosInvitation(qr, { userAgent: "Android", maxTouchPoints: 5 })).toBeNull();
    expect(iosInvitation(qr, { userAgent: "Macintosh", maxTouchPoints: 0 })).toBeNull();
    for (const path of ["/player#DEMO42", "/Player", "/Player#DEMO42FAKE42", "/Player#DEMO!!"]) {
        expect(iosInvitation(new URL(path, qr), phone)).toBeNull();
    }
    expect(iosInvitation(new URL("https://jeffpardy.azurewebsites.net/Player#DEMO42"), phone)?.appUrl).toBe(
        "https://jeffpardy.net/player#DEMO42"
    );
});

it("supports empty rosters, saved players and returning to guest entry", () => {
    const props = {
        teams: [],
        team: "Blue",
        name: "Sky",
        roster: [],
        selectedId: "",
        onSelect: vi.fn(),
        onName: vi.fn(),
        onTeam: vi.fn(),
        onSubmit: vi.fn(),
    };
    const { getByLabelText, queryByLabelText, rerender, getByRole } = render(<PlayerRegistration {...props} />);
    expect(queryByLabelText("Play as")).toBeNull();
    expect(getByLabelText("Player name")).toHaveValue("Sky");
    const roster = [{ id: "r1", name: "River" }];
    rerender(<PlayerRegistration {...props} roster={roster} />);
    fireEvent.change(getByLabelText("Play as"), { target: { value: "r1" } });
    expect(props.onSelect).toHaveBeenCalledWith("r1");
    rerender(<PlayerRegistration {...props} roster={roster} selectedId="r1" />);
    expect(queryByLabelText("Guest name")).toBeNull();
    fireEvent.click(getByRole("button", { name: "Start" }));
    expect(props.onSubmit).toHaveBeenCalledOnce();
    rerender(<PlayerRegistration {...props} roster={roster} />);
    expect(getByLabelText("Guest name")).toHaveValue("Sky");
});
