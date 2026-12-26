# Category voting protocol v1

## Authorized room games

Before entering the lobby the host can enable a 20-second vote between two complete boards. It opens automatically once at the first intermission. By default voting is off and the prepared Super round starts normally. The first option is the six prepared categories. The server draws six other Super categories, excluding the current board, prepared board, and Final archive ID. It skips room history unless the host allows repeats. Optional inclusive air dates constrain only the generated alternative. It starts at a random eligible category with enough remaining distinct titles and continues chronologically. If the draw fails, the original round remains playable. Each registered player chooses one board. The host confirms the leader or breaks a tie, including zero votes. The winner supplies all six columns in order.

Room registration uses the existing access-code filter on `POST /api/RoomHistory/Register` and verifies the per-game host code. The response includes `roomAuthorized` when a nonblank configured access code was validated. Registration can authorize a room with stats disabled (`id: null`) or with per-game saving turned off. Joining with a game code, connecting as host, and enabling stats alone do not authorize board polls.

With voting enabled the host client calls `BeginFirstIntermission(gameCode, 1)` after finishing round zero, then `OpenRoundPoll(gameCode, 1, { prepared: Category[], finalArchiveId: string | null, from?: string, to?: string, allowPreviouslyPlayed?: boolean })`. Dates use `YYYY-MM-DD`. Omit either bound for an open end. The server checks the host and phase again after loading. The v1 read, vote, cancel, and confirm methods below are shared. Each board option carries six category titles in `titles`, plus a single joined `title` for existing iOS clients. Options never contain clues. Board polls have `winnerSlots: 1`, one confirmed ID in `winnerIds`, and six complete categories in the host confirmation response. Starting the matching round clears the poll.

## Public category polls

The host can open a poll during the first intermission. Each registered player can choose one category. Two winners fill the first two columns of Super Jeffpardy, and any other columns stay in their original order. The server sets the deadline and records votes. The host confirms both winners after the deadline and the shared board reveals them before play resumes.

## Availability and reconnect

Use the existing SignalR JSON hub at `/hub/game`. Join with the usual `ConnectPlayer(gameCode, team, name, playerId)` or `ConnectRosterPlayer(gameCode, team, rosterId, playerId)` and wait for it to complete. Keep the same durable, opaque per-game `playerId` across reconnects and app launches. Lobby connections and legacy registrations without a durable ID cannot vote. Saved roster entries share one ballot per roster ID, including across devices. Guest ballots are keyed to the existing game player identity, which is supplied by the client at registration. A ballot invocation derives identity from its registered connection and takes no player ID.

Call `GetCategoryPoll(gameCode, 1)` after joining. An unknown hub method on an older deployment or an unsupported response version means voting is unavailable and normal gameplay continues. A response of `{"version":1,"poll":null}` means there is no current poll visible to that connection. A request with another version receives the server version and a null poll. Mutation methods reject unsupported versions.

Register for the zero-argument `categoryPollChanged` event before joining and call `GetCategoryPoll` on receipt. This is an invalidation signal for open, cancel, confirm, or removal. It carries no ballot receipts or counts. Read again after reconnect and rejoin, even if no event arrived. Use `remainingMilliseconds` to display a countdown and read again when it reaches zero. The server computes closure from its deadline and does not send a separate deadline event. When a submission times out, refresh to recover its receipt. Retrying the same poll is safe and never replaces a ballot. A null poll clears the poll UI and returns the player to the current gameplay view.

Polls share the existing in-memory game lifecycle. While the game exists, a new connection that re-registers with the same identity receives its accepted option, even if voting has closed. A server restart or eviction after the last connection leaves discards the game and its poll.

## Player payloads

Method names and arguments are positional. The examples use SignalR's default camel-case JSON. Poll IDs are UUID strings and option IDs are opaque strings scoped to the current poll.

`GetCategoryPoll(gameCode: string, version: int) → CategoryPollState`

```json
{
  "version": 1,
  "poll": {
    "id": "4a8fcafa-faf5-4ec5-85b0-966b590a3daf",
    "roundId": 1,
    "status": "open",
    "closesAt": "2026-11-29T20:00:20+00:00",
    "remainingMilliseconds": 12345,
    "winnerSlots": 2,
    "options": [
      { "id": "0", "title": "CANADIAN CITIES" },
      { "id": "1", "title": "ASTRONOMY" },
      { "id": "2", "title": "ANIMAL KINGDOM" }
    ],
    "canVote": true,
    "acceptedOptionId": null,
    "winnerIds": null,
    "counts": null,
    "allowHistoryReuse": false
  }
}
```

| Field | Meaning |
| --- | --- |
| `status` | `open`, `closed` (awaiting host confirmation), or `confirmed` |
| `closesAt` | Server deadline in ISO 8601 format |
| `remainingMilliseconds` | Server estimate at read time. Zero at and after the deadline |
| `canVote` | The connection has an eligible registered identity. Also check `status` and `acceptedOptionId` before enabling the ballot |
| `acceptedOptionId` | This player's accepted option, or null |
| `winnerIds` | Two option IDs in board order after confirmation, or null |
| `counts` | Null for players and during open voting. For a host after closure, the counts align by index with `options` |

`CastCategoryBallot(gameCode: string, version: int, pollId: UUID, optionId: string) → { status, state }`

The returned `state` is a fresh `CategoryPollState` for this connection. Only `accepted` records a new vote.

| Result status | UI meaning |
| --- | --- |
| `accepted` | Show the receipt from `state.poll.acceptedOptionId` |
| `alreadyVoted` | Show the existing receipt, including after closure |
| `closed` | Voting expired or was confirmed |
| `stalePoll` | The poll ID is no longer current. Use the returned state |
| `notEligible` | Register or rejoin under the same durable player identity |
| `invalidOption` | Refresh and select a valid category |

## Public category poll host methods

The connection must have joined with `ConnectHost(gameCode, hostCode)`. The player clients only need the preceding methods.

| Invocation | Result |
| --- | --- |
| `OpenCategoryPoll(gameCode, 1, request)` | A `CategoryPollState` with a new poll |
| `ConfirmCategoryPoll(gameCode, 1, pollId, winnerIds)` | `{ state: CategoryPollState, winners: Category[] }` with the two complete categories in board order |
| `CancelCategoryPoll(gameCode, 1, pollId)` | A `CategoryPollState` with a null poll. Available until confirmation |

The open request contains `roundId: 1`, `candidates: Category[]` (two to eight), `retainedCategories: Category[]` (up to four untouched board columns), `allowHistoryReuse: false` by default, and `durationSeconds: int | null` (20 seconds by default, range 5–120). The server validates titles, five clues per category, distinct category identities, and separation from the current board. Pass a single category object from the [game data format](GameDataFormat.md) when uploading a shortlist option in the host UI. Archive search uses the existing host access code and archive endpoints.

The top vote totals win. Above the second-place cutoff, all candidates must be included. At the cutoff, the host chooses any remaining winners from the tied options. Zero votes leaves all candidates tied. Board order is vote total descending, then shortlist order. A repeated confirmation for the same poll returns the original winners, which allows the host to recover from a lost response. While a poll is active, `StartRound` requires a confirmed result and the matching board. Starting that round clears the poll.

Room-history exclusion uses archive IDs and custom clue fingerprints for registered room games when stats storage is enabled. The server checks the shortlist against the room index when opening a poll. The host can deliberately allow candidates in room history for that poll. Voting works with locally prepared categories when stats are disabled. Production room history still follows [issue #163](https://github.com/JeffSteinbok/jeffpardy/issues/163). No additional Azure setup is needed for voting.
