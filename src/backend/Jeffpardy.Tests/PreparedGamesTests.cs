using Azure.Storage.Blobs;
using Jeffpardy.Hubs;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Configuration;
using Moq;
using System.Text.Json;

namespace Jeffpardy.Tests;

public class PreparedGamesTests
{
    private static readonly PreparedCategory Custom = new("Original", "Handmade", "2001-10-11", "custom",
        [new("First clue", "First response", 750, true), new("Second clue", "Second response", 900, false)], true);
    private static readonly PreparedBoard Board = new([new(0, "First", [Custom]), new(1, "Super", [Custom])],
        new("Final", "", "", "final", [new("Final clue", "Final response", null, false)], false));

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task AllRoutesRequireConfiguredAccessAndAnExistingConnectedHost(bool saveStats)
    {
        var hub = new Mock<IHubContext<GameHub>> { DefaultValue = DefaultValue.Mock };
        var games = new GameCache(hub.Object);
        var config = new ConfigurationBuilder().AddInMemoryCollection().Build();
        var store = new PreparedGameStore(new RoomHistoryStorage(Mock.Of<BlobContainerClient>()));
        var filter = new PreparedGameHostFilter(store, games, config);
        Assert.Equal(typeof(PreparedGameHostFilter), Assert.Single(typeof(PreparedGamesController)
            .GetCustomAttributes(typeof(ServiceFilterAttribute), false).Cast<ServiceFilterAttribute>()).ServiceType);
        IActionResult? Authorize(string access, string host, string code = "ABC123")
        {
            var http = new DefaultHttpContext();
            http.Request.Headers["X-Access-Code"] = access;
            http.Request.Headers["X-Host-Code"] = host;
            http.Request.Headers["X-Game-Code"] = code;
            var context = new AuthorizationFilterContext(new ActionContext(http, new(), new()), []);
            filter.OnAuthorization(context);
            return context.Result;
        }

        await games.ConnectHostAsync("connected", "ABC123", "SECRET");
        games.RegisterHistoryGame("ABC123", "SECRET", saveStats);
        Assert.IsType<UnauthorizedResult>(Authorize("", "SECRET"));
        config["AccessCode"] = "room";
        Assert.IsType<UnauthorizedResult>(Authorize("other", "SECRET"));
        Assert.IsType<UnauthorizedResult>(Authorize("room", "player"));
        Assert.IsType<UnauthorizedResult>(Authorize("room", "SECRET", "NEW123"));
        Assert.Null(Authorize("room", "SECRET"));
        Assert.Equal(saveStats, games.SavesStats("ABC123"));
    }

    [Fact]
    public async Task InvalidRequestsNeverReachStorage()
    {
        var controller = new PreparedGamesController(new(new RoomHistoryStorage(null)));
        foreach (var name in new[] { " ", "A\nB", new string('x', 101) })
            Assert.IsType<BadRequestResult>(await controller.Save(new(name, Board)));
        Assert.IsType<BadRequestResult>(await controller.Save(new("Valid", Board with { Rounds = [] })));
    }

    [RoomHistoryTests.AzuriteFact]
    public async Task PrivateRoomCopiesAreIndependentFromHistoryAndEachOther()
    {
        var container = new BlobServiceClient("UseDevelopmentStorage=true")
            .GetBlobContainerClient("prepared-test-" + Guid.NewGuid().ToString("N"));
        var storage = new RoomHistoryStorage(container, true);
        try
        {
            var player = await storage.SavePlayerAsync("main", new RoomPlayer(Guid.NewGuid(), "Synthetic"));
            var history = new CompletedGame(Guid.NewGuid(), DateTimeOffset.UtcNow, [], []);
            await storage.ImportGameAsync("main", history);
            var first = await storage.SavePreparedAsync("main", "Quiz ★", Board);
            var second = await storage.SavePreparedAsync("main", "Quiz ★", Board);
            Assert.NotEqual(first, second);
            Assert.Empty(await storage.ListPreparedAsync("other"));
            Assert.Null(await storage.LoadPreparedAsync("other", first));
            Assert.False(await storage.RemovePreparedAsync("other", first));
            var list = await storage.ListPreparedAsync("main");
            Assert.Equal(2, list.Length);
            Assert.All(list, item => Assert.Equal("Quiz ★", item.Title));
            Assert.DoesNotContain("response", JsonSerializer.Serialize(list));
            Assert.Equal(JsonSerializer.Serialize(Board), JsonSerializer.Serialize(await storage.LoadPreparedAsync("main", first)));
            Assert.True(await storage.RemovePreparedAsync("main", first));
            Assert.Equal(second, Assert.Single(await storage.ListPreparedAsync("main")).Id);
            Assert.Equal(player, Assert.Single(await storage.GetRosterAsync("main")));
            Assert.Equal(history.Id, Assert.Single(await storage.GetGamesAsync("main")).Id);
        }
        finally
        {
            await container.DeleteIfExistsAsync();
        }
    }
}
