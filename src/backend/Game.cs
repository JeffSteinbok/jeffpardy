using Jeffpardy.Hubs;
using Microsoft.AspNetCore.SignalR;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using System.Timers;

namespace Jeffpardy
{
    /// <summary>
    /// Represents a game in progress.  
    /// Operations on this class may cause side-effects such as outgoing SignalR calls to other clients.
    /// </summary>
    partial class Game : IDisposable
    {
        private readonly object _lock = new();
        /// <summary>
        /// Unique code for the game
        /// </summary>
        public string GameCode { get; private set; }

        /// <summary>
        /// Code to allow the host to join with a secondary client
        /// </summary>
        public string HostCode { get; private set; }

        /// <summary>
        /// Name of the group of clients connected as the host.
        /// </summary>
        private readonly string hostGroupName;

        /// <summary>
        /// Singleton gameHubContext to send requests to
        /// </summary>
        private readonly IHubContext<GameHub> gameHubContext;

        /// <summary>
        /// Players in the game, keyed by their durable PlayerId (stable across
        /// reconnects). For older clients that don't supply a PlayerId, the
        /// connection id is used as the key.
        /// </summary>
        readonly Dictionary<string, Player> players = new Dictionary<string, Player>();

        /// <summary>
        /// Maps a live SignalR connection id to the durable PlayerId that owns
        /// it. Used to resolve the player for buzz/answer messages that arrive
        /// by connection when the client doesn't (yet) supply a PlayerId.
        /// </summary>
        readonly Dictionary<string, string> connectionToPlayerId = new Dictionary<string, string>();

        /// <summary>
        /// Dictionary of SignalR connections.  Needed to track when we can remove this game from memory.
        /// </summary>
        readonly Dictionary<string, bool> connections = new Dictionary<string, bool>();

        /// <summary>
        /// Whether a round has started. Once true, teams are permanent.
        /// </summary>
        bool gameStarted = false;

        /// <summary>
        /// High-level phase the game is currently in. Tracked so a player who
        /// (re)connects can be caught up to the right screen even if they missed
        /// the broadcast that advanced the phase (e.g. reconnecting during the
        /// transition into Final Jeffpardy).
        /// </summary>
        private enum GamePhase
        {
            Lobby,
            Round,
            FirstIntermission,
            FinalJeffpardyWager,
            FinalJeffpardyClue,
            FinalJeffpardyEnded,
            GameOver,
        }

        private string dailyDoubleTeam;
        private bool dailyDoubleAnswering;

        internal async Task SetDailyDoublePhaseAsync(string connectionId, string team, bool answering)
        {
            lock (_lock)
            {
                if (!hostConnections.Contains(connectionId) || currentPhase != GamePhase.Round) return;
                if (team != null && !answering) latestClue = null;
                dailyDoubleTeam = team;
                dailyDoubleAnswering = answering;
            }
            if (team != null && !answering) await NotifyClearClueAsync();
            await gameHubContext.Clients.Group(this.GameCode).SendAsync("dailyDoublePhase", team, answering);
        }

        GamePhase currentPhase = GamePhase.Lobby;

        /// <summary>
        /// The most recent scores broadcast for the game. Sent to a reconnecting
        /// player so Final Jeffpardy max wagers and the end screen are correct.
        /// </summary>
        Dictionary<string, int> latestScores = new Dictionary<string, int>();

        private readonly HashSet<string> hostConnections = new();
        private readonly Dictionary<string, RoomPlayer> historyPlayers = new();
        private readonly Dictionary<(int Round, int CategorySlot, int ClueSlot), PlayedClue> historyClues = new();
        private PlayedClue activeHistoryClue;
        private CompletedGame completedGame;
        public Guid HistoryId { get; } = Guid.NewGuid();
        public string RoomId { get; private set; }

        // Room membership still enables roster and category voting when this game is unrecorded.
        public bool SaveStats { get; private set; } = true;

        public void EnableHistory(bool? saveStats = null)
        {
            lock (_lock)
            {
                if (saveStats.HasValue && (gameStarted || currentPhase == GamePhase.GameOver) && saveStats != SaveStats)
                    throw new ArgumentException("Cannot change recording after play starts.");
                RoomId = HistoryIdentity.MainRoom;
                SaveStats = saveStats ?? SaveStats;
            }
        }

