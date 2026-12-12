// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FinalClueLayout } from "./FinalClueLayout";

afterEach(() => vi.unstubAllGlobals());

it("keeps one sanitized clue layout through review and refits it when space changes", () => {
    let resize: () => void;
    const disconnect = vi.fn();
    vi.stubGlobal(
        "ResizeObserver",
        class {
            constructor(callback: () => void) {
                resize = callback;
            }
            observe = vi.fn();
            disconnect = disconnect;
        }
    );

    const layout = (reviewing: boolean) => (
        <FinalClueLayout clue="A <i>river</i><br>in France<script>bad()</script>" reviewing={reviewing}>
            {reviewing ? "Review" : "Timer"}
        </FinalClueLayout>
    );
    const { container, rerender, unmount } = render(layout(false));
    const panel = container.querySelector<HTMLElement>(".jeffpardyFinalClue");
    const text = panel.querySelector(".clue > div");
    const slot = panel.querySelector(".finalTallySpace");
    const review = panel.querySelector<HTMLElement>(".finalTallyContent");
    Object.defineProperty(panel, "clientHeight", { value: 400 });
    Object.defineProperty(text, "offsetHeight", { configurable: true, value: 200 });
    Object.defineProperty(slot, "clientHeight", { configurable: true, value: 160 });
    Object.defineProperty(review, "offsetHeight", { value: 200 });
    resize();
    expect(panel.style.getPropertyValue("--clue-height")).toBe("200px");
    expect(panel.style.getPropertyValue("--clue-scale")).toBe("1");

    rerender(layout(true));
    expect(container.querySelector(".jeffpardyFinalTally .clue > div")).toBe(text);
    expect(text.innerHTML).toBe("A <i>river</i><br>in France");
    expect(review).toHaveTextContent("Review");
    expect(review.style.transform).toBe("scale(0.8)");

    Object.defineProperty(text, "offsetHeight", { value: 400 });
    Object.defineProperty(slot, "clientHeight", { value: 250 });
    resize();
    expect(panel.style.getPropertyValue("--clue-height")).toBe("400px");
    expect(panel.style.getPropertyValue("--clue-scale")).toBe("0.8");
    expect(review.style.transform).toBe("scale(1)");
    unmount();
    expect(disconnect).toHaveBeenCalledOnce();
});
