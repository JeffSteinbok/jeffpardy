// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

const primary = "https://jeffpardy.net";
const legacy = "https://jeffpardy.azurewebsites.net";

// Only production games share a backend. Keep local and preview games on their own origin.
export function invitationOrigin(origin: string) {
    return origin === legacy ? primary : origin;
}

// Safari normally keeps same-domain links in the browser. Switch associated
// domains only for an explicit app handoff, never for the shared QR itself.
export function appOrigin(origin: string) {
    return origin === primary ? legacy : origin === legacy ? primary : origin;
}