        internal bool HasConnectedHost(string hostCode)
        {
            lock (_lock) return hostConnections.Count > 0 && !string.IsNullOrEmpty(hostCode) &&
                string.Equals(HostCode, hostCode, StringComparison.OrdinalIgnoreCase);
        }

        public bool IsHost(string connectionId)
        {
            lock (_lock) return hostConnections.Contains(connectionId);
        }

        public void RecordAnswer(string playerId, string team, bool correct)
        {
            lock (_lock)
            {
                if (activeHistoryClue == null || completedGame != null) return;
                // Host rulings reference the public game slot. History keeps its original keys.
                if (Guid.TryParse(playerId, out var slot))
                    playerId = players.Values.FirstOrDefault(p => p.Slot == slot)?.PlayerId ?? playerId;
                if (playerId != null && (!players.TryGetValue(playerId, out var player) || player.Team != team))
                    playerId = null;
                if (playerId != null)
                    historyPlayers.TryAdd(playerId, new RoomPlayer(Guid.Empty, players[playerId].Name));
                var rulings = activeHistoryClue.Rulings;
                var ordinal = rulings.FindIndex(ruling => ruling.Team == team);
                var result = new AnswerRuling(playerId, team, correct);
                if (ordinal < 0) rulings.Add(result);
                else rulings[ordinal] = result;
            }
        }

        public CompletedGame CompleteHistory()
        {
            lock (_lock)
            {
                if (RoomId == null || !SaveStats) return null;
                return completedGame ??= new CompletedGame(HistoryId, DateTimeOffset.UtcNow,
                    new Dictionary<string, RoomPlayer>(historyPlayers), historyClues.Values.ToList());
            }
        }

        private sealed record HostClue(string Clue, string Question);
        private GameRound latestRound;
        private HostClue latestClue;

        // The secondary screen only needs category metadata before a reveal.
        private static object HostRound(GameRound round) => new
        {
            round.Id,
            Categories = round.Categories?.Select(category => new { category.Title, category.Comment, category.AirDate })
        };

        /// <summary>
        /// Team names that are locked in once the game starts. These persist even if all players disconnect.
        /// </summary>
        readonly HashSet<string> permanentTeamNames = new HashSet<string>();

        private Dictionary<string, Team> TeamDictionary
        {
            get
            {
                lock (_lock)
                {
                    var buzzerTeams = this.players.Values
                                                .GroupBy(x => x.Team)
                                                .OrderBy(p => p.Key.ToString())
                                                .ToDictionary(x => x.Key,
                                                              x => new Team()
                                                              {
                                                                  Name = x.Key,
                                                                  Players = x.OrderBy(o => o.Name).ToList()
                                                              });

                    // Include permanent teams even if they have no connected players
                    foreach (var teamName in this.permanentTeamNames)
                    {
                        if (!buzzerTeams.ContainsKey(teamName))
                        {
                            buzzerTeams[teamName] = new Team()
                            {
                                Name = teamName,
                                Players = new List<Player>()
                            };
                        }
                    }

                    return buzzerTeams;
                }
            }
        }

        int winningBuzzerTimeInMilliseconds = int.MaxValue;
        Player winningBuzzerUser;

        /// <summary>
        /// Whether the buzzer is currently open for buzz-ins. Buzzes are only
        /// accepted while this is true. It is closed once a winner is assigned
        /// or the host moves on (resets the buzzer), so a late buzz arriving
        /// after the host has shown the answer is ignored.
        /// </summary>
        bool isBuzzerActive = false;

        /// <summary>
        /// Monotonically increasing token identifying the current buzzer window.
        /// Incremented every time the buzzer is activated or reset so that a
        /// winner computed for an old window can be detected and dropped instead
        /// of being broadcast after the host has already moved on.
        /// </summary>
        int buzzerGeneration = 0;

        /// <summary>
        /// All buzz attempts for the current buzzer window, sorted by time when sent.
        /// </summary>
        readonly List<(Player Player, int TimeInMilliseconds)> buzzerAttempts = new List<(Player, int)>();

        /// <summary>
        /// List of all winners for this session.  A team can win only once per session.
        /// </summary>
        readonly List<string> buzzerWinnerTeams = new List<string>();

        readonly Timer buzzerWindowTimer;

