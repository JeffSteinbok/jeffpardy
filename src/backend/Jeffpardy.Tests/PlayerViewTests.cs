using System.Text.Json;
using Jeffpardy.Hubs;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;

namespace Jeffpardy.Tests;

public class PlayerViewTests
{
    private readonly Mock<IHubContext<GameHub>> context = new();
    private readonly Mock<IGroupManager> groups = new();
    private readonly Mock<IClientProxy> stream = new();
    private readonly Mock<ISingleClientProxy> client = new();
    private readonly GameCache cache;
    private static readonly BoardTransition Board = new("Board", -1, 0, [[100, null]], 0, false);
    private static readonly CategoryClue Clue = new() { Clue = "active text", Question = "secret answer" };
    private static readonly GameRound Round = new()
    {
        Categories = [new Category { Title = "Planets", Comment = "private notes",
            Clues = [Clue, new CategoryClue { Clue = "hidden text", Question = "hidden answer" }] }]
    };

    public PlayerViewTests()
    {
        var clients = new Mock<IHubClients>();
        context.SetupGet(c => c.Groups).Returns(groups.Object);
        context.SetupGet(c => c.Clients).Returns(clients.Object);
        clients.Setup(c => c.Client(It.IsAny<string>())).Returns(client.Object);
        clients.Setup(c => c.Groups(It.IsAny<IReadOnlyList<string>>())).Returns(Mock.Of<IClientProxy>());
        clients.Setup(c => c.Group(It.IsAny<string>())).Returns(Mock.Of<IClientProxy>());
        clients.Setup(c => c.Group("players:ABC")).Returns(stream.Object);
        var config = new ConfigurationBuilder().AddInMemoryCollection().Build();
        config["PlayerView:Enabled"] = "true";
        cache = new GameCache(context.Object, config: config);
    }

    private GameHub Hub(string id, GameCache? source = null) => new(source ?? cache, NullLogger<GameHub>.Instance)
    {
        Context = Mock.Of<HubCallerContext>(caller => caller.ConnectionId == id)
    };

    private PlayerView Last => Assert.IsType<PlayerView>(((object[])stream.Invocations.Last().Arguments[1])[0]);

    private JsonElement Sync => JsonSerializer.SerializeToElement(
        ((object[])client.Invocations.Last(i => (string)i.Arguments[0] == "playerSync").Arguments[1])[0]);

