using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.AspNetCore.SignalR;

namespace Jeffpardy;

partial class Game
{
    private CategoryPoll categoryPoll;
    private readonly TimeProvider pollClock;

    private string GetBallotIdentity(string connectionId)
    {
        // Only use the identity registered on this connection. Legacy registrations
        // use their transient connection ID and cannot restore a ballot.
        if (!connectionToPlayerId.TryGetValue(connectionId, out var playerId) ||
            playerId == connectionId)
            return null;

        return historyPlayers.TryGetValue(playerId, out var rosterPlayer) && rosterPlayer.Id != Guid.Empty
            ? "roster:" + rosterPlayer.Id : "player:" + playerId;
    }

    public bool CanUseHostControls(string connectionId)
    {
        lock (_lock)
            return (!roomAuthorized && RoomId == null && categoryPoll == null) || hostConnections.Contains(connectionId);
    }

    private void RequirePollHost(string connectionId)
    {
        if (!hostConnections.Contains(connectionId))
            throw new HubException("Only a connected host can manage a category poll.");
    }

    private CategoryPollState PollState(string connectionId) =>
        new(CategoryPoll.Version, categoryPoll?.Snapshot(pollClock.GetUtcNow(), GetBallotIdentity(connectionId),
            hostConnections.Contains(connectionId)));

    public CategoryPollState GetCategoryPoll(string connectionId)
    {
        lock (_lock)
            return connections.ContainsKey(connectionId) ? PollState(connectionId) : new(CategoryPoll.Version, null);
    }

    public async Task<CategoryPollState> OpenCategoryPollAsync(string connectionId, OpenCategoryPollRequest request,
        RoomHistoryStorage history)
    {
        lock (_lock) RequirePollHost(connectionId);

        var duration = request?.DurationSeconds ?? CategoryPoll.DefaultSeconds;
        if (request?.Candidates is not { Length: >= CategoryPoll.CategorySlots and <= CategoryPoll.MaxCandidates } ||
            request.RetainedCategories is not { Length: <= 4 } || duration is < 5 or > 120)
            throw new HubException("Choose 2–8 candidates, retain up to four categories, and use a duration from 5 to 120 seconds.");

        var allCategories = request.Candidates.Concat(request.RetainedCategories).ToArray();
        if (!request.Candidates.All(CategoryPoll.IsPlayable) ||
            !request.RetainedCategories.All(CategoryPoll.HasCategoryIdentity))
            throw new HubException("Every candidate needs a title and five complete clues. Retained categories must have a clue list.");
        if (request.Candidates.Select(category => category.Title.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase).Count() != request.Candidates.Length)
            throw new HubException("Give each candidate a distinct title so players can tell them apart.");

        var candidateIds = request.Candidates.Select(HistoryIdentity.CategoryId).ToArray();
        var categoryIds = allCategories.Select(HistoryIdentity.CategoryId).ToArray();
        if (categoryIds.Distinct(StringComparer.Ordinal).Count() != categoryIds.Length)
            throw new HubException("Each candidate and retained category must be distinct.");

        if (history?.Enabled == true && RoomId != null && !request.AllowHistoryReuse)
        {
            var index = await history.GetCategoryIndexAsync(RoomId);
            var repeats = request.Candidates.Where((_, i) => index.ContainsKey(candidateIds[i])).Select(category => category.Title);
            var titles = string.Join(", ", repeats);
            if (titles.Length > 0)
                throw new HubException("Previously played categories: " + titles + ". Remove them or enable room-history reuse.");
        }

        CategoryPollState result;
        lock (_lock)
        {
            RequirePollHost(connectionId);
            if (roomAuthorized || categoryPoll != null || currentPhase != GamePhase.Round || latestRound?.Id != 0 || request.RoundId != 1)
                throw new HubException("A poll can only be opened for Super Jeffpardy before that round starts.");

            if (latestRound.Categories?.Any(category => CategoryPoll.HasCategoryIdentity(category) &&
                candidateIds.Contains(HistoryIdentity.CategoryId(category))) == true)
                throw new HubException("Choose candidates outside the current board.");

            categoryPoll = new CategoryPoll(request.RoundId, request.Candidates.Select(category => new[] { category }).ToArray(),
                request.RetainedCategories,
                request.AllowHistoryReuse, pollClock.GetUtcNow().AddSeconds(duration));
            result = PollState(connectionId);
        }
        await NotifyCategoryPollAsync();
        return result;
    }

    public CategoryBallotResult CastCategoryBallot(string connectionId, Guid pollId, string optionId)
    {
        lock (_lock)
        {
            var playerId = GetBallotIdentity(connectionId);
            var status = playerId == null ? "notEligible" : categoryPoll?.Id != pollId
                ? "stalePoll" : categoryPoll.Vote(pollClock.GetUtcNow(), playerId, optionId);
            return new(status, GetCategoryPoll(connectionId));
        }
    }

    public async Task<CategoryPollConfirmation> ConfirmCategoryPollAsync(string connectionId, Guid pollId, string[] winnerIds)
    {
        CategoryPollConfirmation result;
        lock (_lock)
        {
            RequirePollHost(connectionId);
            if (categoryPoll?.Id != pollId) throw new HubException("This category poll has changed.");
            var winners = categoryPoll.Confirm(pollClock.GetUtcNow(), winnerIds);
            result = new(PollState(connectionId), winners);
        }
        await NotifyCategoryPollAsync();
        return result;
    }

    public async Task<CategoryPollState> CancelCategoryPollAsync(string connectionId, Guid pollId)
    {
        lock (_lock)
        {
            RequirePollHost(connectionId);
            if (categoryPoll?.Id != pollId || categoryPoll.WinnerIds != null)
                throw new HubException("Only the current unconfirmed poll can be canceled.");
            categoryPoll = null;
        }
        await NotifyCategoryPollAsync();
        return GetCategoryPoll(connectionId);
    }

    private Task NotifyCategoryPollAsync() =>
        gameHubContext.Clients.Group(GameCode).SendAsync("categoryPollChanged");
}
