// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { afterEach, expect, it, vi } from "vitest";
import { hostInvitation, hostQrUrl } from "./HostInvitation";
import { iosInvitation, playerInvitation } from "./PlayerInvitation";

afterEach(() => vi.unstubAllGlobals());

const primary = "https://jeffpardy.net";
const legacy = "https://jeffpardy.azurewebsites.net";
const local = "http://localhost:5173";
const preview = "https://preview.example";
const phone = { userAgent: "iPhone", maxTouchPoints: 5 };

it.each([
    [primary, primary, legacy],
    [legacy, primary, legacy],
    [local, local, local],
    [preview, preview, preview],
])("shares canonical invitations and keeps browser actions local from %s", (origin, shared, app) => {
    vi.stubGlobal("location", new URL(origin));
    const direct = origin + "/hostSecondary#DEMO42FAKE42";
    expect(hostInvitation(new URL(direct))).toEqual({ mode: "direct" });
    const host = hostQrUrl(direct);
    expect(host).toBe(shared + "/hostSecondary?join#DEMO42FAKE42");
    expect(hostInvitation(new URL(host))).toEqual({
        mode: "choose",
        browserUrl: "/hostSecondary#DEMO42FAKE42",
        appUrl: app + "/OpenHost#DEMO42FAKE42",
    });
    const player = playerInvitation("DEMO42");
    expect(player).toBe(shared + "/Player#DEMO42");
    expect(iosInvitation(new URL(player), phone)?.appUrl).toBe(app + "/player#DEMO42");
});