        public Game(IHubContext<GameHub> buzzerHubContext, string gameCode, string hostCode, TimeProvider pollClock = null)
        {
            this.pollClock = pollClock ?? TimeProvider.System;
            this.GameCode = gameCode;
            this.HostCode = hostCode;
            // Public game codes are uppercased. Keep private groups in a disjoint namespace.
            this.hostGroupName = "host:" + gameCode;
            this.gameHubContext = buzzerHubContext;

            this.buzzerWindowTimer = new Timer(500);
            this.buzzerWindowTimer.Elapsed += async (sender, args) =>
            {
                try
                {
                    await this.AssignWinnerAsync();
                }
                catch (Exception)
                {
                    // Prevent unobserved exceptions from crashing the process.
                }
            };

        }

        public bool IsEmptyGame
        {
            get
            {
                lock (_lock)
                {
                    return this.connections.Count == 0;
                }
            }
        }

        public Task ConnectHostAsync(string connectionId) => ChangeMembershipAsync(async () =>
        {
            if (removedConnections.Contains(connectionId) || connectionToPlayerId.ContainsKey(connectionId) ||
                lobbyIdentities.ContainsKey(connectionId))
                throw new HubException("Use a separate host connection.");
            lock (_lock) hostConnections.Add(connectionId);
            await this.gameHubContext.Groups.AddToGroupAsync(connectionId, this.hostGroupName);
            await this.AddConnectionToGame(connectionId);
            await SendSavedSlotsAsync(gameHubContext.Clients.Client(connectionId));
            await this.SendUserListAsync(connectionId);
            await this.SendHostPhaseSyncAsync(connectionId);
        });

        public Task ConnectPlayerLobbyAsync(string connectionId, string playerId = null) => ChangeMembershipAsync(async () =>
        {
            if (hostConnections.Contains(connectionId) || connectionToPlayerId.ContainsKey(connectionId)) return;
            if (removedConnections.Contains(connectionId) || removedPlayers.Contains(playerId))
            {
                await RevokeAsync(connectionId);
                return;
            }
            if (!string.IsNullOrEmpty(playerId)) lobbyIdentities[connectionId] = playerId;
            await this.AddConnectionToGame(connectionId);
            await this.SendUserListAsync(connectionId);
        });

        public Task ConnectPlayerAsync(string connectionId, string team, string name, string playerId = null,
            RoomPlayer rosterPlayer = null) => ChangeMembershipAsync(async () =>
        {
            if (hostConnections.Contains(connectionId)) return;
            if (string.IsNullOrEmpty(playerId)) playerId = connectionId;
            if (lobbyIdentities.Remove(connectionId, out var lobbyId) && lobbyId != playerId)
            {
                await RevokeAsync(connectionId);
                return;
            }
            // Legacy fallback ids are public connection ids, never reconnect credentials.
            if (players.TryGetValue(playerId, out var legacy) && legacy.PlayerId == legacy.ConnectionId &&
                playerId != connectionId) throw new HubException("Invalid player identity.");
            if (connectionToPlayerId.TryGetValue(connectionId, out var registered) && registered != playerId)
                throw new HubException("Connection already registered.");
            if (removedConnections.Contains(connectionId) || removedPlayers.Contains(playerId))
            {
                await RevokeAsync(connectionId);
                return;
            }

            await this.AddConnectionToGame(connectionId);
            Guid slot;
            lock (_lock)
            {
                if (rosterPlayer != null) historyPlayers[playerId] = rosterPlayer;
                this.connectionToPlayerId[connectionId] = playerId;
                // A guest can rejoin the same slot under a new display name.
                if (RoomId != null && completedGame == null &&
                    (!historyPlayers.TryGetValue(playerId, out var identity) || identity.Id == Guid.Empty))
                    historyPlayers[playerId] = new RoomPlayer(Guid.Empty, name);

                if (this.players.TryGetValue(playerId, out Player existing))
                {
                    // Reconnect: reclaim the existing slot, updating the live
                    // connection id (and name/team in case they changed).
                    existing.Connected = true;
                    existing.ConnectionId = connectionId;
                    existing.Team = team;
                    existing.Name = name;
                }
                else
                {
                    this.players.Add(playerId, new Player()
                    {
                        Seat = ++nextSeat,
                        PlayerId = playerId,
                        ConnectionId = connectionId,
                        Team = team,
                        Name = name
                    });
                }

                slot = players[playerId].Slot;

                // If the game has already started, lock in this team as permanent too
                if (this.gameStarted)
                {
                    this.permanentTeamNames.Add(team);
                }
            }

            // Tell only this socket which public slot it owns. The membership gate
            // also orders this acknowledgement ahead of any pending winner.
            await gameHubContext.Clients.Client(connectionId).SendAsync("playerRegistered", slot);
            await this.SendUserListToAllClientsAsync();

            // Catch the (re)connecting player up to the current phase in case they
            // missed the broadcast that advanced it (e.g. they were disconnected
            // during the transition into Final Jeffpardy and would otherwise be
            // stuck on the buzzer screen).
            await this.SendPhaseSyncAsync(connectionId);
        });

