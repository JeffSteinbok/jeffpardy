// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, within } from "@testing-library/react";
import * as React from "react";

// Mock createRoot to prevent the module-level mount side effect in StartPage.tsx
vi.mock("react-dom/client", async (importOriginal) => {
    const actual = await importOriginal<typeof import("react-dom/client")>();
    return {
        ...actual,
        createRoot: vi.fn(() => ({ render: vi.fn(), unmount: vi.fn() })),
    };
});

vi.mock("qrcode.react", () => ({
    QRCodeCanvas: ({ value }: { value: string }) => <canvas data-value={value} />,
}));

import { StartPage } from "./StartPage";

// Restore real createRoot for testing-library's render()
vi.restoreAllMocks();

describe("StartPage", () => {
    it("keeps the logo footprint and skips the entrance on keyboard focus", () => {
        const { container } = render(<StartPage />);
        const logo = container.querySelector(".startPageLogo");
        expect(logo).toHaveAttribute("width", "1216");
        expect(logo).toHaveAttribute("height", "323");
        expect(container.querySelector(".homeIntro")).toBeInTheDocument();
        fireEvent.focus(within(container).getByRole("link", { name: "Host a Game" }));
        expect(container.querySelector(".homeIntro")).toBeNull();
    });

    it("renders the title logo", () => {
        const { container } = render(<StartPage />);
        const logo = container.querySelector("img.startPageLogo") as HTMLImageElement;
        expect(logo).toBeInTheDocument();
        expect(logo.src).toContain("JeffpardyTitle.png");
    });

    it('has a "Host a Game" link pointing to /host', () => {
        const { container } = render(<StartPage />);
        const link = within(container).getByRole("link", { name: "Host a Game" });
        expect(link).toHaveAttribute("href", "/host");
    });

    it('has a "Join a Game" link pointing to /player', () => {
        const { container } = render(<StartPage />);
        const link = within(container).getByRole("link", { name: "Join a Game" });
        expect(link).toHaveAttribute("href", "/player");
    });

    it('has a "How to Play" link pointing to /HowToPlay', () => {
        const { container } = render(<StartPage />);
        const link = within(container).getByRole("link", { name: /How to Play/i });
        expect(link).toHaveAttribute("href", "/HowToPlay");
    });

    it("has an iOS app link pointing to the /ios landing page", () => {
        const { container } = render(<StartPage />);
        const link = within(container).getByRole("link", { name: /How to install/i });
        expect(link).toHaveAttribute("href", "/ios");
        const download = within(container).getByRole("link", { name: "Download Jeffpardy for iOS" });
        expect(download).toHaveAttribute("href", "https://testflight.apple.com/join/bakcPktu");
        expect(download.querySelector("canvas")).toHaveAttribute("data-value", download.getAttribute("href"));
    });
});
