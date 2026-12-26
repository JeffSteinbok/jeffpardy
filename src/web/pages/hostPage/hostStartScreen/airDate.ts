// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

const dateFormat = new Intl.DateTimeFormat("en-US", {
    month: "2-digit",
    day: "2-digit",
    year: "numeric",
    timeZone: "UTC",
});

// Archive air dates are calendar days, even when serialized with a midnight timestamp.
export function formatAirDate(value?: string) {
    if (typeof value !== "string" || !value) return "";
    const day = new Date(value.split("T")[0]);
    return Number.isNaN(day.getTime()) ? "" : dateFormat.format(day);
}
