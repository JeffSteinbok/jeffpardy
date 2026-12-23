# Follow a game in the browser

The server reads `PlayerView:Enabled` at startup. It defaults to **off**. Setting `PlayerView__Enabled=true` for the local server process enables both host publishing and browser subscriptions. Restart without the variable and refresh both pages to return to the existing buzzer. No database, account or player URL changes are required.

## Play the sample on one computer

1. Open [the demo host](http://127.0.0.1:51832/host?debugMode=1A). Choose **Edit Game Data JSON**, accept the bundled sample with **Ok**, then **Enter Game Lobby**. Leave the access code alone.
2. Open [the player link](http://127.0.0.1:51832/player#AAAAAA) in another browser profile, or enter **AAAAAA** at [the player page](http://127.0.0.1:51832/player). Enter team and player names and choose **Start**. Use separate browser profiles for additional players. Tabs sharing local storage identify as the same player.
3. Use the speaker button to mute or enable sound. The registration gesture requests playback permission. If blocked, tap the speaker to retry. Choose **Start Game** on the host. Press Space through the category introductions. Select the first category's 200 clue, press **A**, then tap the green player buzzer. Use **Z** for correct or **X** for incorrect. Press Space after the reveal to return to the board. The top left 100 clue is a Daily Double.
4. Use **End Round** to try the category vote. After the second round, press Space for Final, submit wagers, wait for the category animation, then press Space for the clue and again for the timer. Players submit responses on their devices. Use Space to advance the host's review and **Z** or **X** to rule.
5. Stop with **Ctrl+C** in the server terminal. This discards the in-memory game.

The demo uses the existing local debug flags for sample categories, a fixed code, a predictable Daily Double and the welcome video. Use `debugMode=1E` to skip the intro in a fresh game. Keep it on loopback. To reproduce with Node 24, .NET 10 and an empty local Azurite instance, run from a checkout without local user secrets.

```sh
npm ci --legacy-peer-deps
npm run buildProd
cd src/backend
ASPNETCORE_ENVIRONMENT=Development ASPNETCORE_URLS=http://127.0.0.1:51832 \
  BlobConnectionString='UseDevelopmentStorage=true' StatsStorage__Enabled=false \
  PlayerView__Enabled=true dotnet run --no-launch-profile
```

The built-in JSON sample works without a season archive. An empty emulator may log a missing category container on startup. The server continues with the custom game editor available.

## Playing on a phone

Turn the phone sideways to see the full board. When the browser offers **Use landscape**, tapping it requests a native landscape lock and may enter full screen. If the browser lacks that capability or declines it, rotate manually with device rotation enabled. The prompt applies only to the board. Clues, timed buzzing, category ballots and Final work in portrait too.

In compact landscape the scores sit above the six columns. The inactive buzzer steps aside while the board is visible. It returns with the clue, before buzzing opens. On the local demo use responsive mode on the same computer, since the loopback address is private to that computer.

## State and privacy

Only a connected host can call `PresentBoard`. Its message contains presentation details such as phase, column and available values. The server selects visible text from its current round and clue. Only the regular answer reveal includes an answer. Daily Double wagering and Final wagering omit the clue. The Final tally reports the team and ruling while individual wagers and responses stay on the host channel.

After registration, `FollowGame` subscribes a browser to that game's player group. The initial snapshot includes current scores, buzzer eligibility, elapsed time and the player's own submission receipts. Reconnection repeats registration and subscription. Normal buzzer events still control timing. The countdown runs locally between transitions, so it can differ slightly from the host under latency. A page reload on the host starts a fresh game and cannot recover the old host's local state.

See the [web and iOS SignalR contract](signalr.md) for capability detection, cue timing and reconnect details.

## Six-team playtest

[Host reference](scores-host.png) · [Welcome](scores-intro.png) · [Timed buzzer](scores-buzz.png)

| View | Before | After |
| --- | --- | --- |
| Desktop | [Inline scores](scores-before-desktop.png) | [Cards](scores-desktop.png) |
| Landscape phone | [Inline scores](scores-before-phone.png) | [Cards](scores-phone.png) |
| Short landscape | [Inline scores](scores-before-short.png) | [Cards](scores-short.png) |

## Earlier browser captures

[Host reference](host.png) · [Desktop player](desktop.png) · [Portrait prompt](portrait.png) · [Manual rotation](rotate.png)

| Phone at 740 × 320 | Before | After |
| --- | --- | --- |
| Board | [Covered rows](before-landscape.png) | [Full board](board.png) |
| Open buzzer | [Serif clue](before-clue.png) | [Sans-serif clue](landscape-clue.png) |

[Long titles at 568 × 240](short.png) · [Simulated safe areas at 844 × 390](safe.png) · [Portrait buzzer](clue.png) · [Category vote](ballot.png) · [Final](final.png)

Chromium reported Arial Bold for category labels, values, the clue heading and clue text. The font stack falls back to Helvetica and then the system sans-serif. The host board screenshots were byte-identical before and after the layout change. The phone captures use emulation. Native rotation behavior still needs testing on physical devices.
