using Azure.Storage.Blobs;
using Azure.Storage.Blobs.Models;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Jeffpardy.Hubs;
using Microsoft.AspNetCore.SignalR;
using Moq;
using System.Security.Cryptography;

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
    public async Task RosterHeaderFollowsTheRoomAcrossGamesAndRosterChanges()
    {
        const string header = "X-Jeffpardy-Room-Id";
        var container = new BlobServiceClient("UseDevelopmentStorage=true")
            .GetBlobContainerClient("room-id-" + Guid.NewGuid().ToString("N"));
        var storage = new RoomHistoryStorage(container, createContainer: true);
        var hub = new Mock<IHubContext<GameHub>> { DefaultValue = DefaultValue.Mock };
        var games = new GameCache(hub.Object, storage);
        RoomHistoryController Controller() => new(storage, games)
        {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() }
        };

        try
        {
            await games.ConnectHostAsync("guest-host", "GUEST1", "SECRET");
            foreach (var code in new[] { "GUEST1", "ABSENT", "bad" })
            {
                var guest = Controller();
                Assert.IsType<NotFoundResult>(await guest.LobbyRoster(code));
                Assert.False(guest.Response.Headers.ContainsKey(header));
            }
            Assert.False((await container.ExistsAsync()).Value);

            async Task<Guid> EmptyRoster(string code)
            {
                var controller = Controller();
                var ok = Assert.IsType<OkObjectResult>(await controller.LobbyRoster(code));
                Assert.Empty(Assert.IsType<RoomPlayer[]>(ok.Value));
                Assert.Equal("no-store", controller.Response.Headers.CacheControl.ToString());
                return Guid.ParseExact(Assert.Single(controller.Response.Headers[header])!, "D");
            }

            games.RegisterHistoryGame("ROOM01", "SECRET");
            games.RegisterHistoryGame("ROOM02", "SECRET", saveStats: false);
            var ids = await Task.WhenAll(EmptyRoster("ROOM01"), EmptyRoster("ROOM02"));
            Assert.NotEqual(Guid.Empty, ids[0]);
            Assert.Equal(ids[0], ids[1]);

            var player = await storage.SavePlayerAsync("main", new RoomPlayer(Guid.NewGuid(), "Sky"));
            var host = Controller();
            var result = Assert.IsType<OkObjectResult>(await host.Roster());
            Assert.Equal(player, Assert.Single(Assert.IsType<RoomPlayer[]>(result.Value)));
            Assert.Equal(ids[0].ToString("D"), Assert.Single(host.Response.Headers[header]));

            var reopened = new RoomHistoryStorage(container);
            Assert.Equal(ids[0], (await reopened.GetRosterWithIdAsync("main")).PublicId);
            var other = await reopened.GetRosterWithIdAsync("other");
            Assert.NotEqual(Guid.Empty, other.PublicId);
            Assert.NotEqual(ids[0], other.PublicId);

            await container.GetBlobClient("rooms/main/public-id.json")
                .UploadAsync(BinaryData.FromObjectAsJson(Guid.Empty), overwrite: true);
            var failed = Controller();
            await Assert.ThrowsAsync<InvalidOperationException>(() => failed.LobbyRoster("ROOM01"));
            Assert.False(failed.Response.Headers.ContainsKey(header));
        }
        finally
        {
            await container.DeleteIfExistsAsync();
        }
    }

    [AzuriteFact]
    public async Task SkippingStatsKeepsRosterAndLeavesGameAndCategoryStorageUntouched()
    {
        var container = new BlobServiceClient("UseDevelopmentStorage=true")
            .GetBlobContainerClient("room-stats-skip-" + Guid.NewGuid().ToString("N"));
        var storage = new RoomHistoryStorage(container, createContainer: true);
        var hub = new Mock<IHubContext<GameHub>> { DefaultValue = DefaultValue.Mock };
        var games = new GameCache(hub.Object, storage);
        var clue = new CategoryClue { Clue = "A synthetic clue", Question = "A synthetic response" };
        var category = new Category { Title = "Synthetic", Clues = [clue] };
        var round = new GameRound { Id = 2, Categories = [category] };
        try
        {
            var player = await storage.SavePlayerAsync("main", new RoomPlayer(Guid.NewGuid(), "Sky"));
            foreach (var code in new[] { "SKIP01", "SAVE02" })
            {
                await games.ConnectHostAsync("host" + code, code, "SECRET");
                games.RegisterHistoryGame(code, "SECRET", code == "SKIP01" ? false : null);
                Assert.Equal(player, Assert.Single(await games.GetLobbyRosterAsync(code)));
                await games.ConnectRosterPlayerAsync("player" + code, code, "Blue", player.Id, Guid.NewGuid().ToString());
                await games.StartRoundAsync(code, round, "host" + code);
                await games.ShowClueAsync(code, "host" + code, new CategoryClue
                {
                    Clue = clue.Clue, Question = clue.Question, HistoryCategoryIndex = 0, HistoryClueIndex = 0
                }, final: true);
                await games.EndGameAsync(code, new() { ["Blue"] = 200 });
                await games.EndGameAsync(code, new() { ["Blue"] = 200 });
                if (code == "SKIP01")
                {
                    Assert.Empty(await storage.GetGamesAsync("main"));
                    Assert.False((await container.GetBlobClient("rooms/main/category-index.json").ExistsAsync()).Value);
                }
            }
            var saved = Assert.Single(await storage.GetGamesAsync("main"));
            Assert.Equal(2, Assert.Single(saved.Clues).Round);
            Assert.Single(await storage.GetCategoryIndexAsync("main"));
        }
        finally
        {
            await container.DeleteIfExistsAsync();
        }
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
        var identity = new RoomPlayer(Guid.NewGuid(), "Alex");
        var first = new CompletedGame(Guid.NewGuid(), day, new()
        {
            ["one"] = identity, ["reconnected"] = identity, ["guest"] = new(Guid.Empty, identity.Name)
        },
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
            var appearances = await storage.GetCategoryGamesAsync(room);
            Assert.Equal(2, appearances.Length);
            Assert.Equal(identity.Id, Assert.Single(appearances.Single(g => g.Id == first.Id).PlayerIds));
            Assert.Empty(appearances.Single(g => g.Id == second.Id).PlayerIds);
            Assert.All(appearances, game => Assert.Equal("Test category", Assert.Single(game.Titles)));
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
    public async Task ImportedArchiveClueAppearsInHistoryAndRerollsSkipItsCategory()
    {
        var container = new BlobServiceClient("UseDevelopmentStorage=true")
            .GetBlobContainerClient("room-stats-test-" + Guid.NewGuid().ToString("N"));
        var storage = new RoomHistoryStorage(container, createContainer: true);
        var day = new DateOnly(2024, 1, 1);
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
            var (archive, _) = BuildSyntheticImport();
            var gameCache = new GameCache(Mock.Of<IHubContext<GameHub>>(), storage);
            var history = new RoomHistoryController(storage, gameCache)
            {
                ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() }
            };
            var before = Assert.IsType<OkObjectResult>(await history.History());
            Assert.Empty(Assert.IsAssignableFrom<IEnumerable<CompletedGame>>(before.Value));
            Assert.False(await container.ExistsAsync());

            Assert.IsType<NoContentResult>(await history.Import(archive.Id, archive));
            await container.DeleteBlobAsync("rooms/main/category-index.json");
            Assert.IsType<NoContentResult>(await history.Import(archive.Id, archive));
            Assert.True(await container.GetBlobClient("rooms/main/category-index.json").ExistsAsync());
            Assert.IsType<ConflictResult>(await history.Import(archive.Id, archive with { Clues = [] }));

            var result = Assert.IsType<OkObjectResult>(await history.History());
            var saved = Assert.Single(Assert.IsAssignableFrom<IEnumerable<CompletedGame>>(result.Value));
            var clue = Assert.Single(saved.Clues, clue => clue.Round == 0);
            Assert.Equal(playedId, clue.CategoryId);
            Assert.Equal(playedId + "/1", clue.ClueId);
            Assert.Equal("Synthetic known clue", clue.Clue);
            Assert.Equal(200, clue.Points);
            Assert.Equal(day, saved.RecordedPlayDate);
            Assert.Empty(saved.Players);
            Assert.Empty(clue.Buzzes);
            Assert.Empty(clue.Rulings);

            var excluded = Uri.EscapeDataString(HistoryIdentity.Archive(board.Season, board.FileName, board.Index));
            controller.Request.QueryString = new QueryString("?exclude=" + excluded);
            Assert.Same(expected, await controller.GetRandomCategory(RoundDescriptor.Jeffpardy));

            controller.Request.QueryString = new QueryString("?index=0");
            var manual = await controller.GetCategoryFromFilename(played.Season, played.FileName);
            Assert.Equal(day, manual.LastPlayedDate);
            Assert.Equal(archive.CompletedAt, manual.LastPlayed);

            await container.SetAccessPolicyAsync(PublicAccessType.Blob);
            await Assert.ThrowsAsync<InvalidOperationException>(() => storage.GetGamesAsync(HistoryIdentity.MainRoom));
        }
        finally
        {
            await container.DeleteIfExistsAsync();
        }
    }

    [Fact]
    public void ImportUsesReviewedSelectionsAndSharedIdentityRules()
    {
        var (first, unconfirmed) = BuildSyntheticImport();
        var (renamedCopy, _) = BuildSyntheticImport();
        Assert.Equal(first.Id, renamedCopy.Id);
        Assert.True(first.HasSamePlayRecord(renamedCopy));
        Assert.Equal(1, unconfirmed);
        var finalClue = Assert.Single(first.Clues, clue => clue.Round == 2);
        var custom = new CategoryClue { Clue = "Synthetic final clue", Question = "Synthetic final answer" };
        Assert.Equal(HistoryIdentity.ClueId(custom), finalClue.ClueId);
        Assert.Equal(HistoryIdentity.CategoryId(new Category { Clues = [custom] }), finalClue.CategoryId);
        Assert.Equal(new DateOnly(2024, 1, 1), first.RecordedPlayDate);
    }

    private static (CompletedGame, int) BuildSyntheticImport()
    {
        var path = Path.GetTempFileName();
        try
        {
            File.WriteAllText(path, """
                {"rounds":[{"id":0,"categories":[{"title":"Played","airDate":"1999-02-03","clues":[
                    {"clue":"Synthetic skipped clue","question":"Synthetic answer"},
                    {"clue":"Synthetic known clue","question":"Synthetic answer"}
                ]}]}],"finalJeffpardyCategory":{"title":"Synthetic final","airDate":"","clues":[
                    {"clue":"Synthetic final clue","question":"Synthetic final answer"}
                ]}}
                """);
            var digest = Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(path)));
            Assert.Throws<HistoryImport.ImportException>(() => HistoryImport.BuildGame(path, null!));
            var review = new HistoryImport.Review("synthetic-game-key", digest, "2024-01-01",
                [new(0, 0, [1], "archive:1/test.json/0"), new(2, 0, [0], "custom")]);
            Assert.Throws<HistoryImport.ImportException>(() =>
                HistoryImport.BuildGame(path, review with { BoardSha256 = "incorrect digest" }));
            return HistoryImport.BuildGame(path, review);
        }
        finally
        {
            File.Delete(path);
        }
    }

    [AzuriteFact]
    public async Task CategoryPollExcludesRoomHistoryUnlessTheHostExplicitlyAllowsReuse()
    {
        var container = new BlobServiceClient("UseDevelopmentStorage=true")
            .GetBlobContainerClient("room-stats-vote-" + Guid.NewGuid().ToString("N"));
        var storage = new RoomHistoryStorage(container, createContainer: true);
        var hub = new Mock<IHubContext<GameHub>> { DefaultValue = DefaultValue.Mock };
        var games = new GameCache(hub.Object, storage);
        var request = GameCategoryVotingTests.Request();
        request.Candidates[0].ArchiveId = "archive:1/example.json/0";
        var now = DateTimeOffset.UtcNow;
        try
        {
            await storage.SaveGameAsync("main", new CompletedGame(Guid.NewGuid(), now, [],
                request.Candidates.Take(2).Select(category =>
                    new PlayedClue(0, HistoryIdentity.CategoryId(category), category.Title,
                        HistoryIdentity.ClueId(category, 0), category.Clues[0].Clue, now, [], [])).ToList()));
            await games.ConnectHostAsync("host", "GAME", "SECRET");
            games.RegisterHistoryGame("GAME", "SECRET", saveStats: false);
            await games.StartRoundAsync("GAME", new GameRound { Id = 0, Categories = [] }, "host");

            var error = await Assert.ThrowsAsync<HubException>(() => games.OpenCategoryPollAsync("GAME", "host", 1, request));
            Assert.Contains("Alpha", error.Message);
            Assert.Contains("Beta", error.Message);
            Assert.Null(games.GetCategoryPoll("GAME", "host", 1).Poll);

            var poll = await games.OpenCategoryPollAsync("GAME", "host", 1, request with { AllowHistoryReuse = true });
            Assert.True(poll.Poll.AllowHistoryReuse);
            Assert.Equal(4, poll.Poll.Options.Length);
            Assert.Null(games.GetCategoryPoll("GAME", "host", 2).Poll);
        }
        finally
        {
            await container.DeleteIfExistsAsync();
        }
    }

    [Fact]
    public void BrowsingRequiresHostAccessAndOnlyImportAcceptsPut()
    {
        var controller = typeof(RoomHistoryController);
        foreach (var name in new[] { "Summaries", "Detail", "Categories", "History", "Roster" })
        {
            var attributes = controller.GetMethod(name)!.GetCustomAttributes(typeof(ServiceFilterAttribute), false);
            Assert.Equal(typeof(AccessCodeFilter), Assert.IsType<ServiceFilterAttribute>(Assert.Single(attributes)).ServiceType);
        }
        Assert.Equal("Import", Assert.Single(controller.GetMethods(), method =>
            method.IsDefined(typeof(HttpPutAttribute), false)).Name);
    }

    private sealed class Requests : Azure.Core.Pipeline.HttpPipelineSynchronousPolicy
    {
        public List<string> Paths { get; } = [];

        public override void OnSendingRequest(Azure.Core.HttpMessage message)
        {
            var request = message.Request;
            Paths.Add($"{request.Method} {request.Uri.ToUri().AbsolutePath}");
        }
    }

    [AzuriteFact]
    public async Task LegacyListingUsesOnlyContainerRequestsAndBackfillPreservesRecords()
    {
        var requests = new Requests();
        var options = new BlobClientOptions();
        options.AddPolicy(requests, Azure.Core.HttpPipelinePosition.PerRetry);
        var container = new BlobServiceClient("UseDevelopmentStorage=true", options)
            .GetBlobContainerClient("history-list-" + Guid.NewGuid().ToString("N"));
        var storage = new RoomHistoryStorage(container);
        await container.CreateAsync();
        try
        {
            var (archive, _) = BuildSyntheticImport();
            var records = Enumerable.Range(0, 32).Select(_ => archive with { Id = Guid.NewGuid() }).ToArray();
            BlobClient Blob(CompletedGame game) => container.GetBlobClient($"rooms/main/games/{game.Id:N}.json");
            foreach (var record in records)
                await Blob(record).UploadAsync(BinaryData.FromObjectAsJson(record), new BlobUploadOptions
                {
                    Metadata = new Dictionary<string, string> { ["extra"] = "preserved" }
                });
            var original = await Blob(records[0]).DownloadContentAsync();
            requests.Paths.Clear();
            var legacy = await storage.GetSummariesAsync("main");
            Assert.Equal(records.Length, legacy.Count);
            Assert.All(legacy, g => { Assert.Null(g.CompletedAt); Assert.Null(g.HasRecap); });
            var path = container.Uri.AbsolutePath;
            Assert.Equal(new[] { $"GET {path}", $"GET {path}" }, requests.Paths);
            requests.Paths.Clear();
            Assert.Equal(records[0].Id, (await storage.GetGameAsync("main", records[0].Id)).Id);
            Assert.Equal(new[] { $"GET {path}", $"GET {Blob(records[0]).Uri.AbsolutePath}" }, requests.Paths);

            requests.Paths.Clear();
            var dryRun = await storage.BackfillAsync("main");
            Assert.Equal(new RoomHistoryStorage.BackfillResult(32, 32, 0, 32), dryRun);
            Assert.Equal(34, requests.Paths.Count);
            Assert.All(requests.Paths, request => Assert.StartsWith("GET ", request));
            Assert.False(await container.GetBlobClient("rooms/main/category-games.json").ExistsAsync());
            // A previous release wrote only dates and titles. A read must never scan or guess links.
            await container.GetBlobClient("rooms/main/category-games.json").UploadAsync(
                BinaryData.FromObjectAsJson(new[] { new { archive.CompletedAt, Titles = new[] { "Played" } } }));
            requests.Paths.Clear();
            await Assert.ThrowsAsync<InvalidOperationException>(() => storage.GetCategoryGamesAsync("main"));
            Assert.Equal(new[] { $"GET {path}", $"GET {path}/rooms/main/category-games.json" }, requests.Paths);
            Assert.Equal(original.Value.Details.ETag, (await Blob(records[0]).GetPropertiesAsync()).Value.ETag);
            Assert.Equal(dryRun, await storage.BackfillAsync("main", apply: true));
            Assert.Equal(0, (await storage.BackfillAsync("main")).Changes);
            var migrated = await Blob(records[0]).DownloadContentAsync();
            Assert.Equal("preserved", migrated.Value.Details.Metadata["extra"]);
            Assert.Equal(original.Value.Content.ToArray(), migrated.Value.Content.ToArray());
            requests.Paths.Clear();
            Assert.All(await storage.GetSummariesAsync("main"), g =>
            {
                Assert.Equal(archive.RecordedPlayDate, g.RecordedPlayDate);
                Assert.Equal(archive.CompletedAt, g.CompletedAt);
                Assert.False(g.HasRecap);
            });
            Assert.Equal(new[] { $"GET {path}", $"GET {path}" }, requests.Paths);
            requests.Paths.Clear();
            var categories = await storage.GetCategoryGamesAsync("main");
            Assert.Equal(records.Length, categories.Length);
            Assert.All(categories, g => Assert.Equal(new[] { "Played", "Synthetic final" }, g.Titles));
            Assert.Equal(new[] { $"GET {path}", $"GET {path}/rooms/main/category-games.json" }, requests.Paths);
            var scored = archive with { Id = Guid.NewGuid(), RecordedPlayDate = null };
            scored.Clues[0].Rulings.Add(new(null, "Blue", null));
            await storage.SaveGameAsync("main", scored);
            var entry = Assert.Single(await storage.GetSummariesAsync("main"), g => g.Id == scored.Id);
            Assert.True(entry.HasRecap);
            Assert.Null(entry.RecordedPlayDate);
            Assert.Equal(scored.CompletedAt, entry.CompletedAt);
        }
        finally
        {
            await container.DeleteIfExistsAsync();
        }
    }

    internal sealed class AzuriteFactAttribute : FactAttribute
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
