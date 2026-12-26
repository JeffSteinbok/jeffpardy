# Jeffpardy

<p align="center">
  <img src="wwwroot/images/jeffpardyrounded.png" alt="Jeffpardy" width="400" />
</p>

[![Health Check](https://github.com/JeffSteinbok/jeffpardy/actions/workflows/health-check.yml/badge.svg)](https://github.com/JeffSteinbok/jeffpardy/actions/workflows/health-check.yml)

> 🎮 **Ready to play?** Head over to [jeffpardy.net](https://jeffpardy.net) and let [GitHub Copilot](https://github.com/features/copilot) or [Claude](https://claude.ai) whip up a custom game for you — no setup required! 🏆

A Jeopardy-style trivia game built with ASP.NET Core, React/TypeScript, and SignalR for real-time multiplayer gameplay. Game data is stored in Azure Blob Storage.

## Prerequisites

- [.NET 10 SDK](https://dotnet.microsoft.com/download)
- [Node.js 22+](https://nodejs.org/) (includes npm)

## Getting Started

```bash
git clone https://github.com/JeffSteinbok/jeffpardy.git
cd jeffpardy
npm install
```

### Azure Blob Storage (optional)

Game categories are loaded from Azure Blob Storage. To connect, store the connection string as a user secret:

```bash
dotnet user-secrets --project src/backend set "BlobConnectionString" "[string from Azure Portal]"
```

**Don't have Azure access?** Add `?debugMode=2` to the URL to use locally generated placeholder categories — no Azure connection needed.

### Running the App

```bash
npm run build        # Build the frontend
dotnet run --project src/backend   # Start the server
```

For development with auto-rebuild:

```bash
npm run dev                          # Watch & rebuild frontend
dotnet watch run --project src/backend   # Watch & rebuild backend (in a second terminal)
```

The app will be available at the URL shown in the terminal output (typically `https://localhost:5001`).

## Build Commands

| Command | Description |
|---------|-------------|
| `npm run build` | Development frontend build |
| `npm run buildProd` | Production frontend build |
| `dotnet build src/backend` | Build the backend (does **not** trigger a frontend build) |
| `dotnet run --project src/backend` | Run the server |
| `dotnet watch run --project src/backend` | Run with auto-rebuild |

> **Note:** Frontend and backend builds are fully decoupled. `dotnet build` never runs npm — build the frontend separately with `npm run build`.

## Testing

```bash
npm test                                                       # Frontend tests (vitest)
dotnet test src/backend/Jeffpardy.Tests                              # Backend tests (xUnit)
```

## Linting & Formatting

```bash
npm run lint           # ESLint check
npm run lint:fix       # ESLint auto-fix
npm run format:check   # Prettier check
npx prettier --write <files>   # Prettier auto-fix
```

## Pre-Push Checklist

Run all checks before pushing:

```bash
npm run lint
npm run format:check
npm test
dotnet test src/backend/Jeffpardy.Tests
```

## CI Pipeline

GitHub Actions runs on every push to `main` and on PRs targeting `main`. It runs three parallel jobs:

1. **Backend Build & Test** — restores, builds, and tests the .NET project
2. **Frontend Build & Test** — installs deps, builds with Vite, and runs vitest
3. **Lint & Format Check** — runs ESLint and Prettier checks

## Project Structure

```
src/
  web/                  # TypeScript/React frontend
    components/         # Reusable React components
    pages/              # Page-specific entry points
    utilities/          # Shared utilities and helpers
  backend/              # ASP.NET Core backend
    api/                # Web API controllers
    Hubs/               # SignalR hubs
    Pages/              # Razor Pages (views)
    Jeffpardy.Tests/    # xUnit backend tests
wwwroot/                # Static web assets (Vite output goes to wwwroot/js/dist/)
```

## PR Workflow

Always create a pull request to merge changes into `main`. PRs trigger the CI pipeline automatically.

## Debug Mode

Add `?debugMode=<value>` to the host URL to enable debug flags. Values are hex and can be combined by adding them together.

| Flag | Bit | Hex | Description |
|------|-----|-----|-------------|
| VerboseLogging | 0 | 1 | Enable verbose console logging |
| LocalCategories | 1 | 2 | Use locally generated lorem ipsum categories (no Azure needed) |
| SkipIntro | 2 | 4 | Skip the lobby/intro screen |
| DailyDouble00 | 3 | 8 | Force daily double at position 0,0 |
| FixedGameCode | 4 | 10 | Use a fixed game code |
| ShortRound | 5 | 20 | Use fewer clues per round |
| ShortTimers | 6 | 40 | Use 1-second timers |
| FinalJeffpardy | 7 | 80 | Jump straight to Final Jeffpardy |
| FastFinalJeffpardy | 8 | 100 | Shorten Final Jeffpardy timer |
| SkipCategoryReveal | 9 | 200 | Skip the category reveal animation |
| FakeTeams | 10 | 400 | Create 3 fake teams with 4 players each |

### Common Combinations

| Value | Flags | Description |
|-------|-------|-------------|
| `4` | SkipIntro | Skip lobby only |
| `6` | SkipIntro + LocalCategories | Skip lobby, fake categories |
| `1E` | SkipIntro + LocalCategories + DD + FixedGameCode | Full dev mode with category reveal |
| `46` | SkipIntro + LocalCategories + ShortTimers | Quick dev iteration |
| `21E` | SkipIntro + LocalCategories + DD + FixedGameCode + SkipCategoryReveal | Full dev mode, no reveal |
| `61E` | SkipIntro + LocalCategories + DD + FixedGameCode + FakeTeams + SkipCategoryReveal | Full dev mode with fake teams |

## Custom Game Data

You can paste your own game data JSON into the **Modify Game Data** dialog or load from a file. See [GameDataFormat.md](GameDataFormat.md) for the full format specification and examples. An Excel template is also available at `wwwroot/JeffpardyGameDataTemplate.xlsx`.

## Access Code

Category API endpoints are gated behind an access code. The code can be provided via:

- **`X-Access-Code` header** — used by the frontend automatically
- **`?accessCode=` query parameter** — useful for testing APIs directly in a browser

Example: `https://localhost:5001/api/Categories/GameData?accessCode=buzzer123`

### Configuration

| Environment | How to set |
|-------------|-----------|
| **Local dev** | `dotnet user-secrets --project src/backend set "AccessCode" "yourcode"` |
| **Azure App Service** | Add `AccessCode` app setting in Configuration |
| **GitHub Actions** | Stored as `ACCESS_CODE` repository secret |

If no `AccessCode` is configured on the server, only an empty string will be accepted (the header/param must still be present).

On the host page, the access code is stored in a session cookie so it persists across page refreshes until the browser is closed.

### Room history and roster with Azurite

Room history is disabled by default. To test it locally, run Azurite in a separate terminal from the repository root with Node.js installed:

```sh
npx --yes --package azurite@3.38.0 azurite-blob --silent --location .azurite
```

The emulator preserves data under the gitignored `.azurite/` directory. Start the web app with a development profile and independently enable the stats container:

```sh
StatsStorage__Enabled=true StatsStorage__ConnectionString=UseDevelopmentStorage=true \
  dotnet run --project src/backend
```

Build the frontend with `npm run dev` as usual. Open `/host?debugMode=2`, use the local host access code (empty if unset), and select **Load Categories**. This generates sample boards without category blobs. Run the host and players on the same local server. The saved-name picker uses the room’s existing roster. Category and stats storage have separate connection settings.

Once the game is saved, select **View Stats** on the host’s Game Over screen to see the finished game’s awards and player results. **Close** returns to Game Over. Select **View Stats** again to reopen the same recap. Open **Room history and roster** during setup or **Room History** in the authorized lobby. Select any game, including an imported or undated record, to see its recorded clues and results. Select a category or saved player to browse matching games. See the [previews and required index rebuild](docs/room-history/README.md).

Filter **Clue results** by category or player and expand a category to review buzzes and rulings. Awards cover the full game. See [read paths, synthetic previews and required pre-rollout migration](docs/room-history/README.md).

- **Fastest Finger** goes to the shortest recorded winning buzz above zero milliseconds, including any handicap. The answer outcome does not affect this award.
- **Most Accurate** uses correct answers divided by known individual rulings. Players need at least three judged answers and one correct answer. Unknown and team-only outcomes are excluded.

Tied players share the award, using unrounded results. Slots linked to the same saved player count together. Each guest slot counts separately. If nobody qualifies, the card says so. See the synthetic [desktop](docs/postgame/jeff-awards-desktop.jpg) and [mobile](docs/postgame/jeff-awards-mobile.jpg) examples.

The backend uses the Azure Blob SDK with the same layout in both environments:

| Blob under `room-stats/rooms/main/` | Contents |
| --- | --- |
| `prepared/{save-id}.json` | Host-only board snapshot with title metadata, outside played history |
| `games/{game-id}.json` | Completed game, played clues, buzzes, rulings and player attribution |
| `roster.json` | Saved players keyed by stable ID |
| `category-index.json` | Derived last-played dates, completed-game counts and game IDs |
| `category-games.json` | Derived game dates and category appearances |

In room setup, **Save Game** creates a new copy even when the title matches an earlier save. **Game tools → Load saved game** lists copies newest first. Removing a copy leaves the current board and played history intact. The app currently serves one configured room (`main`). Each prepared-game request requires its nonblank access code and a connected game’s host credentials. No browser-local copies are made.

Prepared games use the existing private stats container. They are enabled by default when stats storage is enabled or a stats connection string is configured. Set `PreparedGames__Enabled` to override this independently of history recording. The per-game **Save stats** setting never controls prepared games.

Room history and roster are read-only in the app. Hosts may intentionally reuse an archive category from manual search. Random draws require sufficient unused categories and return a conflict when the pool is exhausted.

To exercise the emulator integration tests, leave Azurite running and use:

```sh
JEFFPARDY_TEST_STATS_STORAGE=UseDevelopmentStorage=true dotnet test src/backend/Jeffpardy.Tests
```

For historical imports, use the host-authenticated `PUT /api/RoomHistory/Games/{id}/Import` endpoint with a completed-game JSON record. Use the same UUID for every retry of an imported game. Preserve unknown outcomes with empty buzz/ruling lists or `correct: null` for an existing ruling of unknown outcome. The first record for each game ID is authoritative. Use the host-authenticated `POST /api/RoomHistory/RebuildCategoryIndex` endpoint to regenerate the category index after a failed index write or to repair an index. Keep game exports and emulator data private.
