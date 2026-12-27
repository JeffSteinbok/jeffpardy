using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Logging;
using System;
using System.Collections.Generic;
using System.Threading.Tasks;

namespace Jeffpardy.Hubs
{
    public class GameHub : Hub
    {
        private readonly GameCache gameCache;
        private readonly ILogger<GameHub> logger;

        public GameHub(GameCache gameCache, ILogger<GameHub> logger)
        {
            this.gameCache = gameCache;
            this.logger = logger;
        }

        public override async Task OnDisconnectedAsync(Exception exception)
        {
            await this.gameCache.RemoveUserAsync(Context.ConnectionId);
            await base.OnDisconnectedAsync(exception);
        }

        public async Task ConnectHost(string gameCode, string hostCode)
        {
            try
            {
                if (string.IsNullOrEmpty(gameCode)) { throw new ArgumentNullException("gameCode"); }
                if (string.IsNullOrEmpty(hostCode)) { throw new ArgumentNullException("hostCode"); }
                await this.gameCache.ConnectHostAsync(Context.ConnectionId, gameCode, hostCode);
            } catch (Exception ex)
            {
                logger.LogError(ex, "Error in ConnectHost for game {GameCode}", gameCode);
            }
        }
        // Keep the original one-argument lobby method available to native clients.
        public Task JoinPlayerLobby(string gameCode, string playerId) =>
            gameCache.ConnectPlayerLobbyAsync(Context.ConnectionId, gameCode, playerId);

        public async Task ConnectPlayerLobby(string gameCode)
        {
            try
            {
                if (string.IsNullOrEmpty(gameCode)) { throw new ArgumentNullException("gameCode"); }
                await this.gameCache.ConnectPlayerLobbyAsync(Context.ConnectionId, gameCode);
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Error in ConnectPlayerLobby for game {GameCode}", gameCode);
            }
        }

        public async Task ConnectPlayer(string gameCode, string team, string name, string playerId = null)
        {
            try
            {
                if (string.IsNullOrEmpty(gameCode)) { throw new ArgumentNullException("gameCode"); }
                if (string.IsNullOrEmpty(team)) { throw new ArgumentNullException("team"); }
                if (string.IsNullOrEmpty(name)) { throw new ArgumentNullException("name"); }
                await this.gameCache.ConnectPlayerAsync(Context.ConnectionId, gameCode, team, name, playerId);
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Error in ConnectPlayer for game {GameCode}", gameCode);
            }
        }

        public Task ConnectRosterPlayer(string gameCode, string team, Guid rosterId, string playerId) =>
            gameCache.ConnectRosterPlayerAsync(Context.ConnectionId, gameCode, team, rosterId, playerId);

        public Task RemovePlayer(string gameCode, Guid slot) =>
            gameCache.RemovePlayerAsync(gameCode, Context.ConnectionId, slot);

        public void RecordAnswer(string gameCode, string playerId, string team, bool correct) =>
            gameCache.RecordAnswer(gameCode, Context.ConnectionId, playerId, team, correct);

        public async Task ResetBuzzer(string gameCode)
        {
            try
            {
                if (string.IsNullOrEmpty(gameCode)) { throw new ArgumentNullException("gameCode"); }
                if (!gameCache.IsHost(gameCode, Context.ConnectionId)) return;
                await this.gameCache.ResetBuzzerAsync(gameCode);
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Error in ResetBuzzer for game {GameCode}", gameCode);
            }
        }

        public async Task ActivateBuzzer(string gameCode)
        {
            try
            {
                if (string.IsNullOrEmpty(gameCode)) { throw new ArgumentNullException("gameCode"); }
                if (!gameCache.IsHost(gameCode, Context.ConnectionId)) return;
                await this.gameCache.ActivateBuzzerAsync(gameCode);
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Error in ActivateBuzzer for game {GameCode}", gameCode);
            }
        }

        public void BuzzIn(string gameCode, int timeInMillisenconds, int handicapInMilliseconds, string playerId = null)
        {
            try
            {
                if (string.IsNullOrEmpty(gameCode)) { throw new ArgumentNullException("gameCode"); }
                gameCache.BuzzIn(gameCode, Context.ConnectionId, timeInMillisenconds, handicapInMilliseconds, playerId);
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Error in BuzzIn for game {GameCode}", gameCode);
            }
        }

        public async Task StartRound(string gameCode, GameRound round)
        {
            try
            {
                if (string.IsNullOrEmpty(gameCode)) { throw new ArgumentNullException("gameCode"); }
                await gameCache.StartRoundAsync(gameCode, round, Context.ConnectionId);
            }
            catch (HubException)
            {
                throw;
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Error in StartRound for game {GameCode}", gameCode);
            }
        }

        public CategoryPollState GetCategoryPoll(string gameCode, int version) =>
            gameCache.GetCategoryPoll(gameCode, Context.ConnectionId, version);

        public void BeginFirstIntermission(string gameCode, int version) =>
            gameCache.BeginFirstIntermission(gameCode, Context.ConnectionId, version);

        public Task<CategoryPollState> OpenRoundPoll(string gameCode, int version, OpenRoundPollRequest request) =>
            gameCache.OpenRoundPollAsync(gameCode, Context.ConnectionId, version, request);

        public Task<CategoryPollState> OpenCategoryPoll(string gameCode, int version, OpenCategoryPollRequest request) =>
            gameCache.OpenCategoryPollAsync(gameCode, Context.ConnectionId, version, request);