        /// <summary>
        /// Replays the message(s) needed to move a single (re)connecting player's
        /// UI to the game's current phase. Uses the same client events the normal
        /// flow uses, so the player lands exactly where everyone else already is.
        /// </summary>
        private async Task SendPhaseSyncAsync(string connectionId)
        {
            GamePhase phase;
            string dailyTeam;
            bool answering;
            Dictionary<string, int> scores;
            lock (_lock)
            {
                dailyTeam = dailyDoubleTeam;
                answering = dailyDoubleAnswering;
                phase = this.currentPhase;
                scores = new Dictionary<string, int>(this.latestScores);
            }

            var client = gameHubContext.Clients.Client(connectionId);
            switch (phase)
            {
                case GamePhase.Round when dailyTeam != null:
                    await client.SendAsync("dailyDoublePhase", dailyTeam, answering);
                    break;
                case GamePhase.FinalJeffpardyWager:
                    await client.SendAsync("startFinalJeffpardy", scores);
                    break;
                case GamePhase.FinalJeffpardyClue:
                    await client.SendAsync("startFinalJeffpardy", scores);
                    await client.SendAsync("showFinalJeffpardyClue");
                    break;
                case GamePhase.FinalJeffpardyEnded:
                    await client.SendAsync("startFinalJeffpardy", scores);
                    await client.SendAsync("showFinalJeffpardyClue");
                    await client.SendAsync("endFinalJeffpardy");
                    break;
                case GamePhase.GameOver:
                    await client.SendAsync("endGame", scores);
                    break;
                default:
                    // Lobby / Round: the player's existing screen (front page,
                    // lobby, or buzzer) is already correct; nothing to replay.
                    break;
            }
        }

        private async Task SendHostPhaseSyncAsync(string connectionId)
        {
            GameRound round;
            HostClue clue;
            string dailyTeam;
            bool answering;
            lock (_lock)
            {
                round = this.latestRound;
                clue = this.latestClue;
                dailyTeam = currentPhase == GamePhase.Round ? dailyDoubleTeam : null;
                answering = dailyDoubleAnswering;
            }

            var client = gameHubContext.Clients.Client(connectionId);
            if (round != null) await client.SendAsync("startRound", HostRound(round));
            if (dailyTeam != null) await client.SendAsync("dailyDoublePhase", dailyTeam, answering);
            if (clue == null) return;

            // A live clear or replacement may have arrived while sending the round and DD context.
            lock (_lock)
            {
                if (!ReferenceEquals(clue, latestClue)) return;
            }
            await client.SendAsync("showClue", clue);
        }

        // A supplied id is never authority to act as someone else.
        private Player ResolvePlayer(string connectionId, string playerId) =>
            connectionToPlayerId.TryGetValue(connectionId, out var registered) &&
            players.TryGetValue(registered, out var player) &&
            (string.IsNullOrEmpty(playerId) || playerId == registered || playerId == player.Slot.ToString())
                ? player : null;

        public Task RemoveUserAsync(string connectionId) => ChangeMembershipAsync(async () =>
        {
            lock (_lock)
            {
                connections.Remove(connectionId);
                hostConnections.Remove(connectionId);
                lobbyIdentities.Remove(connectionId);
                if (!connectionToPlayerId.Remove(connectionId, out var id) ||
                    !players.TryGetValue(id, out var player) || player.ConnectionId != connectionId) return;

                var remaining = connectionToPlayerId.FirstOrDefault(pair => pair.Value == id).Key;
                player.Connected = remaining != null;
                if (remaining != null) player.ConnectionId = remaining;
            }
            await SendUserListToAllClientsAsync();
        });

