// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

/** Keep the existing scanner path and fragment. Only external QR scans need a choice. */
export function hostQrUrl(direct: string) {
    const url = new URL(direct);
    url.search = "join";
    return url.href;
}

export function hostInvitation(url: URL) {
    if (!/^#[A-Za-z0-9]{12}$/.test(url.hash)) return null;
    const browserUrl = "/hostSecondary" + url.hash;
    if (url.pathname === "/OpenHost" && !url.search) return { mode: "fallback" as const, browserUrl };
    if (url.pathname.toLowerCase() !== "/hostsecondary") return null;
    if (!url.search || /^\?debugMode=[a-f0-9]+$/i.test(url.search)) return { mode: "direct" as const };
    if (url.search !== "?join") return null;

    // Same-domain links stay in Safari. Only switch between the two associated
    // origins. Local games and previews must never send credentials off-site.
    const primary = "https://jeffpardy.net";
    const legacy = "https://jeffpardy.azurewebsites.net";
    const origin = url.origin === primary ? legacy : url.origin === legacy ? primary : url.origin;
    return { mode: "choose" as const, browserUrl, appUrl: origin + "/OpenHost" + url.hash };
}
