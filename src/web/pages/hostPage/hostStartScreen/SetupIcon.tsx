// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

const paths = {
    reroll: "M21 10a9 9 0 0 0-15-5L3 8m0-6v6h6m-6 6a9 9 0 0 0 15 5l3-3m0 6v-6h-6",
    search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6",
    tools: "M3 7h4m4 0h10M3 17h10m4 0h4M7 4h4v6H7zM13 14h4v6h-4z",
    lock: "M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3",
    external: "M14 3h7v7m0-7L10 14m0-10H4v16h16v-6",
    down: "m6 9 6 6 6-6",
    back: "M21 12H3m8-8-8 8 8 8",
};

export function SetupIcon({ name }: { name: keyof typeof paths }) {
    return (
        <svg
            aria-hidden="true"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
        >
            <path d={paths[name]} />
        </svg>
    );
}
