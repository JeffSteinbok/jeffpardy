using Azure.Storage.Blobs;
using Azure.Storage.Blobs.Models;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Jeffpardy.Hubs;
using Microsoft.AspNetCore.SignalR;
using Moq;

namespace Jeffpardy.Tests;

public class RoomHistoryTests
{
    [Fact]
    public async Task DisabledModeDoesNotResolveOrContactStorage()
    {
        var storage = new RoomHistoryStorage(null);
        var games = new GameCache(Mock.Of<IHubContext<GameHub>>(), storage);
        var controller = new RoomHistoryController(storage, games);

        Assert.False(storage.Enabled);
        Assert.IsType<NotFoundResult>(controller.Register(new("ABC123", "DEF456")));
        Assert.IsType<NotFoundResult>(await controller.LobbyRoster("ABC123"));
        Assert.IsType<NotFoundResult>(await controller.Roster());
        Assert.IsType<NotFoundResult>(await controller.History());
        Assert.IsType<NotFoundResult>(await controller.Rebuild());
    }

    [AzuriteFact]
    public async Task RebuildsFromAuthoritativeRecordsWithConcurrentGamesAndRetries()
    {
        Assert.Equal("UseDevelopmentStorage=true", Environment.GetEnvironmentVariable("JEFFPARDY_TEST_STATS_STORAGE"));
        var container = new BlobServiceClient("UseDevelopmentStorage=true")
            .GetBlobContainerClient("room-stats-test-" + Guid.NewGuid().ToString("N"));
        var storage = new RoomHistoryStorage(container, createContainer: true);

        const string room = "main";
        const string category = "archive:1/test.json/0";
        var day = new DateTimeOffset(2024, 1, 1, 0, 0, 0, TimeSpan.Zero);
        var first = new CompletedGame(Guid.NewGuid(), day, [],
        [
            new(0, category, "Test category", "clue-1", "Test clue", day, [], []),
            new(0, category, "Test category", "clue-2", "Other test clue", day, [], [new(null, "Test team", null)])
        ]);
        var second = new CompletedGame(Guid.NewGuid(), day.AddDays(1), [],
        [
            new(1, category, "Test category", "clue-1", "Test clue", day.AddDays(1), [], [])
        ]);

        try
        {
            await Task.WhenAll(storage.SaveGameAsync(room, first), storage.SaveGameAsync(room, second));
            await storage.SaveGameAsync(room, first);
            await storage.SaveGameAsync("other", first);
            await container.DeleteBlobAsync("rooms/main/category-index.json");

            var index = await storage.RebuildCategoryIndexAsync(room);
            var entry = Assert.Single(index);
            Assert.Equal(category, entry.Key);
            Assert.Equal(day.AddDays(1), entry.Value.LastPlayed);
            Assert.Equal(2, entry.Value.Count);
            Assert.Equal(new[] { first.Id, second.Id }.Order(), entry.Value.GameIds);
            Assert.Equal(1, (await storage.GetCategoryIndexAsync("other"))[category].Count);
            Assert.Equal(2, (await storage.GetGamesAsync(room)).Count);

            var saved = Assert.Single(await storage.GetGamesAsync(room), game => game.Id == first.Id);
            Assert.Null(Assert.Single(saved.Clues[1].Rulings).Correct);
            Assert.True(await storage.CorrectGameAsync(room, first.Id, game =>
            {
                game.Clues[1].Rulings[0] = new AnswerRuling(null, "Test team", true);
                return true;
            }));
            await storage.SaveGameAsync(room, first);
            saved = Assert.Single(await storage.GetGamesAsync(room), game => game.Id == first.Id);
            Assert.True(Assert.Single(saved.Clues[1].Rulings).Correct);
        }
        finally
        {
            await container.DeleteIfExistsAsync();
        }
    }

    [AzuriteFact]
    public async Task ArchiveDrawSkipsHistoryAndBoardWhileManualPickShowsLastPlayed()
    {
        var container = new BlobServiceClient("UseDevelopmentStorage=true")
            .GetBlobContainerClient("room-stats-test-" + Guid.NewGuid().ToString("N"));
        var storage = new RoomHistoryStorage(container, createContainer: true);
        var day = new DateTimeOffset(2024, 1, 1, 0, 0, 0, TimeSpan.Zero);
        var played = new ManifestCategory { Season = 1, FileName = "test.json", Index = 0 };
        var board = new ManifestCategory { Season = 1, FileName = "test.json", Index = 1 };
        var fresh = new ManifestCategory { Season = 1, FileName = "test.json", Index = 2 };
        var playedId = HistoryIdentity.Archive(played.Season, played.FileName, played.Index);
        var cache = new Mock<ISeasonManifestCache>();
        cache.SetupGet(value => value.JeopardyCategoryList).Returns([played, board, fresh]);
        var loader = new Mock<ICategoryLoader>();
        var expected = new Category { Title = "Unused" };
        loader.Setup(value => value.LoadCategoryAsync(fresh)).ReturnsAsync(expected);
        loader.Setup(value => value.LoadCategoryAsync(played.Season, played.FileName, played.Index))
            .ReturnsAsync(new Category { Title = "Played" });
        var controller = new CategoriesController(cache.Object, loader.Object, storage)
        {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() }
        };

        try
        {
            await storage.SaveGameAsync(HistoryIdentity.MainRoom, new CompletedGame(Guid.NewGuid(), day, [],
                [new(0, playedId, "Played", "played-clue", "Test clue", day, [], [])]));
            var excluded = Uri.EscapeDataString(HistoryIdentity.Archive(board.Season, board.FileName, board.Index));
            controller.Request.QueryString = new QueryString("?exclude=" + excluded);
            Assert.Same(expected, await controller.GetRandomCategory(RoundDescriptor.Jeffpardy));

            controller.Request.QueryString = new QueryString("?index=0");
            var manual = await controller.GetCategoryFromFilename(played.Season, played.FileName);
            Assert.Equal(day, manual.LastPlayed);

            await container.SetAccessPolicyAsync(PublicAccessType.Blob);
            await Assert.ThrowsAsync<InvalidOperationException>(() => storage.GetGamesAsync(HistoryIdentity.MainRoom));
        }
        finally
        {
            await container.DeleteIfExistsAsync();
        }
    }

    private sealed class AzuriteFactAttribute : FactAttribute
    {
        public AzuriteFactAttribute()
        {
            if (Environment.GetEnvironmentVariable("JEFFPARDY_TEST_STATS_STORAGE") != "UseDevelopmentStorage=true")
                Skip = "Start Azurite and set JEFFPARDY_TEST_STATS_STORAGE=UseDevelopmentStorage=true.";
        }
    }

    [Fact]
    public void CustomCategoryFingerprintIgnoresOrderCaseAndWhitespace()
    {
        var first = new CategoryClue { Clue = "A test clue", Question = "Test answer" };
        var second = new CategoryClue { Clue = "Another clue", Question = "Another answer" };
        var matching = new CategoryClue { Clue = " a test  clue ", Question = "TEST ANSWER" };

        Assert.Equal(HistoryIdentity.CategoryId(new Category { Clues = [first, second] }),
            HistoryIdentity.CategoryId(new Category { Clues = [second, matching] }));
    }
}