    [Fact]
    public async Task DisabledByDefaultEvenForHostAndRegisteredPlayer()
    {
        var disabled = new GameCache(context.Object);
        var host = Hub("h", disabled);
        var player = Hub("p", disabled);
        await host.ConnectHost("ABC", "pass");
        await player.ConnectPlayer("ABC", "Red", "Ada");
        await host.StartRound("ABC", Round);
        await Assert.ThrowsAsync<HubException>(() => host.PresentBoard("ABC", Board));
        await Assert.ThrowsAsync<HubException>(() => player.FollowGame("ABC"));
        await Assert.ThrowsAsync<HubException>(() => host.PresentMedia("ABC", "intro"));
        Assert.Empty(stream.Invocations);
        groups.Verify(g => g.AddToGroupAsync("p", "players:ABC", It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task MediaIsScopedAndOnlyActivePlaybackFollowsAPlayer()
    {
        var host = Hub("h");
        var player = Hub("p");
        var other = Hub("other");
        await host.ConnectHost("ABC", "pass");
        await other.ConnectHost("XYZ", "pass");
        await player.ConnectPlayer("ABC", "Red", "Ada");
        await Assert.ThrowsAsync<HubException>(() => player.PresentMedia("ABC", "intro"));
        await Assert.ThrowsAsync<HubException>(() => other.PresentMedia("ABC", "intro"));
        await Assert.ThrowsAsync<HubException>(() => host.PresentMedia("ABC", "private.mp3"));
        await host.PresentMedia("ABC", "intro");
        await player.FollowGame("ABC");
        Assert.Equal("intro", Sync.GetProperty("Media").GetProperty("Cue").GetString());
        await host.PresentMedia("ABC", "stop");
        await player.FollowGame("ABC");
        Assert.Equal(JsonValueKind.Null, Sync.GetProperty("Media").GetProperty("Cue").ValueKind);
        Assert.Equal(2, stream.Invocations.Count);
    }

    [Fact]
    public async Task RequiresRegisteredPlayerAndOnlySameGameHostCanPublish()
    {
        var host = Hub("h");
        var other = Hub("other");
        var player = Hub("p");
        await host.ConnectHost("ABC", "pass");
        await other.ConnectHost("DEF", "different");
        await host.StartRound("ABC", Round);
        await player.ConnectPlayerLobby("ABC");
        await Assert.ThrowsAsync<HubException>(() => player.FollowGame("ABC"));
        await player.ConnectPlayer("abc", "Red", "Ada");
        await player.FollowGame("ABC");
        await Assert.ThrowsAsync<HubException>(() => player.FollowGame("DEF"));
        await Assert.ThrowsAsync<HubException>(() => other.PresentBoard("ABC", Board));
        await Assert.ThrowsAsync<HubException>(() => player.PresentBoard("ABC", Board));
        await player.ShowClue("ABC", Clue);
        await player.StartRound("ABC", new GameRound());
        await host.PresentBoard("ABC", Board);
        Assert.Equal("Planets", Last.Board.Single().Title);
        groups.Verify(g => g.AddToGroupAsync("p", "players:ABC", It.IsAny<CancellationToken>()), Times.Once);
        Assert.False(await cache.SubmitAnswerAsync("DEF", "p", "private", 1));
    }

    [Fact]
    public async Task BoardDailyDoubleClueRevealAndReturnOnlyPublishVisibleFields()
    {
        var host = Hub("h");
        await host.ConnectHost("ABC", "host-secret");
        await host.StartRound("ABC", Round);
        await host.PresentBoard("ABC", Board);
        Assert.Equal(new int?[] { 100, null }, Last.Board.Single().Values);
        await host.PresentBoard("ABC", Board with { Phase = "DailyDouble", Column = 0, DailyDouble = true });
        Assert.Null(Last.Clue);
        Assert.Null(Last.Board);
        await host.ShowClue("ABC", Clue);
        await host.PresentBoard("ABC", Board with { Phase = "Clue", Column = 0, Value = 100 });
        Assert.Equal("active text", Last.Clue);
        Assert.Equal(100, Last.Value);
        Assert.Equal("Planets", Last.Category);
        foreach (var call in stream.Invocations)
        {
            var wire = JsonSerializer.Serialize(call.Arguments[1]);
            Assert.DoesNotContain("hidden", wire);
            Assert.DoesNotContain("secret", wire);
            Assert.DoesNotContain("private", wire);
        }
        await host.PresentBoard("ABC", Board with { Phase = "Question", Column = 0 });
        Assert.Equal("secret answer", Last.Answer);
        await host.PresentBoard("ABC", Board with { Cells = [[null, null]] });
        Assert.Null(Last.Answer);
        Assert.Null(Last.Clue);
        Assert.Equal(5, Last.Revision);
    }

    [Fact]
    public async Task LateJoinSeeksAndExpiredMediaIsNotReplayed()
    {
        var clock = new Clock();
        using var game = new Game(context.Object, "ABC", "pass", clock, true);
        await game.ConnectHostAsync("h");
        await game.PresentMediaAsync("h", "intro");
        clock.Milliseconds = 2300;
        await game.ConnectPlayerAsync("p", "Red", "Ada", "id");
        await game.FollowAsync("p");
        Assert.Equal(2300, Sync.GetProperty("Media").GetProperty("ElapsedMs").GetInt64());
        clock.Milliseconds = 5500;
        await game.FollowAsync("p");
        Assert.Equal(JsonValueKind.Null, Sync.GetProperty("Media").GetProperty("Cue").ValueKind);
    }

    [Fact]
    public async Task ReconnectRestoresScoreWindowAndWinnerWithoutRestartingTheClock()
    {
        var clock = new Clock();
        using var game = new Game(context.Object, "ABC", "pass", clock, true);
        await game.ConnectHostAsync("h");
        await game.ConnectPlayerAsync("p", "Red", "Ada", "id");
        await game.StartRoundAsync(Round, "h");
        await game.BroadcastScoresAsync(new() { ["Red"] = 500 });
        await game.ShowClueAsync(Clue);
        await game.ActivateBuzzerAsync();
        await game.PresentAsync("h", Board with { Phase = "Clue", RemainingMs = 5000 });
        clock.Milliseconds += 1300;
        await game.RemoveUserAsync("p");
        await game.ConnectPlayerAsync("new", "Red", "Ada", "id");
        await game.FollowAsync("new");
        Assert.Equal(3700, Sync.GetProperty("View").GetProperty("RemainingMs").GetInt32());
        Assert.Equal(1300, Sync.GetProperty("Elapsed").GetInt32());
        Assert.Equal(500, Sync.GetProperty("Scores").GetProperty("Red").GetInt32());
        Assert.DoesNotContain("secret", Sync.ToString());
        game.BuzzIn("new", 1400, 0);
        await game.AssignWinnerAsync();
        await game.FollowAsync("new");
        Assert.True(Sync.GetProperty("Locked").GetBoolean());
        Assert.False(Sync.GetProperty("Active").GetBoolean());
        Assert.Equal("Ada", Sync.GetProperty("Winner").GetProperty("Name").GetString());
        Assert.Single(stream.Invocations);
    }

    [Fact]
    public async Task FinalRestoresReceiptsWithoutResponsesOrUnrevealedAnswer()
    {
        var host = Hub("h");
        var player = Hub("p");
        await host.ConnectHost("ABC", "pass");
        await player.ConnectPlayer("ABC", "Red", "Ada", "id");
        await host.StartRound("ABC", new GameRound { Id = 2, Categories = Round.Categories });
        await host.StartFinalJeffpardy("ABC", new() { ["Red"] = 500 });
        await host.PresentBoard("ABC", Board with { Phase = "FinalCategory" });
        Assert.Null(Last.Clue);
        await player.SubmitWager("ABC", 427);
        await host.ShowClue("ABC", Clue);
        await host.ShowFinalJeffpardyClue("ABC");
        await host.PresentBoard("ABC", Board with { Phase = "FinalClue" });
        await player.SubmitAnswer("ABC", "private response", 12);
        await host.EndFinalJeffpardy("ABC");
        await host.PresentBoard("ABC", Board with { Phase = "FinalTally", Team = "Red", Correct = true });
        var rejoined = Hub("new");
        await rejoined.ConnectPlayer("ABC", "Red", "Ada", "id");
        await rejoined.FollowGame("ABC");
        Assert.True(Sync.GetProperty("Wagered").GetBoolean());
        Assert.True(Sync.GetProperty("Answered").GetBoolean());
        Assert.True(Last.Correct);
        Assert.Equal("active text", Last.Clue);
        foreach (var wire in stream.Invocations.Select(call => JsonSerializer.Serialize(call.Arguments[1])).Append(Sync.ToString()))
        {
            Assert.DoesNotContain("\"Wager\":427", wire);
            Assert.DoesNotContain("private", wire);
            Assert.DoesNotContain("secret", wire);
            Assert.DoesNotContain("hidden", wire);
        }
    }

    private sealed class Clock : TimeProvider
    {
        public long Milliseconds;
        public override DateTimeOffset GetUtcNow() => DateTimeOffset.FromUnixTimeMilliseconds(Milliseconds);
    }
}
