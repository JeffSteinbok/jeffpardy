import * as React from "react";

const assets = new Map([
    ["intro", "/IntroVideo.mp4"],
    ...["boardFill", "dailyDouble", "times-up", "finalJeffpardyReveal", "finalJeopardy"].map(
        (name): [string, string] => [name, "/sounds/" + name + ".mp3"]
    ),
]);

export interface MediaUpdate {
    revision: number;
    cue: string | null;
    startedAt: number;
    elapsedMs: number;
    durationMs: number;
}

// Keep one inline element from registration through Final. Safari may grant
// playback permission per element, and only during a user gesture.
export class PlayerMedia extends React.Component<{ joined: boolean }> {
    state = { muted: false, blocked: false, intro: false };
    private element = React.createRef<HTMLVideoElement>();
    private revision = 0;
    private serverOffset: number;
    private expires = 0;
    private timeout: ReturnType<typeof setTimeout>;
    private generation = 0;

    unlock = () => {
        const video = this.element.current;
        const generation = this.generation;
        video.src = assets.get("intro");
        void video.play()?.catch((error) => {
            if (generation === this.generation && error.name === "NotAllowedError") this.setState({ blocked: true });
        });
        video.pause();
    };

    private play = (generation: number) => {
        const video = this.element.current;
        void video.play()?.catch(() => {
            if (generation !== this.generation || video.muted) return;
            video.muted = true;
            this.setState({ blocked: true });
            // Preserve the visual intro even if audible autoplay is denied.
            void video.play()?.catch(() => {});
        });
    };

    private clear = () => {
        this.generation++;
        clearTimeout(this.timeout);
        const video = this.element.current;
        video.onloadedmetadata = null;
        video.onplaying = null;
        video.onerror = null;
        if (video.hasAttribute("src")) {
            video.pause();
            video.removeAttribute("src");
            video.load();
        }
    };

    disconnect = () => {
        this.clear();
        this.revision = 0;
        this.serverOffset = undefined;
        this.setState({ intro: false });
    };

    componentWillUnmount() {
        this.clear();
    }

    follow = (update?: MediaUpdate, serverNow?: number) => {
        // Anchor the server clock to a monotonic clock, even in an empty
        // lobby. Events queued behind a suspended browser may already be over.
        if (serverNow != null) this.serverOffset = serverNow - performance.now();
        if (!update || update.revision <= this.revision) return;
        this.clear();
        this.revision = update.revision;
        const { cue, elapsedMs, durationMs } = update;
        const src = assets.get(cue);
        const age = this.serverOffset == null ? elapsedMs : performance.now() + this.serverOffset - update.startedAt;
        const remaining = durationMs - Math.max(age, elapsedMs);
        this.setState({ intro: !!src && remaining > 0 && cue === "intro" });
        if (!src || remaining <= 0) return;

        const video = this.element.current;
        const generation = this.generation;
        this.expires = performance.now() + remaining;
        this.timeout = setTimeout(() => {
            this.clear();
            this.setState({ intro: false });
        }, remaining);
        video.muted = this.state.muted || this.state.blocked;
        video.onerror = () => {
            if (generation === this.generation) this.setState({ intro: false });
        };
        // Seek only once. Seeking again on "playing" can trigger a loop on
        // slower devices because each seek raises another "playing" event.
        video.onplaying = () => {
            if (generation === this.generation && performance.now() >= this.expires) video.pause();
        };
        video.onloadedmetadata = () => {
            if (generation !== this.generation) return;
            const position = durationMs + performance.now() - this.expires;
            if (position >= durationMs) video.pause();
            else if (position - video.currentTime * 1000 > 100) video.currentTime = position / 1000;
        };
        video.src = src;
        this.play(generation);
    };

    private toggle = () => {
        const video = this.element.current;
        const muted = !this.state.blocked && !this.state.muted;
        this.setState({ muted, blocked: false });
        video.muted = muted;
        if (!muted) {
            if (video.hasAttribute("src") && performance.now() < this.expires) this.play(this.generation);
            else this.unlock();
        }
    };

    render() {
        const label = this.state.blocked ? "Enable sound" : this.state.muted ? "Unmute" : "Mute";
        return (
            <>
                <video ref={this.element} playsInline className="playerIntro" hidden={!this.state.intro} />
                {this.props.joined && (
                    <button
                        type="button"
                        className="gameSound"
                        title={label}
                        aria-label={label}
                        onKeyDown={(event) => event.stopPropagation()}
                        onClick={this.toggle}
                    >
                        {this.state.blocked ? "Tap 🔈" : this.state.muted ? "🔇" : "🔊"}
                    </button>
                )}
            </>
        );
    }
}
