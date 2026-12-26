# Host and player checks

All screenshots use synthetic fixtures on loopback. The codes in them do not join a live game.

## Join and download

[Start page](home.jpg) · [Phone](phone.jpg) · [Lobby](lobby.jpg) · [iOS choice](choice.jpg) · [Guest](guest.jpg) · [Returning player](returning.jpg) · [Final scores](trophy.jpg)

Core Image decoded the start and phone screenshots to the [TestFlight invitation](https://testflight.apple.com/join/bakcPktu) and the lobby screenshot to `http://127.0.0.1:5187/Player#DEMO42`. Apple returned HTTP 200 but reported that enrollment was closed. Check enrollment before inviting new testers.

The [primary](https://jeffpardy.net/.well-known/apple-app-site-association) and [legacy](https://jeffpardy.azurewebsites.net/.well-known/apple-app-site-association) associations match lowercase `/player`. Apple [matches case by default](https://developer.apple.com/documentation/bundleresources/applinks/details-swift.dictionary/components-swift.dictionary). Keep the capital P in the QR. Both paths returned the player bundle in local Razor tests. The iOS scanner lowercases the path. Its Swift parser, compiled with the app plist, returned DEMO42 for both cases on both hosts.

The iPhone and iPad browser profiles reached the choice. Play in browser kept DEMO42, as did direct web registration on Android and desktop. Open in app uses the other associated domain because [Safari keeps same-domain navigation in the browser](https://developer.apple.com/documentation/technotes/tn3155-debugging-universal-links). The lowercase destination also serves as the web fallback. No script launches the app. Check Camera, installed-app handoff and fallback on a physical device with and without the app installed.

## Host setup

Select [Air dates · Any time](air-dates-setup.jpg) beside Game tools. Choose a decade or enter either or both dates in the [desktop panel](air-dates-panel.jpg) or [phone panel](air-dates-phone.jpg). Both endpoints count. Select **Apply dates** to update the [button summary](air-dates-applied.jpg). Use **Clear** then **Apply dates** to remove the filter.

The next random draw uses those dates, including Final and a generated Super voting alternative. Applying dates leaves the current board alone. Select **Reroll all** to replace it, including manual picks. If there are too few eligible categories, widen the range or allow repeats. Manual archive searches remain unrestricted.

Each round starts at a random eligible category and takes the next five in air-date order. Several can come from one episode. Played categories are skipped unless repeats are on. Single-category rerolls replace only their slot.

| View | Loading | Ready | Single reroll |
| --- | --- | --- | --- |
| 1280 × 720 | [Desktop loading](setup-loading.jpg) | [Desktop board](setup-720.jpg) | [Desktop reroll](setup-reroll.jpg) |
| 390 × 844 | [Phone loading](setup-phone-loading.jpg) | [Phone board](setup-phone.jpg) | [Phone reroll](setup-phone-reroll.jpg) |

[Wide desktop](setup.jpg) · [Full phone layout](setup-small.jpg)

In Chromium 159 the board fits 1280 × 720 without scrolling. On the 390 × 844 touch profile, Enter Game Lobby stays at y=786 as the categories scroll. The full phone capture expands the scroll area to include the private host controls. The QR codes in these setup previews encode only a synthetic loopback URL. Core Image decoded the expected URL from the wide, desktop, tablet and both full phone captures.

The setup panel shows both rounds and Final. White labels on the blue primary button have a contrast ratio of 6.29 to 1 at rest, 5.37 to 1 on hover and 8.21 to 1 when pressed. Select a title to open details or use its adjacent arrows to reroll. Game tools contains JSON, AI, Excel and the printable answer key. The private host code appears below the board when it loads. Stop screen sharing before displaying setup to keep answers private.

Compared with 3b89690 using a 700 ms synthetic category delay and a 1500 ms history delay. At 1600, 1280, 768, 390 and 320 px wide, the row positions stayed fixed across both responses and a reroll replacing the first title with 182 characters. Title and date placeholders appeared on all 13 rows at initial load and on only the affected rows during single, round, Final and full-board redraws. Reduced-motion emulation disabled the pulse.

### Earlier loading measurements

For a returning host, sample each animation frame from navigation through settled layout. Use synthetic validation and game responses with a stored test code. Compare a fresh resource URL, a cache hit and delayed resources (230 ms for assets and 400 ms per API request). Timings below are milliseconds from navigation in local Chromium.

| Load | Main at 5e89d06, temporary controls | Updated build, first setup controls | Updated build, history controls ready |
| --- | --- | --- | --- |
| Cold | 75–174 | 157 | 190 |
| Warm | 47–147 | 151 | 167 |
| Delayed | 557–1407 | 1395 | 1812 |

Main briefly rendered Load Categories at 226 × 46 with 24 px type and 8 × 24 px padding. After validation, Edit Game Data JSON appeared at 211 × 39 with 17.6 px type and 8 × 16 px padding. The stylesheet was already loaded, viewport scale was 1 and buttons had no transforms. Font readiness did not change the rectangles. The updated build shows a loading status during validation. The edit button stayed 211 × 39 and Enter Game Lobby stayed 340 × 46 from first appearance through settlement in all three runs. At 390 px wide both lobby actions measured 340 px across with a 14 px gap. Tab moved from lobby entry to Room history and roster.

## Clue timing and layout

[Before](before.jpg) · [After](after.jpg) · [Long clue](long.jpg) · [Review](review.jpg)

At 960 × 620 the synthetic long Final clue ended at y=476 inside a panel ending at y=516. The same text node measured 827 × 1139 before and after the review zoom. Its scaled bottom reached y=258 in review.

An isolated local SignalR hub served eight clients. Regular selection delivered both fields before buzzer activation. Final uses Space for reveal and again for the timer. The host received showClue before the argument-free showFinalJeffpardyClue event. New host connections replayed both fields during the timer and judging. The player, lobby listener, late player and wrong-code connection received neither field. The current Swift HostClue model decoded all four captured payloads. [iOS PR 2](https://github.com/JeffSteinbok/jeffpardy-ios/pull/2) addressed long text pushing the answer out of view. Verify the visible answer on a phone with a long Final clue and a reconnect during judging.

## Shared winner and score alignment

[Shared Game Over](game-over.jpg) · [Small host screen](game-over-small.jpg) · [Phone](trophy.jpg) · [Long names at 320 px](trophy-narrow.jpg)

The host scoreboard shows a trophy for each highest-scoring team when play ends. On the player page the first team in iOS sort order gets the trophy and every tied winner retains the highlight and accessible winner text. At 320 px the trophy occupied x=51–73 in the gutter. All team cells and their header started at x=79, and all score cells and their header ended at x=273. The long names wrapped with no horizontal overflow. The three host score cards aligned and fit at 768 × 620 and 1280 × 800.

The revised setup places Save game stats just below categories. Skipping a save retains the room roster and the existing category selection rules. Random boards and rerolls exclude played categories. Manual archive search shows the last play date. Voting offers “Allow categories already in room history” and defaults to excluding them.
