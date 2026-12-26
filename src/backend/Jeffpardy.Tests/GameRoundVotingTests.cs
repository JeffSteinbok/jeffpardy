using Jeffpardy.Hubs;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Configuration;
using Moq;

namespace Jeffpardy.Tests;

public class GameRoundVotingTests
{
    private readonly Mock<IHubContext<GameHub>> hub = new() { DefaultValue = DefaultValue.Mock };
    private readonly Mock<ISeasonManifestCache> manifest = new();
    private readonly Mock<ICategoryLoader> loader = new();
    private readonly TestClock clock = new();
    private readonly OpenRoundPollRequest request = new(Board("Prepared"), "archive:1/super/6");
    private readonly Game game;

    public GameRoundVotingTests()
    {
        game = new Game(hub.Object, "ABC123", "DEF456", clock);
        var pool = Enumerable.Range(0, 9).Select(i => new ManifestCategory
        {
            Season = 1, FileName = "super", Index = i, Title = $"Alternative {i}"
        }).ToArray();
        manifest.SetupGet(m => m.DoubleJeopardyCategoryList).Returns(pool);
        loader.Setup(l => l.LoadCategoryAsync(It.IsAny<ManifestCategory>())).ReturnsAsync((ManifestCategory entry) =>
            Category(entry.Title, HistoryIdentity.Archive(entry.Season, entry.FileName, entry.Index)));
        request.Prepared[0].ArchiveId = "archive:1/super/7";
    }

    private static Category Category(string title, string? id = null) => new()
    {
        Title = title, ArchiveId = id,
        Clues = Enumerable.Range(1, 5).Select(i => new CategoryClue
        {
            Clue = $"{title} clue {i}", Question = $"Response {i}"
        }).ToArray()
    };

    private static Category[] Board(string prefix) =>
        Enumerable.Range(0, 6).Select(i => Category($"{prefix} {i}")).ToArray();

    private static GameRound First() => new() { Id = 0, Categories = [Category("First", "archive:1/super/8")] };

    private async Task Prepare()
    {
        await game.ConnectHostAsync("host");
        await game.ConnectPlayerAsync("alice", "A", "Alice", "identity");
        await game.ConnectPlayerAsync("bob", "B", "Bob", "other");
        await game.StartRoundAsync(First(), "host");
    }

    private Task<CategoryPollState> Open() =>
        game.OpenRoundPollAsync("host", request, null, manifest.Object, loader.Object);

    [Fact]
    public async Task OnlyRoomHostAtFirstIntermissionCanOpen()
    {
        await Prepare();
        Assert.Throws<HubException>(() => game.BeginFirstIntermission("host"));
        await Assert.ThrowsAsync<HubException>(Open);
        game.AuthorizeRoom();
        await Assert.ThrowsAsync<HubException>(Open);
        Assert.Throws<HubException>(() => game.BeginFirstIntermission("alice"));
        game.BeginFirstIntermission("host");
        await Assert.ThrowsAsync<HubException>(() =>
            game.OpenRoundPollAsync("alice", request, null, manifest.Object, loader.Object));
        await Assert.ThrowsAsync<HubException>(() => game.OpenRoundPollAsync("host",
            request with { Prepared = [.. request.Prepared, Category("Extra")] }, null, manifest.Object, loader.Object));
        loader.VerifyNoOtherCalls();
        await game.StartRoundAsync(new GameRound { Id = 1, Categories = request.Prepared }, "host");
        Assert.Throws<HubException>(() => game.BeginFirstIntermission("host"));
        await Assert.ThrowsAsync<HubException>(Open);
    }

    [Fact]
    public async Task FilteredRegistrationAuthorizesWithoutStatsButHostCodeAloneDoesNot()
    {
        var storage = new RoomHistoryStorage(null);
        var games = new GameCache(hub.Object, storage, manifest.Object, loader.Object);
        await games.ConnectHostAsync("host", "ABC123", "DEF456");
        await games.StartRoundAsync("ABC123", First(), "host");
        Assert.Throws<HubException>(() => games.BeginFirstIntermission("ABC123", "host", 1));
        var config = new ConfigurationBuilder().AddInMemoryCollection().Build();
        var controller = new RoomHistoryController(storage, games, config);
        Assert.IsType<NotFoundResult>(controller.Register(new("ABC123", "DEF456")));
        config["AccessCode"] = Guid.NewGuid().ToString();
        Assert.IsType<ConflictResult>(controller.Register(new("ABC123", "BAD123")));
        Assert.IsType<OkObjectResult>(controller.Register(new("ABC123", "DEF456")));
        Assert.False(games.HasHistory("ABC123"));
        games.BeginFirstIntermission("ABC123", "host", 1);
        var poll = await games.OpenRoundPollAsync("ABC123", "host", 1, request);
        Assert.Equal(1, poll.Poll.WinnerSlots);
    }

    [Fact]
    public async Task AlternativeRespectsInclusiveDatesAndLeavesPreparedBoardAlone()
    {
        await Prepare();
        game.AuthorizeRoom();
        game.BeginFirstIntermission("host");
        var day = new DateOnly(2000, 1, 1);
        foreach (var entry in manifest.Object.DoubleJeopardyCategoryList)
            entry.AirDate = day.AddDays(5 - entry.Index).ToDateTime(TimeOnly.MinValue);
        var range = request with { From = day, To = day.AddDays(4) };
        await Assert.ThrowsAsync<HubException>(() =>
            game.OpenRoundPollAsync("host", range, null, manifest.Object, loader.Object));
        Assert.Null(game.GetCategoryPoll("host").Poll);
        var state = await game.OpenRoundPollAsync("host", range with { To = day.AddDays(5) },
            null, manifest.Object, loader.Object);
        Assert.Equal(request.Prepared.Select(c => c.Title), state.Poll.Options[0].Titles);
        Assert.Equal(Board("Alternative").Reverse().Select(c => c.Title), state.Poll.Options[1].Titles);
    }

