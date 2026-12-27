// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { appOrigin, invitationOrigin } from "./InvitationOrigin";
import { isIos } from "./isIos";

// Razor and the iOS scanner accept either case. Apple's case-sensitive association
// matches only /player, so a Camera scan of /Player reaches the web chooser first.
export const playerInvitation = (gameCode: string) => invitationOrigin(window.location.origin) + "/Player#" + gameCode;

export function iosInvitation(url: URL, device: Pick<Navigator, "userAgent" | "maxTouchPoints">) {
    if (!isIos(device) || url.pathname !== "/Player" || !/^#[a-z0-9]{6}$/i.test(url.hash)) return null;

    const gameCode = url.hash.slice(1);
    return { gameCode, appUrl: appOrigin(url.origin) + "/player#" + gameCode };
}
