using Jeffpardy.Hubs;
using Microsoft.AspNetCore.SignalR;
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Threading.Tasks;

namespace Jeffpardy
{
    /// <summary>
    /// Singleton cache of games; also holds the singleton context for the SignalR Hub.
    /// Alternative to just storing the games in the SignalR hub itself.
    /// </summary>
    public class GameCache
    {
        // Singleton instance
        private readonly IHubContext<GameHub> gameHubContext;

        readonly ConcurrentDictionary<string, string> connectionToGameDictionary = new ConcurrentDictionary<string, string>();
        readonly ConcurrentDictionary<string, Game> games = new ConcurrentDictionary<string, Game>();

        private readonly RoomHistoryStorage history;

        private readonly ISeasonManifestCache manifest;
        private readonly ICategoryLoader loader;

        public GameCache(IHubContext<GameHub> gameHubContext, RoomHistoryStorage history = null,
            ISeasonManifestCache manifest = null, ICategoryLoader loader = null)
        {
            this.gameHubContext = gameHubContext;
            this.history = history;
            this.manifest = manifest;
            this.loader = loader;
        }

        public void AuthorizeRoom(string gameCode, string hostCode) =>
            GetGameAsHost(gameCode, hostCode).AuthorizeRoom();

        public void BeginFirstIntermission(string gameCode, string connectionId, int version) =>
            GetVotingGame(gameCode, version).BeginFirstIntermission(connectionId);

        public Task<CategoryPollState> OpenRoundPollAsync(string gameCode, string connectionId, int version,
            OpenRoundPollRequest request) =>
            GetVotingGame(gameCode, version).OpenRoundPollAsync(connectionId, request, history, manifest, loader);

        public Guid RegisterHistoryGame(string gameCode, string hostCode, bool? saveStats = null)
        {
            var game = GetGameAsHost(gameCode, hostCode);
            game.EnableHistory(saveStats);
            return game.HistoryId;
        }

        public bool SavesStats(string gameCode) => GetGame(gameCode) is { RoomId: not null, SaveStats: true };

        internal bool IsConnectedHost(string gameCode, string hostCode) =>
            GetGame(gameCode)?.HasConnectedHost(hostCode) == true;

        internal string GetHistoryRoom(string gameCode) => GetGame(gameCode)?.RoomId;

        public bool HasHistory(string gameCode) => GetHistoryRoom(gameCode) != null;

        public bool IsHost(string gameCode, string connectionId) => GetGame(gameCode)?.IsHost(connectionId) == true;

        public async Task<RoomPlayer[]> GetLobbyRosterAsync(string gameCode)
        {
            var room = GetHistoryRoom(gameCode);
            return room == null ? [] : await history.GetRosterAsync(room);
        }

        public async Task ConnectRosterPlayerAsync(string connectionId, string gameCode, string team, Guid rosterId, string playerId)
        {
            var game = GetGame(gameCode);
            var player = Array.Find(await GetLobbyRosterAsync(gameCode), entry => entry.Id == rosterId)
                ?? throw new ArgumentException("Player is unavailable in this room.");
            if (!Guid.TryParse(playerId, out _)) throw new ArgumentException("Invalid player identity.");
            connectionToGameDictionary[connectionId] = gameCode;
            await game.ConnectPlayerAsync(connectionId, team, player.Name, playerId, player);
        }

        public Task RemovePlayerAsync(string gameCode, string connectionId, Guid slot) =>
            (GetGame(gameCode) ?? throw new HubException("Game unavailable.")).RemovePlayerAsync(connectionId, slot);

        public void RecordAnswer(string gameCode, string connectionId, string playerId, string team, bool correct)
        {
            var game = GetGame(gameCode);
            if (game?.RoomId != null && game.IsHost(connectionId))
                game.RecordAnswer(playerId, team, correct);
        }

        public async Task ConnectHostAsync(string connectionId, string gameCode, string hostCode)
        {
            Game game = this.GetGameAsHost(gameCode, hostCode);

            connectionToGameDictionary[connectionId] = gameCode;
            
            await game.ConnectHostAsync(connectionId);
        }

        public async Task ConnectPlayerLobbyAsync(string connectionId, string gameCode, string playerId = null)
        {
            Game game = this.GetGame(gameCode);
            if (game == null) return;

            connectionToGameDictionary[connectionId] = gameCode;
            
            await game.ConnectPlayerLobbyAsync(connectionId, playerId);
        }

        public async Task ConnectPlayerAsync(string connectionId, string gameCode, string team, string name, string playerId = null)
        {
            Game game = this.GetGame(gameCode);
            if (game == null) return;

            connectionToGameDictionary[connectionId] = gameCode;
            
            await game.ConnectPlayerAsync(connectionId, team, name, playerId);
        }

        public async Task RemoveUserAsync(string connectionId)
        {
            if (!connectionToGameDictionary.TryRemove(connectionId, out string gameCode))
            {
                return;
            }

            Game game = this.GetGame(gameCode);
            if (game != null)
            {
                await game.RemoveUserAsync(connectionId);
                if (game.IsEmptyGame)
                {
                    if (this.games.TryRemove(gameCode, out var removedGame))
                    {
                        removedGame.Dispose();
                    }
                }
            }
        }

        public async Task ResetBuzzerAsync(string gameCode)
        {
            Game game = this.GetGame(gameCode);
            if (game == null) return;
            await game.ResetBuzzerAsync();
        }

