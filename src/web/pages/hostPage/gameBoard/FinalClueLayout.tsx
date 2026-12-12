// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import * as React from "react";
import { sanitizeHtml } from "../../../utilities/sanitize";

interface FinalClueLayoutProps {
    clue: string;
    reviewing: boolean;
    children: React.ReactNode;
}

/** Keep the same full-width text layout from the timer through answer review. */
export function FinalClueLayout({ clue, reviewing, children }: FinalClueLayoutProps) {
    const panel = React.useRef<HTMLDivElement>(null);
    const text = React.useRef<HTMLDivElement>(null);
    const space = React.useRef<HTMLDivElement>(null);
    const content = React.useRef<HTMLDivElement>(null);

    React.useLayoutEffect(() => {
        const container = panel.current;
        const clueText = text.current;
        const slot = space.current;
        const review = content.current;

        const fit = () => {
            // Layout heights are independent of transforms. Leave room for the top gap and the timer hint.
            const height = Math.max(1, clueText.offsetHeight);
            const scale = Math.max(0, Math.min(1, (container.clientHeight - 80) / height));
            container.style.setProperty("--clue-height", height + "px");
            container.style.setProperty("--clue-scale", String(scale));

            // On short screens the sliding card may need more room than the clue has freed so far.
            const reviewScale = Math.min(1, slot.clientHeight / Math.max(1, review.offsetHeight));
            review.style.transform = `scale(${reviewScale})`;
        };

        fit();
        const observer = new ResizeObserver(fit);
        for (const element of [container, clueText, slot, review]) observer.observe(element);
        return () => observer.disconnect();
    }, []);

    return (
        <div className={reviewing ? "jeffpardyFinalTally" : "jeffpardyFinalClue"} ref={panel}>
            <div className="clue">
                <div ref={text} dangerouslySetInnerHTML={{ __html: sanitizeHtml(clue) }} />
            </div>
            <div className="finalTallySpace" ref={space}>
                <div className="finalTallyContent" ref={content}>
                    {reviewing && children}
                </div>
            </div>
            {!reviewing && children}
        </div>
    );
}
