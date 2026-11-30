using System;
using System.Linq;
using System.Threading.Tasks;
using Jeffpardy.Hubs;
using Microsoft.AspNetCore.SignalR;
using Moq;
using Xunit;

namespace Jeffpardy.Tests;

public class GameCategoryVotingTests
{
    private const string Host = "host";
    private readonly TestClock clock = new();
    private readonly Game game;

    public GameCategoryVotingTests()
    {
        var hub = new Mock<IHubContext<GameHub>> { DefaultValue = DefaultValue.Mock };
        game = new Game(hub.Object, "GAME", "SECRET", clock);
    }

    [Fact]
    public async Task BallotsArePrivateAndSurviveReconnectAndConcurrentRetries()
    {
        await ConnectAsync();
        await game.ConnectPlayerAsync("alice-tab", "Team A", "Alice", "alice");
        var opened = await game.OpenCategoryPollAsync(Host, Request(), new RoomHistoryStorage(null));
        Assert.Equal(1, opened.Version);
        Assert.Equal(20_000, opened.Poll.RemainingMilliseconds);
        Assert.False(opened.Poll.CanVote);
        Assert.Null(opened.Poll.Counts);
        var id = opened.Poll.Id;

        var votes = await Task.WhenAll(
            Task.Run(() => game.CastCategoryBallot("alice-live", id, "0")),
            Task.Run(() => game.CastCategoryBallot("alice-tab", id, "0")));
        Assert.Contains(votes, vote => vote.Status == "accepted");
        Assert.Contains(votes, vote => vote.Status == "alreadyVoted");
        Assert.Null(game.GetCategoryPoll("bob-live").Poll.AcceptedOptionId);
        Assert.Equal("invalidOption", game.CastCategoryBallot("bob-live", id, "missing").Status);
        Assert.Equal("notEligible", game.CastCategoryBallot("lobby", id, "0").Status);
        Assert.Equal("stalePoll", game.CastCategoryBallot("bob-live", Guid.NewGuid(), "0").Status);

        await game.RemoveUserAsync("alice-live");
        await game.RemoveUserAsync("alice-tab");
        await game.ConnectPlayerAsync("alice-rejoined", "Team A", "Alice", "alice");
        Assert.Equal("0", game.GetCategoryPoll("alice-rejoined").Poll.AcceptedOptionId);
        Assert.Equal("alreadyVoted", game.CastCategoryBallot("alice-rejoined", id, "1").Status);

        clock.Advance(20);
        Assert.Equal("closed", game.CastCategoryBallot("bob-live", id, "1").Status);
        Assert.Equal([1, 0, 0, 0], game.GetCategoryPoll(Host).Poll.Counts);
        Assert.Null(game.GetCategoryPoll("alice-rejoined").Poll.Counts);
    }

    [Fact]
    public async Task HostMustConfirmTopVoteGettersAndResolveTiesForSlots()
    {
        await ConnectAsync();
        await game.ConnectPlayerAsync("cara-live", "Team A", "Cara", "cara");
        await game.ConnectPlayerAsync("dev-live", "Team A", "Dev", "dev");
        var request = Request() with { DurationSeconds = 5 };
        var id = (await game.OpenCategoryPollAsync(Host, request, null)).Poll.Id;
        Assert.Equal("accepted", game.CastCategoryBallot("alice-live", id, "0").Status);
        game.CastCategoryBallot("bob-live", id, "0");
        game.CastCategoryBallot("cara-live", id, "1");
        game.CastCategoryBallot("dev-live", id, "2");
        var start = new GameRound { Id = 1, Categories = request.Candidates.Take(2).Concat(request.RetainedCategories).ToArray() };
        await Assert.ThrowsAsync<HubException>(() => game.StartRoundAsync(start, Host));
        await Assert.ThrowsAsync<HubException>(() => game.ConfirmCategoryPollAsync(Host, id, ["0", "1"]));

        clock.Advance(5);
        await Assert.ThrowsAsync<HubException>(() => game.ConfirmCategoryPollAsync("alice-live", id, ["0", "2"]));
        await Assert.ThrowsAsync<HubException>(() => game.ConfirmCategoryPollAsync(Host, id, ["1", "2"]));
        await Assert.ThrowsAsync<HubException>(() => game.ConfirmCategoryPollAsync(Host, id, ["0", "3"]));
        Assert.Null(game.GetCategoryPoll("bob-live").Poll.WinnerIds);

        var confirmed = await game.ConfirmCategoryPollAsync(Host, id, ["2", "0"]);
        Assert.Equal(["0", "2"], confirmed.State.Poll.WinnerIds);
        Assert.Equal(["0", "2"], game.GetCategoryPoll("bob-live").Poll.WinnerIds);
        Assert.Equal(confirmed.Winners, (await game.ConfirmCategoryPollAsync(Host, id, ["0", "1"])).Winners);
        await Assert.ThrowsAsync<HubException>(() => game.CancelCategoryPollAsync(Host, id));
        await Assert.ThrowsAsync<HubException>(() => game.StartRoundAsync(start, Host));

        start.Categories[1] = confirmed.Winners[1];
        await Assert.ThrowsAsync<HubException>(() => game.StartRoundAsync(start, "alice-live"));
        await game.StartRoundAsync(start, Host);
        Assert.Null(game.GetCategoryPoll("bob-live").Poll);
        await Assert.ThrowsAsync<HubException>(() => game.OpenCategoryPollAsync(Host, request, null));
    }

    [Fact]
    public async Task HostCanCancelOrChooseAnyTwoWhenNoVotesWereCast()
    {
        await ConnectAsync();
        var request = Request();
        await Assert.ThrowsAsync<HubException>(() => game.OpenCategoryPollAsync("alice-live", request, null));
        var canceledId = (await game.OpenCategoryPollAsync(Host, request, null)).Poll.Id;
        Assert.Null((await game.CancelCategoryPollAsync(Host, canceledId)).Poll);
        var id = (await game.OpenCategoryPollAsync(Host, request, null)).Poll.Id;
        Assert.Equal("stalePoll", game.CastCategoryBallot("alice-live", canceledId, "0").Status);
        clock.Advance(20);
        var confirmed = await game.ConfirmCategoryPollAsync(Host, id, ["3", "2"]);
        Assert.Equal(["2", "3"], confirmed.State.Poll.WinnerIds);
    }

    private async Task ConnectAsync()
    {
        await game.ConnectHostAsync(Host);
        await game.ConnectPlayerAsync("alice-live", "Team A", "Alice", "alice");
        await game.ConnectPlayerAsync("bob-live", "Team B", "Bob", "bob");
        await game.ConnectPlayerLobbyAsync("lobby");
        await game.StartRoundAsync(new GameRound { Id = 0, Categories = [MakeCategory("Previous round")] }, Host);
    }

    internal static OpenCategoryPollRequest Request() => new(1,
        new[] { "Alpha", "Beta", "Gamma", "Delta" }.Select(MakeCategory).ToArray(),
        new[] { "Retained 1", "Retained 2", "Retained 3", "Retained 4" }.Select(MakeCategory).ToArray(), false, null);

    private static Category MakeCategory(string title) => new()
    {
        Title = title,
        Clues = Enumerable.Range(1, 5).Select(number => new CategoryClue
        {
            Clue = $"{title} clue {number}",
            Question = $"{title} response {number}"
        }).ToArray()
    };

    private sealed class TestClock : TimeProvider
    {
        private DateTimeOffset now = DateTimeOffset.UnixEpoch;
        public override DateTimeOffset GetUtcNow() => now;
        public void Advance(int seconds) => now = now.AddSeconds(seconds);
    }
}