        public async Task ResetBuzzerAsync()
        {
            lock (_lock)
            {
                this.buzzerWinnerTeams.Clear();
                this.winningBuzzerUser = null;
                this.winningBuzzerTimeInMilliseconds = int.MaxValue;
                this.buzzerAttempts.Clear();
                this.buzzerWindowTimer.Stop();
                this.isBuzzerActive = false;
                this.buzzerGeneration++;
            }
            await gameHubContext.Clients.Group(this.GameCode).SendAsync("resetBuzzer");
        }

        public async Task ActivateBuzzerAsync()
        {
            lock (_lock)
            {
                this.winningBuzzerUser = null;
                this.winningBuzzerTimeInMilliseconds = int.MaxValue;
                this.buzzerAttempts.Clear();
                this.buzzerWindowTimer.Stop();
                this.isBuzzerActive = true;
                this.buzzerGeneration++;
            }
            await gameHubContext.Clients.Group(this.GameCode).SendAsync("activateBuzzer");
        }

        public Task AssignWinnerAsync() => ChangeMembershipAsync(async () =>
        {
            Player winner;
            int winningTime;
            object[] topBuzzers;
            int generation;
            lock (_lock)
            {
                this.buzzerWindowTimer.Stop();

                if (this.winningBuzzerUser == null)
                {
                    return;
                }

                // If the buzzer has already been closed (the host moved on or
                // reset it), don't broadcast a stale winner.
                if (!this.isBuzzerActive)
                {
                    return;
                }

                // Close the buzzer once a winner is assigned so late buzzes
                // (or buzzes after the host moves on) are not accepted.
                this.isBuzzerActive = false;
                generation = this.buzzerGeneration;

                this.buzzerWinnerTeams.Add(this.winningBuzzerUser.Team);
                winner = this.winningBuzzerUser;
                winningTime = this.winningBuzzerTimeInMilliseconds;

                // Build top 3 buzzer attempts sorted by time
                topBuzzers = this.buzzerAttempts
                    .OrderBy(a => a.TimeInMilliseconds)
                    .Take(3)
                    .Select(a => (object)new { player = a.Player, time = a.TimeInMilliseconds })
                    .ToArray();
            }

            // The winner was computed above and the lock released. If the host
            // reset or re-activated the buzzer in the meantime, the generation
            // will have changed; dropping the broadcast prevents a stale
            // "assignWinner" from arriving after "resetBuzzer" and leaving the
            // host stuck showing a buzzed-in player after the answer is shown.
            lock (_lock)
            {
                if (generation != this.buzzerGeneration)
                {
                    return;
                }

                var buzzes = activeHistoryClue?.Buzzes;
                if (completedGame == null && buzzes != null)
                {
                    var i = buzzes.FindIndex(buzz => buzz.Window == generation &&
                        buzz.PlayerId == winner.PlayerId && buzz.Milliseconds == winningTime);
                    if (i >= 0) buzzes[i] = buzzes[i] with { Won = true };
                }
            }
            await gameHubContext.Clients.Group(this.GameCode).SendAsync("assignWinner", winner, winningTime, topBuzzers);
        });

        public void BuzzIn(string connectionId, int timeInMilliseconds, int handicapInMilliseconds, string playerId = null)
        {
            lock (_lock)
            {
                Player buzzerUser = this.ResolvePlayer(connectionId, RoomId == null ? playerId : null);
                if (buzzerUser == null)
                {
                    return;
                }

                // Ignore buzzes once the buzzer has closed (winner assigned or the
                // host moved on and reset the buzzer). Without this, a late buzz
                // would restart the buzzer window and broadcast a stale winner that
                // leaves players stuck showing "buzzed in".
                if (!this.isBuzzerActive)
                {
                    return;
                }

                if (this.buzzerWinnerTeams.Contains(buzzerUser.Team))
                {
                    // This team already won this session and isn't eligible; ignore it.
                    return;

                }
                if (!this.buzzerWindowTimer.Enabled)
                {
                    buzzerWindowTimer.Start();
                }

                // Adjust the time by the handcicap - note the handicap must be positive.
                // This prevents people like Nick from changing the handicap to a negative number to get sub-0 times.
                if (handicapInMilliseconds > 0)
                {
                    timeInMilliseconds += handicapInMilliseconds;
                }

                if (timeInMilliseconds < this.winningBuzzerTimeInMilliseconds)
                {
                    this.winningBuzzerTimeInMilliseconds = timeInMilliseconds;
                    this.winningBuzzerUser = buzzerUser;
                }

                this.buzzerAttempts.Add((buzzerUser, timeInMilliseconds));
                if (activeHistoryClue != null && completedGame == null)
                {
                    historyPlayers.TryAdd(buzzerUser.PlayerId, new RoomPlayer(Guid.Empty, buzzerUser.Name));
                    activeHistoryClue.Buzzes.Add(new PlayedBuzz(
                        buzzerUser.PlayerId, buzzerUser.Team, timeInMilliseconds, false, buzzerGeneration));
                }
            }
        }

