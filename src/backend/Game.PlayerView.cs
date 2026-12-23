using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.AspNetCore.SignalR;

namespace Jeffpardy;

// The host reports presentation transitions, never HTML, answers or a serialized board.
public record BoardTransition(string Phase, int Column, int Value, int?[][] Cells, int RemainingMs, bool DailyDouble,
    string Team = null, bool? Correct = null);
public record PublicColumn(string Title, int?[] Values);
public record PlayerView(long Revision, string Phase, int Round, PublicColumn[] Board, string Category,
    int? Value, bool DailyDouble, string Clue, string Answer, long RemainingMs, string Team, bool? Correct);

public record PlayerMedia(long Revision, string Cue, long StartedAt, long ElapsedMs, long DurationMs);

partial class Game
{
    internal bool PlayerViewEnabled { get; init; }
    // Game codes are normalized to upper case. Keep this namespace disjoint from all game groups.
    private string PlayerGroup => "players:" + GameCode;
    private PlayerView view;
    private long revision;
    private long deadline;
    private long activatedAt;
    private long finalShownAt;
    private readonly HashSet<string> wagers = [];
    private readonly HashSet<string> responses = [];
    private long Now => pollClock.GetUtcNow().ToUnixTimeMilliseconds();

    // Asset lengths rounded up to milliseconds. A missed stop can never make a
    // late follower replay an old effect, even while the host stays on a slide.
    private PlayerMedia media;

    private PlayerMedia CurrentMedia(long now)
    {
        if (media == null) return null;
        var elapsed = Math.Max(0, now - media.StartedAt);
        return elapsed >= media.DurationMs ? new(media.Revision, null, 0, 0, 0)
            : media with { ElapsedMs = elapsed };
    }

    internal Task PresentMediaAsync(string connectionId, string cue)
    {
        lock (_lock)
        {
            if (!PlayerViewEnabled || !hostConnections.Contains(connectionId))
                throw new HubException("Media unavailable.");
            var duration = cue switch
            {
                "intro" => 5406,
                "boardFill" => 3919,
                "dailyDouble" => 3331,
                "times-up" => 680,
                "finalJeffpardyReveal" => 1165,
                "finalJeopardy" => 32090,
                "stop" => 0,
                _ => throw new HubException("Unknown media.")
            };
            media = new((media?.Revision ?? 0) + 1, duration == 0 ? null : cue, Now, 0, duration);
            return gameHubContext.Clients.Group(PlayerGroup).SendAsync("playerMedia", media);
        }
    }

    internal Task PresentAsync(string connectionId, BoardTransition change)
    {
        lock (_lock)
        {
            if (!PlayerViewEnabled || !hostConnections.Contains(connectionId) || latestRound?.Categories == null)
                throw new HubException("Board unavailable.");

            var phase = change.Phase;
            var regular = currentPhase == GamePhase.Round && latestRound.Id != 2;
            var valid = phase switch
            {
                "CategoryReveal" or "Board" or "Intermission" or "DailyDouble" or "Clue" or "Question" => regular,
                "FinalCategory" => currentPhase == GamePhase.FinalJeffpardyWager,
                "FinalClue" => currentPhase == GamePhase.FinalJeffpardyClue,
                "FinalTally" => currentPhase == GamePhase.FinalJeffpardyEnded,
                "EndGame" => true,
                _ => false
            };
            if (!valid) return Task.CompletedTask;

            var categories = latestRound.Categories;
            if (phase == "Board" && (change.Cells?.Length != categories.Length ||
                change.Cells.Where((cells, i) => cells?.Length != categories[i].Clues?.Length).Any()))
                throw new HubException("Invalid board dimensions.");
            var board = phase == "Board"
                ? categories.Select((c, i) => new PublicColumn(c.Title, change.Cells[i])).ToArray() : null;
            var selected = phase is "DailyDouble" or "Clue" or "Question";
            var category = selected || phase == "CategoryReveal" ? categories.ElementAtOrDefault(change.Column)?.Title
                : phase is "FinalCategory" or "FinalClue" or "FinalTally" ? categories.FirstOrDefault()?.Title : null;
            var clue = phase is "Clue" or "Question" or "FinalClue" or "FinalTally" ? latestClue?.Clue : null;
            var answer = phase == "Question" ? latestClue?.Question : null;
            var remaining = phase is "Clue" or "FinalClue" ? Math.Clamp(change.RemainingMs, 0, 60000) : 0;
            var team = change.Team != null && permanentTeamNames.Contains(change.Team) ? change.Team : null;
            deadline = Now + remaining;
            view = new(++revision, phase, latestRound.Id, board, category, selected ? change.Value : null,
                selected && change.DailyDouble, clue, answer, remaining, team, phase == "FinalTally" ? change.Correct : null);
            return gameHubContext.Clients.Group(PlayerGroup).SendAsync("playerView", view);
        }
    }

    internal async Task FollowAsync(string connectionId)
    {
        lock (_lock)
        {
            if (!PlayerViewEnabled || ResolvePlayer(connectionId, null) == null)
                throw new HubException("Join this game first.");
        }
        await gameHubContext.Groups.AddToGroupAsync(connectionId, PlayerGroup);
        Task sync;
        lock (_lock)
        {
            var player = ResolvePlayer(connectionId, null) ?? throw new HubException("Player disconnected.");
            var id = player.PlayerId;
            var now = Now;
            var winner = isBuzzerActive ? null : winningBuzzerUser;
            sync = gameHubContext.Clients.Client(connectionId).SendAsync("playerSync", new
            {
                View = view == null ? null : view with { RemainingMs = winner == null ? Math.Max(0, deadline - now) : 0 },
                ServerNow = now,
                Media = CurrentMedia(now),
                Scores = latestScores,
                Active = isBuzzerActive,
                Elapsed = isBuzzerActive ? now - activatedAt : 0,
                Locked = buzzerWinnerTeams.Contains(player.Team),
                Winner = winner,
                WinningTime = winner == null ? 0 : winningBuzzerTimeInMilliseconds,
                Wagered = wagers.Contains(id),
                Answered = responses.Contains(id),
                FinalElapsed = finalShownAt == 0 ? 0 : now - finalShownAt
            });
        }
        await sync;
    }
}
