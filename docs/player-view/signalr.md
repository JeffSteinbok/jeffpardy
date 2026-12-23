# Player view on SignalR for web and iOS

Use the existing JSON hub at `/hub/game`. All field names below are camel case. Decode optional and unknown fields tolerantly. Timings are milliseconds. Use 64-bit integers for timestamps and revisions.

## Subscribe and recover

1. Install handlers for `playerSync`, `playerView` and `playerMedia` before registering. Keep the existing buzzer and Final handlers. The player lobby alone has no subscription.
2. Await `ConnectPlayer(gameCode, team, name, playerId)` using a stable player ID for this game, or the existing roster registration. Invoke `FollowGame(gameCode)` on that same connection. Its result is void. Receipt of `playerSync`, even with a null view, confirms capability. Browsers also check the server-rendered player-view meta tag. Native clients need no HTML. On unknown method, disabled feature, failed registration or missing snapshot, retain normal play and retry on the next successful registration. Older servers may send a view without media.
3. On disconnect stop playback, disable timed input and discard pending loads. Ignore callbacks from old connections. After reconnect or foreground connection replacement repeat registration and subscription with the same ID. Replace prior state with the snapshot and apply subsequent newer revisions. Track board and media revisions independently per game. Neither a board refresh nor a score change should start sound.
4. Keep using `updateUsers` for the team dictionary, `broadcastScores` and `endGame` for scores, and `activateBuzzer`, `assignWinner`, `resetBuzzer` for eligibility. Measure reaction time from activation. Continue to send `BuzzIn(gameCode, reactionMs, handicapMs, playerId)` independently of loading or playing media. Use the existing Final wager and response messages and [category voting protocol](../../CategoryVotingProtocol.md).

## Server events

Each event has one object argument.

* `playerSync` includes nullable `view` and `media`, `serverNow` (Unix ms), `scores` (team to signed integer), `active`, `elapsed` since buzzer activation, `locked`, nullable `winner`, `winningTime`, `wagered`, `answered` and `finalElapsed` since Final clue presentation. The two submission flags are receipts for this player only. Use the normal Final phase events to switch input modes. The Final clue can precede the music.
* `playerView` and `view` contain `revision`, `phase`, zero-based `round`, `dailyDouble`, `remainingMs` and nullable `board`, `category`, `value`, `clue`, `answer`, `team`, `correct`. Replace the whole projection. Board columns have `title` and `values` (integer or null for a spent tile). Treat all displayed text as untrusted. The public phases are CategoryReveal, Board, DailyDouble, Clue, Question, Intermission, FinalCategory, FinalClue, FinalTally and EndGame. Only Question carries the regular revealed answer. In FinalTally, team and correct indicate public review progress.
* `playerMedia` and `media` contain `revision`, nullable `cue`, `startedAt` (Unix ms), `elapsedMs` and `durationMs`. A newer revision replaces playback. A null cue stops playback. Map only the following keys to same-origin assets. Never accept a path from the wire.

| Cue | Asset | Host action |
| --- | --- | --- |
| intro | /IntroVideo.mp4 | Welcome video plays, unless skipped |
| boardFill | /sounds/boardFill.mp3 | First board fills, until advanced |
| dailyDouble | /sounds/dailyDouble.mp3 | Special wager reveal |
| times-up | /sounds/times-up.mp3 | Regular timer expires |
| finalJeffpardyReveal | /sounds/finalJeffpardyReveal.mp3 | Final category reveal |
| finalJeopardy | /sounds/finalJeopardy.mp3 | Host starts the Final clock |

Anchor serverNow to the local monotonic clock at sync. Estimate current server time by adding monotonic time since sync. Seek once to the greater of elapsedMs or estimated server time minus startedAt, including loading time. Drop expired cues and stop at durationMs or a newer event, whichever comes first. Honor mute, interruptions and unavailable codecs. Never wait for playback before enabling gameplay. This is approximate synchronization subject to transport and decoder latency.
