# OneDrive room history import

The category tracker scans the same top-level `.json` and `.txt` board files for room history as it does for the category CSV. Use Python 3.10 or later and the .NET 10 SDK. Run the commands from the repository root. The default games folder is `OneDrive/JeffPardy/Games`, using the `OneDrive` environment variable when set.

```shell
python3 tools/category_tracker.py import-history
python3 tools/category_tracker.py --games-folder /path/to/Games import-history --review /private/review.json
```

The first scan flags boards whose play status needs review. A saved or exported board shows what was available to play. Confirm the game was completed and establish which clues were actually presented from separate play records or host review. Unreviewed boards and unconfirmed clues are excluded from history and repeat avoidance. Air dates, filenames, file timestamps, and runtime flags in saved boards do not establish the play date or what was played.

Store the review manifest privately, alongside any supporting records. The manifest maps each exact board filename to a reviewed game. This example shows one regular category and one Final category.

```json
{
  "synthetic-board.json": {
    "gameKey": "synthetic-game-1",
    "boardSha256": "<SHA-256 of the reviewed board file>",
    "playedDate": "2024-01-01",
    "categories": [
      { "round": 0, "category": 0, "clues": [0, 2], "identity": "archive:1/example.json/3" },
      { "round": 2, "category": 0, "clues": [0], "identity": "custom" }
    ]
  }
}
```

- Assign one stable `gameKey` per actual completed game. Keep it across retries and reuse it for copies or renamed copies of the same game. Give distinct events distinct keys, even when they used the same board. The importer hashes the key in a main-room OneDrive namespace. It reports duplicates that share a key, including ones already stored when a server is specified. It cannot infer whether separately keyed games are copies or match games recorded independently by the live app.
- Pin the reviewed board with its SHA-256 digest, for example using `shasum -a 256` on macOS. When the file changes, check the positions and archive references before updating its digest.
- Use the recorded host play date in `YYYY-MM-DD` format. The importer preserves that date for display and filtering and uses noon UTC internally for ordering. Clue timestamps within that day, players, buzzes, and rulings remain unknown.
- Select zero-based category and clue positions in the saved JSON. Use the round ID for the regular rounds and round `2`, category `0`, for Final. Include only confirmed clues. A category needs at least one confirmed clue to enter repeat avoidance.
- Omit `identity` to use a verified `archiveId` already saved on the board. For older boards, enter the verified archive ID as `archive:<season>/<fileName>/<index>`. Check that the archive category and clue positions match the saved board before approving that reference. Use `"custom"` for a custom category, which uses the server’s content fingerprints. Leave the board pending if its archive identity or clue positions are still uncertain. The importer does not guess archive matches from a title or air date.

Output uses one-based board numbers in sorted filename order, excluding the manifest if it is in the scanned folder. It reports counts and issues without printing filenames, game keys, clue text, player records, or credentials. Conflicting records for one game key are excluded and must be reviewed. Apply processes eligible records even when unrelated boards still need review. If a request fails during apply, rerun with the same manifest. A retry preserves the stored game and rebuilds the repeat-avoidance index.

## Check and apply against a server

Set `JEFFPARDY_IMPORT_ACCESS_CODE` in the environment using the host access code. Use a running instance with `StatsStorage__Enabled=true` and private stats storage, such as Azurite for local testing. A server-assisted dry run reads room history to detect existing games. Apply is the only mode that sends writes.

```shell
python3 tools/category_tracker.py --games-folder /path/to/Games import-history \
  --review /private/review.json --server http://127.0.0.1:5000
python3 tools/category_tracker.py --games-folder /path/to/Games import-history \
  --review /private/review.json --server http://127.0.0.1:5000 --apply
```

To run the synthetic storage, history, and reroll tests, start Azurite on the default Blob port and run:

```shell
JEFFPARDY_TEST_STATS_STORAGE=UseDevelopmentStorage=true dotnet test src/backend/Jeffpardy.Tests
```