    [RoomHistoryTests.AzuriteFact]
    public async Task RoomHistoryStillExcludesPlayedCategoriesWhenSavingIsOff()
    {
        var container = new Azure.Storage.Blobs.BlobServiceClient("UseDevelopmentStorage=true")
            .GetBlobContainerClient("room-vote-" + Guid.NewGuid().ToString("N"));
        var storage = new RoomHistoryStorage(container, createContainer: true);
        var now = DateTimeOffset.UtcNow;
        try
        {
            await storage.SaveGameAsync("main", new CompletedGame(Guid.NewGuid(), now, [],
                [new PlayedClue(1, "archive:1/super/0", "Alternative 0", "id", "clue", now, [], [])]));
            game.EnableHistory(false);
            game.AuthorizeRoom();
            await Prepare();
            game.BeginFirstIntermission("host");
            // With one played category excluded, only five unused categories remain.
            await Assert.ThrowsAsync<HubException>(() =>
                game.OpenRoundPollAsync("host", request, storage, manifest.Object, loader.Object));
            Assert.Null(game.GetCategoryPoll("host").Poll);
            var retried = await game.OpenRoundPollAsync("host", request with { AllowPreviouslyPlayed = true },
                storage, manifest.Object, loader.Object);
            Assert.Equal(Board("Alternative").Select(c => c.Title), retried.Poll.Options[1].Titles);
            await game.CancelCategoryPollAsync("host", retried.Poll.Id);
            await game.StartRoundAsync(new GameRound { Id = 1, Categories = request.Prepared }, "host");
            Assert.False(game.SaveStats);
        }
        finally
        {
            await container.DeleteIfExistsAsync();
        }
    }

    [Theory]
    [InlineData(0, "0")]
    [InlineData(2, "1")]
    [InlineData(1, "1")]
    public async Task OneCompleteBoardWinsIncludingTiesAndNoVotes(int votes, string winner)
    {
        await Prepare();
        game.AuthorizeRoom();
        game.BeginFirstIntermission("host");
        var poll = (await Open()).Poll;
        await Assert.ThrowsAsync<HubException>(Open);
        Assert.Equal(2, poll.Options.Length);
        Assert.All(poll.Options, option => Assert.Equal(6, option.Titles.Length));
        Assert.Equal(request.Prepared.Select(c => c.Title), poll.Options[0].Titles);
        Assert.Equal(Board("Alternative").Select(c => c.Title), poll.Options[1].Titles.Order());
        Assert.DoesNotContain("clue", System.Text.Json.JsonSerializer.Serialize(poll));
        if (votes > 0)
        {
            Assert.Equal("accepted", game.CastCategoryBallot("alice", poll.Id, "1").Status);
            await game.RemoveUserAsync("alice");
            await game.ConnectPlayerAsync("back", "A", "Alice", "identity");
            Assert.Equal("1", game.GetCategoryPoll("back").Poll.AcceptedOptionId);
            Assert.Equal("alreadyVoted", game.CastCategoryBallot("back", poll.Id, "0").Status);
        }
        if (votes == 2) game.CastCategoryBallot("bob", poll.Id, "0");
        await Assert.ThrowsAsync<HubException>(() => game.ConfirmCategoryPollAsync("host", poll.Id, [winner]));
        clock.Advance();
        Assert.Null(game.GetCategoryPoll("bob").Poll.Counts);
        await Assert.ThrowsAsync<HubException>(() => game.ConfirmCategoryPollAsync("bob", poll.Id, [winner]));
        await Assert.ThrowsAsync<HubException>(() => game.ConfirmCategoryPollAsync("host", poll.Id, ["0", "1"]));
        if (votes == 1)
            await Assert.ThrowsAsync<HubException>(() => game.ConfirmCategoryPollAsync("host", poll.Id, ["0"]));

        var result = await game.ConfirmCategoryPollAsync("host", poll.Id, [winner]);
        Assert.Equal([winner], game.GetCategoryPoll("bob").Poll.WinnerIds);
        Assert.Equal(poll.Options.Single(o => o.Id == winner).Titles, result.Winners.Select(c => c.Title));
        Assert.Equal(result.Winners, (await game.ConfirmCategoryPollAsync("host", poll.Id, [winner])).Winners);
        await Assert.ThrowsAsync<HubException>(() =>
            game.StartRoundAsync(new GameRound { Id = 1, Categories = [.. result.Winners, Category("Extra")] }, "host"));
        var changed = result.Winners.ToArray();
        changed[0] = Category("Other", changed[0].ArchiveId);
        await Assert.ThrowsAsync<HubException>(() =>
            game.StartRoundAsync(new GameRound { Id = 1, Categories = changed }, "host"));
        await game.StartRoundAsync(new GameRound { Id = 1, Categories = result.Winners }, "host");
        Assert.Null(game.GetCategoryPoll("bob").Poll);
    }

    private sealed class TestClock : TimeProvider
    {
        private DateTimeOffset now = DateTimeOffset.UnixEpoch;
        public override DateTimeOffset GetUtcNow() => now;
        public void Advance() => now = now.AddSeconds(20);
    }
}
