using Azure.Storage.Blobs;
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
