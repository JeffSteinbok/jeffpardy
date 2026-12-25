# Jeffpardy web preview

All screens use synthetic local fixtures. Visible QR codes point to loopback demos. The original public QR is masked in baseline captures. **Keep the setup screen private.** Enter the lobby before sharing your screen.

## Host setup

| Desktop | Phone |
| --- | --- |
| ![Desktop setup](../host-and-join/setup-720.jpg) | ![Phone setup](../host-and-join/setup-phone.jpg) |
| ![Loading](../host-and-join/setup-loading.jpg) | ![Loading](../host-and-join/setup-phone-loading.jpg) |
| ![Single reroll](../host-and-join/setup-reroll.jpg) | ![Single reroll](../host-and-join/setup-phone-reroll.jpg) |

[Wide setup](../host-and-join/setup.jpg) · [Phone through private controls](../host-and-join/setup-small.jpg)

[Split-width lobby](lobby-720.jpg) · [Phone lobby](lobby-390.jpg) with PR 202 and synthetic teams.

## Category Details and Game recap

The comparison uses a local integration with [PR 202](https://github.com/JeffSteinbok/jeffpardy/pull/202) at `b197d25`. That PR owns lobby, history and recap. Both branches share identical dialog and theme files.

| Category Details | Game recap |
| --- | --- |
| ![Details desktop](details1280.jpg) | ![Recap desktop](recap1280.jpg) |
| ![Details phone](details390.jpg) | ![Recap phone](recap390.jpg) |

## Entry and player screens

The baseline for these routes is `41b971c`. The iOS join choice appears on compatible devices with the capitalized invitation URL. The browser link retains the game code.

| Screen | Desktop before | Desktop after | Phone before | Phone after |
| --- | --- | --- | --- | --- |
| Home | [Before](before-home-1280.jpg) | [After](after-home-1280.jpg) | [Before](before-home-390.jpg) | [After](after-home-390.jpg) |
| iOS beta | [Before](before-ios-1280.jpg) | [After](after-ios-1280.jpg) | [Before](before-ios-390.jpg) | [After](after-ios-390.jpg) |
| How to Play | [Before](before-guide-1280.jpg) | [After](after-guide-1280.jpg) | [Before](before-guide-390.jpg) | [After](after-guide-390.jpg) |
| Private host waiting | [Before](before-private-1280.jpg) | [After](after-private-1280.jpg) | [Before](before-private-390.jpg) | [After](after-private-390.jpg) |
| Game code | [Before](before-code-1280.jpg) | [After](after-code-1280.jpg) | [Before](before-code-390.jpg) | [After](after-code-390.jpg) |
| App or browser | — | — | [Before](before-choice-390.jpg) | [After](after-choice-390.jpg) |
| Guest | [Before](before-guest-1280.jpg) | [After](after-guest-1280.jpg) | [Before](before-guest-390.jpg) | [After](after-guest-390.jpg) |
| Saved player | [Before](before-saved-1280.jpg) | [After](after-saved-1280.jpg) | [Before](before-saved-390.jpg) | [After](after-saved-390.jpg) |
| Waiting | [Before](before-wait-1280.jpg) | [After](after-wait-1280.jpg) | [Before](before-wait-390.jpg) | [After](after-wait-390.jpg) |
| Final scores | [Before](before-results-1280.jpg) | [After](after-results-1280.jpg) | [Before](before-results-390.jpg) | [After](after-results-390.jpg) |

## Controls and dialogs

| Screen | Desktop | Phone |
| --- | --- | --- |
| Host access | [Desktop](access1280.jpg) | [Phone](access390.jpg) |
| Game tools | [Desktop](menu1280.jpg) | [Phone](menu390.jpg) |
| JSON editor | [Desktop](json1280.jpg) | [Phone](json390.jpg) |
| Reroll all | [Desktop](confirm1280.jpg) | [Phone](confirm390.jpg) |

The shared dialog supports full-screen category details, JSON, AI and Excel tools. Compact dialogs cover title details for custom boards, reroll confirmation and failures, private window QR, score adjustments, End Round, vote setup and API errors. Vote setup blocks dismissal during submission. Score and End Round shortcuts retain initial action focus. File selection and printing use browser controls. Toasts, connection status, size warnings and validation stay nonmodal. Timed game stages and live voting retain their existing behavior.

## Printable answer key

![Chromium PDF crop with two point rows](answer-key.jpg)

In Chromium 159 the divider and first line across all six columns had zero vertical spread in each of ten point rows on screen and in print media. The first answer text in the exported Letter PDF began at 173.13 pt on page one and 155.13 pt on page two across all six columns. The two-page sample included a Daily Double, mixed clue lengths, a multiline answer and Final on page two. A second PDF with background printing disabled retained the borders.

## Verification scope

- Synthetic local Chromium at 1600 × 1000, 1280 × 720, 768 × 960, 390 × 844 and 320 × 650 for setup. Full dates stayed visible during long-title truncation. Delayed validation, category loading, stats arrival and single, round and all rerolls retained control positions. Core Image decoded the synthetic private URL at all five widths.
- Keyboard and touch checks covered access rejection and retry, the four tools, archive search, details, Save, Escape, focus containment and return, reduced motion, settings, private launch and lobby entry. Combined history checks followed game, category and saved-player links into recaps using a synthetic rebuilt index with 24 games.
- Web routing checks used local page templates and a simulated SignalR hub for registration, wait, active buzzer, Final wager, scores and reconnect. The iOS invitation link was inspected without enrolling. The error route and legacy Buzzer entry share the new presentation. Real devices, production data, native app handoff and physical printers were outside the run.
