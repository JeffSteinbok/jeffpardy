using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using Azure.Storage.Blobs;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Moq;
using Xunit;

namespace Jeffpardy.Tests
{
    public class CategoriesControllerTests
    {
        private readonly Mock<ISeasonManifestCache> _mockCache;
        private readonly Mock<ICategoryLoader> _mockLoader;

        public CategoriesControllerTests()
        {
            _mockCache = new Mock<ISeasonManifestCache>();
            _mockLoader = new Mock<ICategoryLoader>();
        }

        private CategoriesController CreateController()
        {
            return new CategoriesController(_mockCache.Object, _mockLoader.Object);
        }

        private List<ManifestCategory> CreateManifestCategories(int count, string prefix = "Cat")
        {
            var list = new List<ManifestCategory>();
            for (int i = 0; i < count; i++)
            {
                list.Add(new ManifestCategory
                {
                    Title = $"{prefix}-{i}",
                    FileName = $"{prefix.ToLower()}{i}.json",
                    Index = i,
                    Season = 1,
                    AirDate = new DateTime(2023, 1, 1)
                });
            }
            return list;
        }

        [Fact]
        public async Task AirDateBoundsApplyToBothRoundsAndFinalWithoutRoomStorage()
        {
            var day = new DateOnly(2023, 1, 1);
            var first = CreateManifestCategories(7, "J");
            var second = CreateManifestCategories(7, "DJ");
            var final = CreateManifestCategories(2, "F");
            foreach (var pool in new[] { first, second, final }) pool[0].AirDate = pool[0].AirDate.AddDays(-1);
            _mockCache.Setup(c => c.JeopardyCategoryList).Returns(first);
            _mockCache.Setup(c => c.DoubleJeopardyCategoryList).Returns(second);
            _mockCache.Setup(c => c.FinalJeopardyCategoryList).Returns(final);
            _mockLoader.Setup(l => l.LoadCategoryAsync(It.IsAny<ManifestCategory>()))
                .ReturnsAsync((ManifestCategory item) => new Category { Title = item.Title });
            var controller = CreateController();
            controller.ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() };
            var board = await controller.GetGameData(from: day, to: day);
            Assert.Equal(first.Skip(1).Select(c => c.Title), board.Rounds[0].Categories.Select(c => c.Title));
            Assert.Equal(second.Skip(1).Select(c => c.Title), board.Rounds[1].Categories.Select(c => c.Title));
            Assert.Equal("F-1", board.FinalJeffpardyCategory.Title);
            Assert.Equal("F-0", (await controller.GetRandomCategory(RoundDescriptor.FinalJeffpardy, to: day.AddDays(-1))).Title);
            controller.Request.QueryString = QueryString.Create("exclude", "archive:1/dj1.json/1");
            Assert.Null(await controller.GetRandomRound(1, true, day));
            Assert.Equal(409, controller.Response.StatusCode);
            Assert.Null(await controller.GetGameData(from: day, to: day.AddDays(-1)));
            Assert.Equal(400, controller.Response.StatusCode);
        }