        public CategoryBallotResult CastCategoryBallot(string gameCode, int version, Guid pollId, string optionId) =>
            gameCache.CastCategoryBallot(gameCode, Context.ConnectionId, version, pollId, optionId);

        public Task<CategoryPollConfirmation> ConfirmCategoryPoll(string gameCode, int version, Guid pollId, string[] winnerIds) =>
            gameCache.ConfirmCategoryPollAsync(gameCode, Context.ConnectionId, version, pollId, winnerIds);

        public Task<CategoryPollState> CancelCategoryPoll(string gameCode, int version, Guid pollId) =>
            gameCache.CancelCategoryPollAsync(gameCode, Context.ConnectionId, version, pollId);

        public async Task ShowClue(string gameCode, CategoryClue clue)
        {
            try
            {
                if (string.IsNullOrEmpty(gameCode)) { throw new ArgumentNullException("gameCode"); }
                await gameCache.ShowClueAsync(gameCode, Context.ConnectionId, clue);
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Error in ShowClue for game {GameCode}", gameCode);
            }
        }

        public Task ClearClue(string gameCode) =>
            gameCache.ClearClueAsync(gameCode, Context.ConnectionId);

        public Task SetDailyDoublePhase(string gameCode, string team, bool answering) =>
            gameCache.SetDailyDoublePhaseAsync(gameCode, Context.ConnectionId, team, answering);

        public async Task BroadcastScores(string gameCode, Dictionary<string, int> scores)
        {
            try
            {
                if (string.IsNullOrEmpty(gameCode)) { throw new ArgumentNullException("gameCode"); }
                if (!gameCache.IsHost(gameCode, Context.ConnectionId)) return;
                await gameCache.BroadcastScoresAsync(gameCode, scores);
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Error in BroadcastScores for game {GameCode}", gameCode);
            }
        }

        public async Task EndGame(string gameCode, Dictionary<string, int> scores)
        {
            try
            {
                if (string.IsNullOrEmpty(gameCode)) { throw new ArgumentNullException("gameCode"); }
                if (!gameCache.IsHost(gameCode, Context.ConnectionId)) return;
                await gameCache.EndGameAsync(gameCode, scores);
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Error in EndGame for game {GameCode}", gameCode);
                if (!string.IsNullOrEmpty(gameCode) && gameCache.SavesStats(gameCode))
                    throw new HubException("Could not save the completed game. Retry saving.");
            }
        }

        public async Task StartFinalJeffpardy(string gameCode, Dictionary<string, int> scores)
        {
            try {
                if (string.IsNullOrEmpty(gameCode)) { throw new ArgumentNullException("gameCode"); }
                if (!gameCache.IsHost(gameCode, Context.ConnectionId)) return;
                await gameCache.StartFinalJeffpardyAsync(gameCode, scores);
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Error in StartFinalJeffpardy for game {GameCode}", gameCode);
            }
        }

        public async Task SubmitWager(string gameCode, int wagerAmount, string playerId = null)
        {
            try
            {
                if (string.IsNullOrEmpty(gameCode)) { throw new ArgumentNullException("gameCode"); }
                bool recorded = await gameCache.SubmitWagerAsync(gameCode, Context.ConnectionId, wagerAmount, playerId);
                if (!recorded)
                {
                    logger.LogWarning(
                        "SubmitWager dropped for game {GameCode}: no player found for connection {ConnectionId} (likely a reconnect changed the connection id).",
                        gameCode, Context.ConnectionId);
                }
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Error in SubmitWager for game {GameCode}", gameCode);
            }
        }

        public async Task SubmitAnswer(string gameCode, string answer, int timeInMilliseconds, string playerId = null)
        {
            try
            {
                if (string.IsNullOrEmpty(gameCode)) { throw new ArgumentNullException("gameCode"); }
                bool recorded = await gameCache.SubmitAnswerAsync(gameCode, Context.ConnectionId, answer, timeInMilliseconds, playerId);
                if (!recorded)
                {
                    logger.LogWarning(
                        "SubmitAnswer dropped for game {GameCode}: no player found for connection {ConnectionId} (likely a reconnect changed the connection id).",
                        gameCode, Context.ConnectionId);
                }
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Error in SubmitAnswer for game {GameCode}", gameCode);
            }
        }

        // Publish the private preview before the argument-free player phase transition.
        // Final is the first (and only) category and clue of round 2.
        public Task RevealFinalClue(string gameCode, string clue, string question) =>
            gameCache.ShowClueAsync(gameCode, Context.ConnectionId, new CategoryClue
            {
                Clue = clue, Question = question, HistoryCategoryIndex = 0, HistoryClueIndex = 0
            }, final: true);

        // Retain the original two-call protocol for already-open host pages.
        public async Task ShowFinalJeffpardyClue(string gameCode)
        {
            try
            {
                if (string.IsNullOrEmpty(gameCode)) { throw new ArgumentNullException("gameCode"); }
                if (!gameCache.IsHost(gameCode, Context.ConnectionId)) return;
                await gameCache.ShowFinalJeffpardyClueAsync(gameCode);
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Error in ShowFinalJeffpardyClue for game {GameCode}", gameCode);
            }
        }

        public async Task EndFinalJeffpardy(string gameCode)
        {
            try
            {
                if (string.IsNullOrEmpty(gameCode)) { throw new ArgumentNullException("gameCode"); }
                if (!gameCache.IsHost(gameCode, Context.ConnectionId)) return;
                await gameCache.EndFinalJeffpardyAsync(gameCode);
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Error in EndFinalJeffpardy for game {GameCode}", gameCode);
            }
        }

    }
}
