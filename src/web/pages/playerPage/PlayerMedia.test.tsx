import { createRef } from "react";
import { act, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PlayerMedia } from "./PlayerMedia";

function setup() {
    vi.useFakeTimers();
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
    const ref = createRef<PlayerMedia>();
    const ui = render(<PlayerMedia ref={ref} joined />);
    return { ui, media: ref.current, video: ui.container.querySelector("video"), play };
}

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

const song = { startedAt: 1000, revision: 3, cue: "finalJeopardy", elapsedMs: 12500, durationMs: 32090 };

it("seeks on sync, ignores duplicates and old stops, and expires locally", () => {
    const { media, video, play } = setup();
    act(() => {
        media.follow(song);
        media.follow(song);
        media.follow({ ...song, revision: 2, cue: null });
    });
    fireEvent.loadedMetadata(video);
    expect(video.currentTime).toBeCloseTo(12.5, 1);
    expect(play).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(19590));
    expect(video).not.toHaveAttribute("src");
    act(() => media.follow(song));
    expect(play).toHaveBeenCalledTimes(1);
});

it("keeps a blocked intro visible muted, retries on tap and honors host stops", async () => {
    const { media, video, play, ui } = setup();
    play.mockRejectedValueOnce(new DOMException("Blocked", "NotAllowedError"));
    await act(async () => media.follow({ ...song, cue: "intro", elapsedMs: 0 }));
    expect(video.hidden).toBe(false);
    expect(video.muted).toBe(true);
    fireEvent.click(ui.getByRole("button", { name: "Enable sound" }));
    expect(video.muted).toBe(false);
    act(() => media.follow({ ...song, revision: 4, cue: null }));
    expect(video.hidden).toBe(true);
    expect(video).not.toHaveAttribute("src");
});

it("disconnects immediately and never plays expired or unrecognized cues", () => {
    const { media, play, video } = setup();
    act(() => {
        media.follow(song);
        media.disconnect();
        media.follow({ ...song, elapsedMs: song.durationMs });
        media.follow({ ...song, revision: 4, cue: "/private" });
    });
    expect(video).not.toHaveAttribute("src");
    expect(play).toHaveBeenCalledTimes(1);
});

it("discards an old sound buffered while suspended even with a different server clock", () => {
    const { media, play } = setup();
    media.follow(null, 100000);
    act(() => media.follow({ ...song, elapsedMs: 0 }));
    expect(play).not.toHaveBeenCalled();
});