        [RoomHistoryTests.AzuriteFact]
        public async Task AllowPreviouslyPlayedSkipsOnlyRoomHistoryForBoardRoundAndFinal()
        {
            var container = new BlobServiceClient("UseDevelopmentStorage=true")
                .GetBlobContainerClient("category-test-" + Guid.NewGuid().ToString("N"));
            var history = new RoomHistoryStorage(container, createContainer: true);
            var pool = CreateManifestCategories(14);
            static string Id(ManifestCategory item) => HistoryIdentity.Archive(item.Season, item.FileName, item.Index);
            var now = DateTimeOffset.UtcNow;
            try
            {
                await history.SaveGameAsync("main", new CompletedGame(Guid.NewGuid(), now, [],
                    new[] { pool[0], pool[12] }.Select(item =>
                        new PlayedClue(0, Id(item), item.Title, Id(item) + "/1", "Synthetic clue", now, [], [])).ToList()));
                _mockCache.Setup(c => c.JeopardyCategoryList).Returns(pool.Take(6).ToList());
                _mockCache.Setup(c => c.DoubleJeopardyCategoryList).Returns(pool.Skip(6).Take(6).ToList());
                _mockCache.Setup(c => c.FinalJeopardyCategoryList).Returns([pool[12]]);
                _mockLoader.Setup(l => l.LoadCategoryAsync(It.IsAny<ManifestCategory>()))
                    .ReturnsAsync((ManifestCategory item) => new Category { ArchiveId = Id(item) });
                var controller = new CategoriesController(_mockCache.Object, _mockLoader.Object, history)
                {
                    ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() }
                };

                Assert.Null(await controller.GetGameData());
                Assert.Equal(409, controller.Response.StatusCode);
                Assert.Null(await controller.GetRandomRound(0));
                Assert.Null(await controller.GetRandomCategory(RoundDescriptor.FinalJeffpardy));

                var board = await controller.GetGameData(allowPreviouslyPlayed: true);
                var ids = board.Rounds.SelectMany(r => r.Categories).Append(board.FinalJeffpardyCategory)
                    .Select(c => c.ArchiveId).ToHashSet();
                Assert.Equal(13, ids.Count);
                Assert.Contains(Id(pool[0]), ids);
                Assert.Equal(Id(pool[12]), board.FinalJeffpardyCategory.ArchiveId);
                Assert.Equal(6, (await controller.GetRandomRound(0, true)).Categories.Length);
                Assert.Equal(Id(pool[12]), (await controller.GetRandomCategory(RoundDescriptor.FinalJeffpardy, true)).ArchiveId);

                // Changing the date alone cannot make the played archive slot eligible.
                pool[12].AirDate = pool[12].AirDate.AddDays(1);
                Assert.Null(await controller.GetRandomCategory(RoundDescriptor.FinalJeffpardy));

                // A different slot with the original title and a different air date is still eligible.
                pool[13].Title = pool[12].Title;
                pool[13].AirDate = pool[12].AirDate.AddYears(1);
                _mockCache.Setup(c => c.FinalJeopardyCategoryList).Returns([pool[12], pool[13]]);
                Assert.Equal(Id(pool[13]), (await controller.GetRandomCategory(RoundDescriptor.FinalJeffpardy)).ArchiveId);

                _mockCache.Setup(c => c.FinalJeopardyCategoryList).Returns([pool[12]]);
                controller.Request.QueryString = QueryString.Create("exclude", Id(pool[12]));
                Assert.Null(await controller.GetRandomCategory(RoundDescriptor.FinalJeffpardy, true));
                Assert.Null(await controller.GetGameData(true));
                _mockCache.Setup(c => c.FinalJeopardyCategoryList).Returns([pool[13]]);
                Assert.Equal(Id(pool[13]), (await controller.GetRandomCategory(RoundDescriptor.FinalJeffpardy)).ArchiveId);
                controller.Request.QueryString = QueryString.Create("exclude", Id(pool[1]));
                Assert.Null(await controller.GetRandomRound(0, true));
            }
            finally
            {
                await container.DeleteIfExistsAsync();
            }
        }

        [Fact]
        public async Task GetGameData_ReturnsTwoRoundsAndFinalCategory()
        {
            var jeopardyCategories = CreateManifestCategories(6, "J");
            var doubleJeopardyCategories = CreateManifestCategories(6, "DJ");
            var finalCategories = CreateManifestCategories(1, "FJ");

            _mockCache.Setup(c => c.JeopardyCategoryList).Returns(jeopardyCategories);
            _mockCache.Setup(c => c.DoubleJeopardyCategoryList).Returns(doubleJeopardyCategories);
            _mockCache.Setup(c => c.FinalJeopardyCategoryList).Returns(finalCategories);

            _mockLoader.Setup(l => l.LoadCategoryAsync(It.IsAny<ManifestCategory>()))
                .ReturnsAsync(new Category { Title = "Test Category" });

            var controller = CreateController();
            var result = await controller.GetGameData();

            Assert.NotNull(result);
            Assert.Equal(2, result.Rounds.Length);
            Assert.Equal(0, result.Rounds[0].Id);
            Assert.Equal(1, result.Rounds[1].Id);
            Assert.NotNull(result.FinalJeffpardyCategory);
        }

        [Fact]
        public async Task GetGameData_LoadsSixCategoriesPerRound()
        {
            var jeopardyCategories = CreateManifestCategories(6, "J");
            var doubleJeopardyCategories = CreateManifestCategories(6, "DJ");
            var finalCategories = CreateManifestCategories(1, "FJ");

            _mockCache.Setup(c => c.JeopardyCategoryList).Returns(jeopardyCategories);
            _mockCache.Setup(c => c.DoubleJeopardyCategoryList).Returns(doubleJeopardyCategories);
            _mockCache.Setup(c => c.FinalJeopardyCategoryList).Returns(finalCategories);

            _mockLoader.Setup(l => l.LoadCategoryAsync(It.IsAny<ManifestCategory>()))
                .ReturnsAsync(new Category { Title = "Test" });

            var controller = CreateController();
            var result = await controller.GetGameData();

            Assert.Equal(6, result.Rounds[0].Categories.Length);
            Assert.Equal(6, result.Rounds[1].Categories.Length);
        }

        [Theory]
        [InlineData(RoundDescriptor.Jeffpardy)]
        [InlineData(RoundDescriptor.SuperJeffpardy)]
        [InlineData(RoundDescriptor.FinalJeffpardy)]
        public async Task GetRandomCategory_ReturnsCategory(RoundDescriptor roundDescriptor)
        {
            var categories = CreateManifestCategories(3, "Cat");
            _mockCache.Setup(c => c.JeopardyCategoryList).Returns(categories);
            _mockCache.Setup(c => c.DoubleJeopardyCategoryList).Returns(categories);
            _mockCache.Setup(c => c.FinalJeopardyCategoryList).Returns(categories);

            var expectedCategory = new Category { Title = "Expected" };
            _mockLoader.Setup(l => l.LoadCategoryAsync(It.IsAny<ManifestCategory>()))
                .ReturnsAsync(expectedCategory);

            var controller = CreateController();
            var result = await controller.GetRandomCategory(roundDescriptor);

            Assert.Equal("Expected", result.Title);
        }

        [Fact]
        public async Task GetRandomCategory_UsesJeopardyCategoryList_ForJeffpardy()
        {
            var jeopardyCategories = CreateManifestCategories(1, "J");
            var otherCategories = CreateManifestCategories(1, "Other");

            _mockCache.Setup(c => c.JeopardyCategoryList).Returns(jeopardyCategories);
            _mockCache.Setup(c => c.DoubleJeopardyCategoryList).Returns(otherCategories);
            _mockCache.Setup(c => c.FinalJeopardyCategoryList).Returns(otherCategories);

            _mockLoader.Setup(l => l.LoadCategoryAsync(It.IsAny<ManifestCategory>()))
                .ReturnsAsync(new Category { Title = "Loaded" });

            var controller = CreateController();
            await controller.GetRandomCategory(RoundDescriptor.Jeffpardy);

            _mockLoader.Verify(l => l.LoadCategoryAsync(
                It.Is<ManifestCategory>(mc => mc.Title == "J-0")), Times.Once);
        }

        [Fact]
        public async Task GetRandomCategory_UsesDoubleJeopardyCategoryList_ForSuperJeffpardy()
        {
            var otherCategories = CreateManifestCategories(1, "Other");
            var doubleCategories = CreateManifestCategories(1, "DJ");

            _mockCache.Setup(c => c.JeopardyCategoryList).Returns(otherCategories);
            _mockCache.Setup(c => c.DoubleJeopardyCategoryList).Returns(doubleCategories);
            _mockCache.Setup(c => c.FinalJeopardyCategoryList).Returns(otherCategories);

            _mockLoader.Setup(l => l.LoadCategoryAsync(It.IsAny<ManifestCategory>()))
                .ReturnsAsync(new Category { Title = "Loaded" });

            var controller = CreateController();
            await controller.GetRandomCategory(RoundDescriptor.SuperJeffpardy);

            _mockLoader.Verify(l => l.LoadCategoryAsync(
                It.Is<ManifestCategory>(mc => mc.Title == "DJ-0")), Times.Once);
        }
    }
}
