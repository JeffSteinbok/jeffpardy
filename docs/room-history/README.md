# Read-only room history

Authorized hosts open **Room history and roster** in setup or **Room History** in the live lobby to browse Games, Categories and Roster. Game Over opens a standalone recap. Players still have the saved-name picker for their active lobby. In-app editing is deferred to [issue 197](https://github.com/JeffSteinbok/jeffpardy/issues/197).

| Synthetic previews | Desktop | Phone |
| --- | --- | --- |
| Games | [List](desktop-games.jpg) | [List](phone-games.jpg) |
| Lobby | [Host](desktop-lobby.jpg) | [Host](phone-lobby.jpg) |
| After a lobby join | [Host](desktop-joined.jpg) | [Host](phone-joined.jpg) |
| Recap | [Recap](desktop-recap.jpg) | [Recap](phone-recap.jpg) |
| Recorded clues | [Attempts and rulings](desktop-clues.jpg) | [Attempts and rulings](phone-clues.jpg) |
| Categories | [Usage](desktop-categories.jpg) | [Usage](phone-categories.jpg) |
| Imported game | [Clues](desktop-import.jpg) | [Clues](phone-import.jpg) |
| Matching games | [Category](desktop-matches.jpg) | [Category](phone-matches.jpg) |
| Roster | [Players](desktop-roster.jpg) | [Players](phone-roster.jpg) |
| Player history | [Games](desktop-player.jpg) | [Games](phone-player.jpg) |

## Read paths

The existing host access code protects each of these GETs under `/api/RoomHistory/`. Successful responses use `Cache-Control: no-store`. The dialog keeps its lists and most recent detail in memory during an open session. Reopening requests fresh data.

| When | Route | Blob reads after the container privacy check |
| --- | --- | --- |
| Open Games | `Summaries` | One listing with metadata per page, no game downloads or individual HEADs |
| Open any recap | `Games/{id}` | One selected game |
| Open Categories or select a roster player | `Categories` | One derived `category-games.json` |
| Open Roster | `Roster` | `roster.json` and `public-id.json` |

Successful `GET /api/RoomHistory/Roster` and `GET /api/RoomHistory/Lobby/{gameCode}/Roster` responses include `X-Jeffpardy-Room-Id` even when the array is empty. This public UUID scopes client preferences and grants no access. The first roster request creates a random UUID in `rooms/{room}/public-id.json`. Preserve it when moving the same room and omit it when cloning a new room.

The import verifier still uses the original bulk `Games` endpoint. Saving or importing still rebuilds the category index from authoritative games. That scan also produces a compact list of game IDs, dates, distinct non-guest player IDs and titles, counting each category ID once per round per game, including Final. The browser groups trimmed titles ignoring case and repeated whitespace. Two appearances in one game count as one game. Recorded calendar dates take precedence over completion timestamps. Live dates follow the host’s local time.

Every game opens its recap directly, including imports with only clues. The listing’s legacy `hasRecap` flag still describes whether any buzz or ruling was recorded. The recap groups recorded clues by round and category. It uses stored points or the board slot encoded by older archive clue IDs. Unknown values and Final have no point label. No team scores are reconstructed.

Choose a category to see matching games in the selected year or across all years. Choose a roster entry to see games containing that saved player ID, including reconnects. The browser never joins records by name or by guest slot. The guest ID is excluded when building the projection. Back restores the originating list, filter, scroll and focus. Closing the live lobby dialog leaves the host connected.

## Required migration before rollout

**Rebuild the derived projection even if summary metadata is already complete.** Older `category-games.json` files lack game and player IDs. The host sees a retryable load error until the projection has been rebuilt using this version. The existing metadata backfill with `--apply` rebuilds it even when no metadata needs updating.

Use an authorized operator and a private container. Rehearse with Azurite first. The tool accepts `local` or an Azure container URL and uses the signed-in Azure CLI identity for remote access. It targets only the main room. Never place secrets in arguments or share individual records.

1. Pause recording, imports and manual maintenance during migration. Protect a private backup of original game metadata, content hashes, ETags and any existing derived indexes. Record whether each index existed. Keep the prior release available for rollback.
2. Run `dotnet run --project tools/RoomHistoryBackfill -- local` for an emulator preview. For an approved remote preview replace `local` with `https://ACCOUNT.blob.core.windows.net/room-stats`. Storage Blob Data Reader at container scope suffices. Dry run is the default. An SDK policy allows only GET and HEAD. The tool checks the private container, lists game blobs, reads each snapshot and reports aggregate counts. It never creates the container or rebuilds indexes in this mode.
3. Check the total against the expected number of canonical `rooms/main/games/{guid-without-dashes}.json` records. Investigate mismatches or invalid dates before proceeding. With separate write authorization, run the same command with `--apply`. This merges `completedAt`, `recordedPlayDate` (calendar date or `live`) and `hasRecap` into existing metadata with the downloaded snapshot’s If-Match ETag. It then rebuilds both derived indexes with conditional writes. No game body is rewritten. A failure can leave a partial migration. Check concurrent changes and rerun the preview before retrying.
4. Verify zero pending changes on a fresh dry run, matching totals and unchanged game content hashes. Verify both indexes and check that every listed game has a date before enabling the new UI. Resume activity only once the metadata-writing release is active. Repeat after external maintenance or writes from an older release.
5. To roll back, pause writes and restore the prior release. The added metadata is backwards compatible. If restoration is needed, restore saved metadata and index versions only where current ETags still match the migration output. Remove a newly created index only under the same condition. Reconcile intervening changes separately. Verify body hashes again.

If metadata is missing or malformed, Games displays **Legacy games** and opens each record directly by ID. A listing cannot infer dates or eligibility from opaque IDs or modification times. The Categories tab reports a load error if games exist without a current derived projection. Browsing never launches migration or a bulk rebuild.