        public async Task ActivateBuzzerAsync(string gameCode)
        {
            Game game = this.GetGame(gameCode);
            if (game == null) return;
            await game.ActivateBuzzerAsync();
        }

        public void BuzzIn(string gameCode, string connectionId, int timeInMilliseconds, int handicapInMilliseconds, string playerId = null)
        {
            Game game = this.GetGame(gameCode);
            if (game == null) return;
            game.BuzzIn(connectionId, timeInMilliseconds, handicapInMilliseconds, playerId);
        }
        public async Task StartRoundAsync(string gameCode, GameRound round, string connectionId = null)
        {
            Game game = this.GetGame(gameCode);
            if (game == null) return;
            await game.StartRoundAsync(round, connectionId);
        }

        public async Task ShowClueAsync(string gameCode, string connectionId, CategoryClue clue, bool final = false)
        {
            Game game = this.GetGame(gameCode);
            if (game == null || !game.IsHost(connectionId))
                throw new HubException("Only a connected host can reveal a clue.");

            await game.ShowClueAsync(clue);
            if (final) await game.ShowFinalJeffpardyClueAsync();
        }

        public Task ClearClueAsync(string gameCode, string connectionId) =>
            GetGame(gameCode)?.ClearClueAsync(connectionId) ?? Task.CompletedTask;

        public Task SetDailyDoublePhaseAsync(string gameCode, string connectionId, string team, bool answering) =>
            GetGame(gameCode)?.SetDailyDoublePhaseAsync(connectionId, team, answering) ?? Task.CompletedTask;

        public async Task BroadcastScoresAsync(string gameCode, Dictionary<string, int> scores)
        {
            Game game = this.GetGame(gameCode);
            if (game == null) return;
            await game.BroadcastScoresAsync(scores);
        }

        public async Task EndGameAsync(string gameCode, Dictionary<string, int> scores)
        {
            Game game = this.GetGame(gameCode);
            if (game == null) return;
            await game.EndGameAsync(scores);
            if (game.CompleteHistory() is { } completed)
                await history.SaveGameAsync(game.RoomId, completed);
        }

        public async Task StartFinalJeffpardyAsync(string gameCode, Dictionary<string, int> scores)
        {
            Game game = this.GetGame(gameCode);
            if (game == null) return;

            // TODO: Send in max bets
            await game.StartFinalJeffpardyAsync(scores);
        }

        public async Task<bool> SubmitWagerAsync(string gameCode, string connectionId, int wager, string playerId = null)
        {
            Game game = this.GetGame(gameCode);
            if (game == null) return false;
            return await game.SubmitWagerAsync(connectionId, wager, playerId);
        }

        public async Task<bool> SubmitAnswerAsync(string gameCode, string connectionId, string answer, int timeInMilliseconds, string playerId = null)
        {
            Game game = this.GetGame(gameCode);
            if (game == null) return false;
            return await game.SubmitAnswerAsync(connectionId, answer, timeInMilliseconds, playerId);
        }

        public async Task ShowFinalJeffpardyClueAsync(string gameCode)
        {
            Game game = this.GetGame(gameCode);
            if (game == null) return;
            await game.ShowFinalJeffpardyClueAsync();
        }

        public async Task EndFinalJeffpardyAsync(string gameCode)
        {
            Game game = this.GetGame(gameCode);
            if (game == null) return;
            await game.EndFinalJeffpardyAsync();
        }


        public CategoryPollState GetCategoryPoll(string gameCode, string connectionId, int version) =>
            version == CategoryPoll.Version
                ? GetGame(gameCode)?.GetCategoryPoll(connectionId) ?? new(CategoryPoll.Version, null)
                : new(CategoryPoll.Version, null);

        public Task<CategoryPollState> OpenCategoryPollAsync(string gameCode, string connectionId, int version,
            OpenCategoryPollRequest request) =>
            GetVotingGame(gameCode, version).OpenCategoryPollAsync(connectionId, request, history);

        public CategoryBallotResult CastCategoryBallot(string gameCode, string connectionId, int version, Guid pollId,
            string optionId) =>
            GetVotingGame(gameCode, version).CastCategoryBallot(connectionId, pollId, optionId);

        public Task<CategoryPollConfirmation> ConfirmCategoryPollAsync(string gameCode, string connectionId, int version,
            Guid pollId, string[] winnerIds) =>
            GetVotingGame(gameCode, version).ConfirmCategoryPollAsync(connectionId, pollId, winnerIds);

        public Task<CategoryPollState> CancelCategoryPollAsync(string gameCode, string connectionId, int version, Guid pollId) =>
            GetVotingGame(gameCode, version).CancelCategoryPollAsync(connectionId, pollId);

        private Game GetVotingGame(string gameCode, int version)
        {
            if (version != CategoryPoll.Version) throw new HubException("Unsupported category voting version.");
            return GetGame(gameCode) ?? throw new HubException("Game is unavailable.");
        }

        private Game GetGame(string gameCode)
        {
            if (string.IsNullOrEmpty(gameCode)) return null;
            gameCode = gameCode.ToUpperInvariant();

            games.TryGetValue(gameCode, out Game game);

            return game;
        }

        private Game GetGameAsHost(string gameCode, string hostCode)
        {
            gameCode = gameCode.ToUpperInvariant();
            hostCode = hostCode.ToUpperInvariant();

            var game = games.GetOrAdd(gameCode, code => new Game(this.gameHubContext, code, hostCode));

            if (game.HostCode != hostCode)
            {
                throw new ArgumentException("Incorrect HostCode");
            }

            return game;
        }
    }
}
