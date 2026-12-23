# Read-only room history

Hosts open **Room history and roster** to browse Games, Categories and Roster. Game Over opens a standalone recap. Players still have the saved-name picker for their active lobby. In-app editing is deferred to [issue 197](https://github.com/JeffSteinbok/jeffpardy/issues/197).

| Synthetic previews | Desktop | Phone |
| --- | --- | --- |
| Games | [List](desktop-games.jpg) | [List](phone-games.jpg) |
| Game Over | [Recap](desktop-recap.jpg) | [Recap](phone-recap.jpg) |
| Expanded category | [Attempts and rulings](desktop-clues.jpg) | [Attempts and rulings](phone-clues.jpg) |
| Categories | [Usage](desktop-categories.jpg) | [Usage](phone-categories.jpg) |

## Read paths

The existing host access code protects each of these GETs under `/api/RoomHistory/`. Successful responses use `Cache-Control: no-store`. The dialog keeps its lists and most recent detail in memory during an open session. Reopening requests fresh data.

| When | Route | Blob reads after the container privacy check |
| --- | --- | --- |
| Open Games | `Summaries` | One listing with metadata per page, no game downloads or individual HEADs |
| Open a recap or look up a legacy game | `Games/{id}` | One selected game |
| Open Categories | `Categories` | One derived `category-games.json` |
| Open Roster | `Roster` | One `roster.json` |

The import verifier still uses the original bulk `Games` endpoint. Saving or importing still rebuilds the category index from authoritative games. That scan also produces a compact list of dates and titles, counting each category ID once per round per game, including Final. The browser groups trimmed titles ignoring case and repeated whitespace. Two appearances in one game count as one game. Recorded calendar dates take precedence over completion timestamps. Live dates follow the host’s local time.

A buzz or ruling qualifies a game for a recap, including team-only and unknown rulings. The Games list shows other records as plain **History only** rows. New records include board points. Older archive clue IDs encode the board slot. Older custom clues without recoverable points display a dash. Final uses the Final label.

## Required migration before rollout

Use an authorized operator and a private container. Rehearse with Azurite first. The tool accepts `local` or an Azure container URL and uses the signed-in Azure CLI identity for remote access. It targets only the main room. Never place secrets in arguments or share individual records.

1. Pause recording, imports and manual maintenance during migration. Protect a private backup of original game metadata, content hashes, ETags and any existing derived indexes. Record whether each index existed. Keep the prior release available for rollback.
2. Run `dotnet run --project tools/RoomHistoryBackfill -- local` for an emulator preview. For an approved remote preview replace `local` with `https://ACCOUNT.blob.core.windows.net/room-stats`. Storage Blob Data Reader at container scope suffices. Dry run is the default. An SDK policy allows only GET and HEAD. The tool checks the private container, lists game blobs, reads each snapshot and reports aggregate counts. It never creates the container or rebuilds indexes in this mode.
3. Check the total against the expected number of canonical `rooms/main/games/{guid-without-dashes}.json` records. Investigate mismatches or invalid dates before proceeding. With separate write authorization, run the same command with `--apply`. This merges `completedAt`, `recordedPlayDate` (calendar date or `live`) and `hasRecap` into existing metadata with the downloaded snapshot’s If-Match ETag. It then rebuilds both derived indexes with conditional writes. No game body is rewritten. A failure can leave a partial migration. Check concurrent changes and rerun the preview before retrying.
4. Verify zero pending changes on a fresh dry run, matching totals and unchanged game content hashes. Verify both indexes and check that every listed game has a date before enabling the new UI. Resume activity only once the metadata-writing release is active. Repeat after external maintenance or writes from an older release.
5. To roll back, pause writes and restore the prior release. The added metadata is backwards compatible. If restoration is needed, restore saved metadata and index versions only where current ETags still match the migration output. Remove a newly created index only under the same condition. Reconcile intervening changes separately. Verify body hashes again.

If metadata is missing or malformed, Games displays **Legacy games** and offers an explicit single-record lookup. A listing cannot infer dates or eligibility from opaque IDs or modification times. The Categories tab reports a load error if games exist without the derived projection. Browsing never launches migration or a bulk rebuild.