        public async Task StartRoundAsync(GameRound round, string connectionId = null)
        {
            bool clearPoll;
            lock (_lock)
            {
                clearPoll = categoryPoll != null;
                if (clearPoll)
                {
                    RequirePollHost(connectionId);
                    if (!categoryPoll.MatchesRound(round))
                        throw new HubException("Confirm the category poll and start with the winning categories, or cancel the poll.");
                }
                if (connectionId != null && !hostConnections.Contains(connectionId))
                    return;

                categoryPoll = null;
                if (!this.gameStarted)
                {
                    this.gameStarted = true;
                }

                dailyDoubleTeam = null;
                this.currentPhase = GamePhase.Round;
                this.latestRound = round;
                activeHistoryClue = null;
                this.latestClue = null;

                // Lock in all current teams as permanent
                foreach (var player in this.players.Values)
                {
                    this.permanentTeamNames.Add(player.Team);
                }
            }

            await gameHubContext.Clients.Groups(this.hostGroupName).SendAsync("startRound", HostRound(round));
            if (clearPoll) await NotifyCategoryPollAsync();
        }

        private Task NotifyClearClueAsync() =>
            gameHubContext.Clients.Group(hostGroupName).SendAsync("clearClue");

        internal async Task ClearClueAsync(string connectionId)
        {
            lock (_lock)
            {
                if (!hostConnections.Contains(connectionId) || currentPhase != GamePhase.Round) return;
                latestClue = null;
                dailyDoubleTeam = null;
            }
            await NotifyClearClueAsync();
        }

        public async Task ShowClueAsync(CategoryClue clue)
        {
            var preview = new HostClue(clue.Clue, clue.Question);
            lock (_lock)
            {
                if (currentPhase == GamePhase.GameOver || (dailyDoubleTeam != null && !dailyDoubleAnswering)) return;
                // Keep the iOS showClue contract small and identical on live delivery and replay.
                this.latestClue = preview;
                if (RoomId != null && SaveStats && completedGame == null)
                {
                    var category = clue.FinalHistoryCategory;
                    var categories = latestRound?.Categories;
                    if (category == null && clue.HistoryCategoryIndex is int index && categories != null &&
                        index >= 0 && index < categories.Length)
                        category = categories[index];

                    var clueIndex = clue.FinalHistoryCategory != null ? 0 : clue.HistoryClueIndex ?? -1;
                    var categoryClues = category?.Clues;
                    var matches = categoryClues != null && clueIndex >= 0 && clueIndex < categoryClues.Length &&
                        categoryClues[clueIndex].Clue == clue.Clue && categoryClues[clueIndex].Question == clue.Question;
                    activeHistoryClue = null;
                    if (matches)
                    {
                        var round = clue.FinalHistoryCategory != null ? 2 : latestRound.Id;
                        var categoryId = HistoryIdentity.CategoryId(category);
                        var clueId = HistoryIdentity.ClueId(category, clueIndex);
                        var key = (round, clue.HistoryCategoryIndex ?? 0, clueIndex);
                        if (!historyClues.TryGetValue(key, out activeHistoryClue))
                        {
                            activeHistoryClue = new PlayedClue(round, categoryId, category.Title, clueId, clue.Clue,
                                DateTimeOffset.UtcNow, [], [], round == 2 ? null : (clueIndex + 1) * 100 * (round + 1));
                            historyClues.Add(key, activeHistoryClue);
                        }
                    }
                }
            }
            await gameHubContext.Clients.Group(this.hostGroupName).SendAsync("showClue", preview);
        }

