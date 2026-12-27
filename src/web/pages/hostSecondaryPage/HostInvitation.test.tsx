// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { hostInvitation } from "../../utilities/HostInvitation";

const start = vi.fn();
vi.mock("@microsoft/signalr", () => ({ HubConnectionBuilder: start }));

afterEach(() => {
    document.getElementById("main")?.remove();
    vi.unstubAllGlobals();
    vi.resetModules();
});

async function openInvitation(path: string, userAgent: string, maxTouchPoints = 5) {
    vi.stubGlobal("navigator", { userAgent, maxTouchPoints });
    window.history.replaceState(null, "", path);
    await act(async () => {
        await import("./HostSecondaryPage");
    });
}

it("offers only private actions and stays disconnected until the host chooses", async () => {
    await openInvitation("/hostSecondary?join#GAME01SECRET", "iPhone");
    const links = screen.getAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual(["Open in app", "Open in browser"]);
    expect(links[0]).toHaveAttribute("href", window.location.origin + "/OpenHost#GAME01SECRET");
    expect(links[1]).toHaveAttribute("href", "/hostSecondary#GAME01SECRET");
    for (const link of links) {
        expect(link).toHaveAttribute("rel", "noreferrer");
        expect(link).not.toHaveAttribute("target");
        expect(link).not.toHaveAttribute("ping");
    }
    expect(document.body.textContent).not.toContain("SECRET");
    expect(start).not.toHaveBeenCalled();
});

it.each(["iPhone", "iPad", "Macintosh"])("offers a credential-free scanner link on touch %s", async (device) => {
    const activate = vi.fn((event: MouseEvent) => event.preventDefault());
    document.addEventListener("click", activate, { once: true });
    await openInvitation("/OpenHost#GAME01SECRET", device);
    const scanner = screen.getByRole("link", { name: "Open host scanner" });
    expect(scanner).toHaveAttribute("href", "jeffpardy://host");
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(2);
    for (const link of links) {
        expect(link).toHaveAttribute("rel", "noreferrer");
        expect(link).not.toHaveAttribute("target");
        expect(link).not.toHaveAttribute("ping");
    }
    expect(screen.getByText(/in Jeffpardy and scan the private host QR code again/)).toBeVisible();
    expect(screen.getByRole("link", { name: "Open in browser" })).toHaveAttribute(
        "href",
        "/hostSecondary#GAME01SECRET"
    );
    expect(document.body.textContent).not.toContain("SECRET");
    expect(start).not.toHaveBeenCalled();
    expect(activate).not.toHaveBeenCalled();
    fireEvent.click(scanner);
    expect(activate).toHaveBeenCalledOnce();
});

it.each([
    ["Android", 5],
    ["Macintosh", 0],
] as const)("keeps the fallback browser-only on %s", async (device, touches) => {
    await openInvitation("/OpenHost#GAME01SECRET", device, touches);
    expect(screen.getByRole("link")).toHaveAttribute("href", "/hostSecondary#GAME01SECRET");
    expect(start).not.toHaveBeenCalled();
});

it("keeps a missed app handoff private and disconnected until browser selection", async () => {
    await openInvitation("/OpenHost#GAME01SECRET", "Android");
    const { PrivateHost } = await import("./HostSecondaryPage");
    const url = new URL("https://jeffpardy.azurewebsites.net/OpenHost#GAME01SECRET");
    const { container } = render(<PrivateHost url={url} />);
    const link = within(container).getByRole("link", { name: "Open in browser" });
    expect(within(container).getAllByRole("link")).toHaveLength(1);
    expect(link).toHaveAttribute("href", "/hostSecondary#GAME01SECRET");
    expect(link).toHaveAttribute("rel", "noreferrer");
    expect(link).not.toHaveAttribute("ping");
    expect(container.textContent).not.toContain("SECRET");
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

it("keeps legacy URLs direct and preserves the private browser fallback", () => {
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
