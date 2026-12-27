// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { appOrigin, invitationOrigin } from "./InvitationOrigin";

/** Keep the existing scanner path and fragment. Only external QR scans need a choice. */
export function hostQrUrl(direct: string) {
    const url = new URL(direct);
    return invitationOrigin(url.origin) + "/hostSecondary?join" + url.hash;
}

export function hostInvitation(url: URL) {
    if (!/^#[A-Za-z0-9]{12}$/.test(url.hash)) return null;
    const browserUrl = "/hostSecondary" + url.hash;
    if (url.pathname === "/OpenHost" && !url.search) return { mode: "fallback" as const, browserUrl };
    if (url.pathname.toLowerCase() !== "/hostsecondary") return null;
    if (!url.search || /^\?debugMode=[a-f0-9]+$/i.test(url.search)) return { mode: "direct" as const };
    if (url.search !== "?join") return null;

    return { mode: "choose" as const, browserUrl, appUrl: appOrigin(url.origin) + "/OpenHost" + url.hash };
}