        public async Task BroadcastScoresAsync(Dictionary<string, int> scores)
        {
            lock (_lock)
            {
                this.latestScores = new Dictionary<string, int>(scores);
            }
            await gameHubContext.Clients.Group(this.GameCode).SendAsync("broadcastScores", scores);
        }

        public async Task EndGameAsync(Dictionary<string, int> scores)
        {
            bool clearPoll;
            lock (_lock)
            {
                clearPoll = categoryPoll != null;
                categoryPoll = null;
                this.currentPhase = GamePhase.GameOver;
                latestClue = null;
                latestRound = null;
                dailyDoubleTeam = null;
                this.latestScores = new Dictionary<string, int>(scores);
            }
            await NotifyClearClueAsync();
            await gameHubContext.Clients.Group(this.GameCode).SendAsync("endGame", scores);
            if (clearPoll) await NotifyCategoryPollAsync();
        }

        public async Task StartFinalJeffpardyAsync(Dictionary<string, int> scores)
        {
            lock (_lock)
            {
                if (categoryPoll != null)
                    throw new HubException("Finish the category poll before advancing the game.");
                this.currentPhase = GamePhase.FinalJeffpardyWager;
                this.latestClue = null;
                this.latestScores = new Dictionary<string, int>(scores);
            }
            await gameHubContext.Clients.Group(this.GameCode).SendAsync("startFinalJeffpardy", scores);
        }

        public async Task<bool> SubmitWagerAsync(string connectionId, int wager, string playerId = null)
        {
            Player player;
            lock (_lock)
            {
                player = this.ResolvePlayer(connectionId, playerId);
                if (player == null)
                {
                    return false;
                }
            }

            await gameHubContext.Clients.Group(this.hostGroupName).SendAsync("submitWager",
                                                                                player, 
                                                                                wager);

            // Notify all players that this player locked in their wager
            await gameHubContext.Clients.Group(this.GameCode).SendAsync("wagerLockedIn", player.ConnectionId);
            return true;
        }

        public async Task<bool> SubmitAnswerAsync(string connectionId, string answer, int timeInMilliseconds, string playerId = null)
        {
            Player player;
            lock (_lock)
            {
                player = this.ResolvePlayer(connectionId, playerId);
                if (player == null)
                {
                    return false;
                }
            }

            await gameHubContext.Clients.Group(this.hostGroupName).SendAsync("submitAnswer",
                                                                                player,
                                                                                answer,
                                                                                timeInMilliseconds);
            return true;
        }

        private async Task SendUserListAsync(string connectionId)
        {
            await gameHubContext.Clients.Client(connectionId).SendAsync("updateUsers", this.TeamDictionary);
        }

        private Task SendSavedSlotsAsync(IClientProxy host)
        {
            Guid[] slots;
            lock (_lock)
                slots = players.Values.Where(p => historyPlayers.TryGetValue(p.PlayerId, out var saved) &&
                    saved.Id != Guid.Empty).Select(p => p.Slot).ToArray();
            return host.SendAsync("savedPlayerSlots", slots);
        }

        private async Task SendUserListToAllClientsAsync()
        {
            await SendSavedSlotsAsync(gameHubContext.Clients.Group(hostGroupName));
            await gameHubContext.Clients.Groups(this.GameCode).SendAsync("updateUsers", this.TeamDictionary);
        }

        private async Task AddConnectionToGame(string connectionId)
        {
            lock (_lock)
            {
                this.connections[connectionId] = true;
            }
            await this.gameHubContext.Groups.AddToGroupAsync(connectionId, this.GameCode);
        }

        public async Task ShowFinalJeffpardyClueAsync()
        {
            lock (_lock)
            {
                this.currentPhase = GamePhase.FinalJeffpardyClue;
            }
            await gameHubContext.Clients.Group(this.GameCode).SendAsync("showFinalJeffpardyClue");
        }

        public async Task EndFinalJeffpardyAsync()
        {
            lock (_lock)
            {
                this.currentPhase = GamePhase.FinalJeffpardyEnded;
            }
            await gameHubContext.Clients.Group(this.GameCode).SendAsync("endFinalJeffpardy");
        }

        public void Dispose()
        {
            buzzerWindowTimer.Stop();
            buzzerWindowTimer.Dispose();
        }

    }

}
