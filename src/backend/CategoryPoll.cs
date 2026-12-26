using System;
using System.Collections.Generic;
using System.Linq;

namespace Jeffpardy;

public sealed record OpenCategoryPollRequest(int RoundId, Category[] Candidates, Category[] RetainedCategories,
    bool AllowHistoryReuse, int? DurationSeconds);
public sealed record OpenRoundPollRequest(Category[] Prepared, string FinalArchiveId,
    DateOnly? From = null, DateOnly? To = null, bool AllowPreviouslyPlayed = false);
public sealed record CategoryPollOption(string Id, string Title, string[] Titles = null);
public sealed record CategoryPollSnapshot(Guid Id, int RoundId, string Status, DateTimeOffset ClosesAt,
    long RemainingMilliseconds, int WinnerSlots, CategoryPollOption[] Options, bool CanVote, string AcceptedOptionId,
    string[] WinnerIds, int[] Counts, bool AllowHistoryReuse);
public sealed record CategoryPollState(int Version, CategoryPollSnapshot Poll);
public sealed record CategoryBallotResult(string Status, CategoryPollState State);
public sealed record CategoryPollConfirmation(CategoryPollState State, Category[] Winners);

internal sealed class CategoryPoll(int roundId, Category[][] choices, Category[] retainedCategories,
    bool allowHistoryReuse, DateTimeOffset closesAt)
{
    public const int Version = 1;
    public const int CategorySlots = 2;
    private readonly int winnerSlots = choices[0].Length == 1 ? CategorySlots : 1;
    public const int DefaultSeconds = 20;
    public const int MaxCandidates = 8;

    public Guid Id { get; } = Guid.NewGuid();
    public int RoundId { get; } = roundId;
    public Category[] RetainedCategories { get; } = retainedCategories;
    public string[] WinnerIds { get; private set; }

    private readonly CategoryPollOption[] options = choices.Select((choice, index) =>
    {
        var titles = choice.Select(category => category.Title).ToArray();
        var id = index.ToString(System.Globalization.CultureInfo.InvariantCulture);
        return titles.Length == 1 ? new CategoryPollOption(id, titles[0])
            : new CategoryPollOption(id, string.Join(" • ", titles), titles);
    }).ToArray();
    private readonly Dictionary<string, int> ballots = new();
    private readonly int[] counts = new int[choices.Length];

    public bool IsOpen(DateTimeOffset now) => WinnerIds == null && now < closesAt;

    public CategoryPollSnapshot Snapshot(DateTimeOffset now, string playerId, bool host) =>
        new(Id, RoundId, WinnerIds != null ? "confirmed" : IsOpen(now) ? "open" : "closed", closesAt,
            Math.Max(0, (long)Math.Ceiling((closesAt - now).TotalMilliseconds)), winnerSlots, options, playerId != null,
            playerId != null && ballots.TryGetValue(playerId, out int vote) ? options[vote].Id : null,
            WinnerIds, host && !IsOpen(now) ? counts.ToArray() : null, allowHistoryReuse);

    public string Vote(DateTimeOffset now, string playerId, string optionId)
    {
        if (ballots.ContainsKey(playerId)) return "alreadyVoted";
        if (!IsOpen(now)) return "closed";
        var index = Array.FindIndex(options, option => option.Id == optionId);
        if (index < 0) return "invalidOption";
        ballots.Add(playerId, index);
        counts[index]++;
        return "accepted";
    }

    public Category[] Confirm(DateTimeOffset now, string[] winnerIds)
    {
        if (IsOpen(now))
            throw new Microsoft.AspNetCore.SignalR.HubException("Voting is still open.");

        if (WinnerIds == null)
        {
            var ranked = Enumerable.Range(0, options.Length).OrderByDescending(index => counts[index]).ToArray();
            var cutoff = counts[ranked[winnerSlots - 1]];
            var chosen = ranked.Where(index => winnerIds?.Contains(options[index].Id) == true).ToArray();
            if (winnerIds?.Length != winnerSlots || chosen.Length != winnerSlots ||
                chosen.Any(index => counts[index] < cutoff) ||
                ranked.Any(index => counts[index] > cutoff && !chosen.Contains(index)))
                throw new Microsoft.AspNetCore.SignalR.HubException(winnerSlots == 1
                    ? "Choose one board with the most votes."
                    : "Choose two winners from the highest vote totals, resolving any tie at the cutoff.");
            WinnerIds = chosen.Select(index => options[index].Id).ToArray();
        }

        return Winners();
    }

    private Category[] Winners() =>
        WinnerIds.SelectMany(id => choices[Array.FindIndex(options, option => option.Id == id)]).ToArray();

    public bool MatchesRound(GameRound round)
    {
        if (round?.Id != RoundId || WinnerIds == null || round.Categories == null ||
            !round.Categories.All(HasCategoryIdentity)) return false;

        var expected = Winners().Concat(RetainedCategories).ToArray();
        if (!round.Categories.Select(HistoryIdentity.CategoryId).SequenceEqual(expected.Select(HistoryIdentity.CategoryId)))
            return false;

        // Archive IDs alone do not prove that all six winning columns were kept intact.
        return winnerSlots != 1 || round.Categories.Zip(expected).All(pair =>
            pair.First.Title == pair.Second.Title &&
            pair.First.Clues.Select(c => (c.Clue, c.Question))
                .SequenceEqual(pair.Second.Clues.Select(c => (c.Clue, c.Question))));
    }

    public static bool HasCategoryIdentity(Category category) =>
        category?.Clues != null && category.Clues.All(clue => clue != null);

    public static bool IsPlayable(Category category) => category != null &&
        !string.IsNullOrWhiteSpace(category.Title) && category.Title.Length <= 250 &&
        category.Clues is { Length: 5 } && category.Clues.All(clue =>
            clue != null && !string.IsNullOrWhiteSpace(clue.Clue) && !string.IsNullOrWhiteSpace(clue.Question));
}
