// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { act, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { hostInvitation } from "../../utilities/HostInvitation";

const start = vi.fn();
vi.mock("@microsoft/signalr", () => ({ HubConnectionBuilder: start }));

it("offers only private actions and stays disconnected until the host chooses", async () => {
    window.history.replaceState(null, "", "/hostSecondary?join#GAME01SECRET");
    await act(async () => {
        await import("./HostSecondaryPage");
    });
    const links = screen.getAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual(["Open in app", "Open in browser"]);
    expect(links[0]).toHaveAttribute("href", window.location.origin + "/OpenHost#GAME01SECRET");
    expect(links[1]).toHaveAttribute("href", "/hostSecondary#GAME01SECRET");
    expect(links[0]).toHaveAttribute("rel", "noreferrer");
    expect(document.body.textContent).not.toContain("SECRET");
    expect(start).not.toHaveBeenCalled();
});

it.each([
    ["jeffpardy.net", "jeffpardy.azurewebsites.net"],
    ["jeffpardy.azurewebsites.net", "jeffpardy.net"],
])("hands off from %s only to the other associated origin", (from, to) => {
    expect(hostInvitation(new URL("https://" + from + "/hostSecondary?join#GAME01SECRET"))).toEqual({
        mode: "choose",
        appUrl: "https://" + to + "/OpenHost#GAME01SECRET",
        browserUrl: "/hostSecondary#GAME01SECRET",
    });
});

it("offers a browser-only fallback and keeps legacy URLs direct", () => {
    const url = (path: string) => new URL("https://jeffpardy.net/" + path + "#GAME01SECRET");
    expect(hostInvitation(url("OpenHost"))).toEqual({ mode: "fallback", browserUrl: "/hostSecondary#GAME01SECRET" });
    expect(hostInvitation(url("HostSecondary"))).toEqual({ mode: "direct" });
});

it.each([
    "hostSecondary?join",
    "hostSecondary#short",
    "hostSecondary?join#GAME01SECRET!",
    "hostSecondary#GAME01SEC/ET",
    "OpenHost?join#GAME01SECRET",
    "player#GAME01SECRET",
])("rejects %s", (path) => {
    expect(hostInvitation(new URL("https://jeffpardy.net/" + path))).toBeNull();
});
