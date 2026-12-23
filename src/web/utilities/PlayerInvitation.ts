// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

// Razor and the iOS scanner accept either case. Apple's case-sensitive association
// matches only /player, so a Camera scan of /Player reaches the web chooser first.
export const playerInvitation = (gameCode: string) => window.location.origin + "/Player#" + gameCode;

export function iosInvitation(
    url: URL,
    { userAgent, maxTouchPoints }: Pick<Navigator, "userAgent" | "maxTouchPoints">
) {
    const ios = /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
    if (!ios || url.pathname !== "/Player" || !/^#[a-z0-9]{6}$/i.test(url.hash)) return null;

    // Same-domain links normally stay in Safari. Both production domains are
    // associated with the app. An unhandled link opens the ordinary web player.
    const gameCode = url.hash.slice(1);
    const domain = url.hostname === "jeffpardy.net" ? "jeffpardy.azurewebsites.net" : "jeffpardy.net";
    return { gameCode, appUrl: "https://" + domain + "/player#" + gameCode };
}
