import { Fragment, useLayoutEffect, useRef, useState } from "react";
import type { PlayerView } from "./PlayerBoard";

// Some browsers expose orientation without the optional lock method.
type Orientation = ScreenOrientation & { lock?: (mode: "landscape") => Promise<void> };

function RotatePrompt() {
    const orientation: Orientation = window.screen.orientation;
    const [failed, setFailed] = useState(false);

    async function useLandscape() {
        // Fullscreen requires a user gesture on mobile browsers. Never request
        // it from a SignalR event, on registration, or during a timed action.
        const enterFullscreen = !document.fullscreenElement && document.fullscreenEnabled;
        try {
            if (enterFullscreen) await document.documentElement.requestFullscreen();
            await orientation.lock("landscape");
        } catch {
            setFailed(true);
            if (enterFullscreen && document.fullscreenElement) void document.exitFullscreen().catch(() => {});
        }
    }

    return (
        <div className="rotatePrompt">
            <svg
                aria-hidden="true"
                width="68"
                height="68"
                viewBox="0 0 68 68"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
            >
                <rect x="7" y="26" width="54" height="32" rx="5" />
                <path
                    d="M53 37v10M16 20A23 23 0 0 1 53 17m-1-10 1 11-11-1"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                />
            </svg>
            <h3>Rotate to landscape</h3>
            <p>Turn your phone sideways to see all six categories. You can buzz in either orientation.</p>
            {orientation?.lock && !failed && (
                <button type="button" onClick={useLandscape}>
                    Use landscape{document.fullscreenEnabled && " in full screen"}
                </button>
            )}
            {failed && <p role="status">Check that screen rotation is enabled on your phone.</p>}
        </div>
    );
}

function CategoryTitle({ title, column }: { title: string; column: number }) {
    const cell = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const element = cell.current;
        const label = element.firstElementChild as HTMLElement;
        const fit = () => {
            if (!element.clientWidth) return;
            label.style.fontSize = "";
            // Prefer complete words. Only split an unbroken word if it still
            // won't fit at the smaller size, e.g. a custom category name.
            label.style.overflowWrap = "normal";
            let size = Math.ceil(parseFloat(getComputedStyle(label).fontSize));
            while (size > 6 && (label.scrollHeight > element.clientHeight || label.scrollWidth > element.clientWidth)) {
                size--;
                if (size <= 10) label.style.overflowWrap = "anywhere";
                label.style.fontSize = size + "px";
            }
        };
        fit();
        if (typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(fit);
        observer.observe(element);
        return () => observer.disconnect();
    }, [title]);

    return (
        <div ref={cell} className="jeffpardyCategory jeffpardy-label" style={{ gridColumn: column, gridRow: 1 }}>
            <span>{title}</span>
        </div>
    );
}

export function PlayerGrid({ board }: { board: PlayerView["board"] }) {
    return (
        <>
            <RotatePrompt />
            <div className="playerFrame">
                <div className="playerGrid jeffpardyBoardClues">
                    {board.map(({ title, values }, index) => (
                        <Fragment key={index}>
                            <CategoryTitle title={title} column={index + 1} />
                            {values.map((value, row) => (
                                <div
                                    key={row}
                                    className="jeffpardyClue jeffpardy-label"
                                    style={{ gridColumn: index + 1, gridRow: row + 2 }}
                                >
                                    <span>{value}</span>
                                </div>
                            ))}
                        </Fragment>
                    ))}
                </div>
            </div>
        </>
    );
}
