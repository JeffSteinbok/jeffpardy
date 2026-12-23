using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;

namespace Jeffpardy
{
    [ApiController]
    [Route("api/Categories")]
    [ServiceFilter(typeof(AccessCodeFilter))]
    public class CategoriesController : Controller
    {
        private readonly ISeasonManifestCache _cache;
        private readonly ICategoryLoader _loader;

        private readonly RoomHistoryStorage _history;

        Random rand = new Random();

        public CategoriesController(ISeasonManifestCache cache, ICategoryLoader loader, RoomHistoryStorage history = null)
        {
            _cache = cache;
            _loader = loader;
            _history = history;
        }

        [Route("GameData")]
        [HttpGet]
        public async Task<GameData> GetGameData([FromQuery] bool allowPreviouslyPlayed = false)
        {
            if (_history?.Enabled == true)
            {
                var excluded = await GetExclusionsAsync(allowPreviouslyPlayed);
                var first = Pick(_cache.JeopardyCategoryList, excluded, 6);
                var second = Pick(_cache.DoubleJeopardyCategoryList, excluded, 6);
                var final = Pick(_cache.FinalJeopardyCategoryList, excluded, 1);
                if (first.Count != 6 || second.Count != 6 || final.Count != 1)
                    return NoUnusedCategories<GameData>();

                return new GameData
                {
                    Rounds = [
                        new GameRound { Id = 0, Categories = await LoadCategoriesAsync(first) },
                        new GameRound { Id = 1, Categories = await LoadCategoriesAsync(second) }
                    ],
                    FinalJeffpardyCategory = await _loader.LoadCategoryAsync(final[0])
                };
            }
            var gd = new GameData()
            {
                Rounds = new GameRound[]
                {
                    new GameRound
                    {
                        Id = 0,
                        Categories = await this.GetCategoriesAsync(_cache.JeopardyCategoryList)
                    },
                    new GameRound
                    {
                        Id = 1,
                        Categories = await this.GetCategoriesAsync(_cache.DoubleJeopardyCategoryList)
                    }
                },
                FinalJeffpardyCategory = await this.FinalCategoryAndClueAsync(_cache.FinalJeopardyCategoryList)

            };
            return gd;
        }

        [HttpGet("RandomRound/{round:int}")]
        public async Task<GameRound> GetRandomRound(int round, [FromQuery] bool allowPreviouslyPlayed = false)
        {
            if (round is not (0 or 1))
            {
                Response.StatusCode = 400;
                return null;
            }

            var pool = round == 0 ? _cache.JeopardyCategoryList : _cache.DoubleJeopardyCategoryList;
            if (_history?.Enabled != true)
                return new GameRound { Id = round, Categories = await GetCategoriesAsync(pool) };

            var selected = Pick(pool, await GetExclusionsAsync(allowPreviouslyPlayed), 6);
            return selected.Count == 6
                ? new GameRound { Id = round, Categories = await LoadCategoriesAsync(selected) }
                : NoUnusedCategories<GameRound>();
        }

        [Route("RandomCategory/{roundDescriptor}")]
        public async Task<Category> GetRandomCategory(RoundDescriptor roundDescriptor, [FromQuery] bool allowPreviouslyPlayed = false)
        {
            IReadOnlyList<ManifestCategory> categoryList = null;
            switch (roundDescriptor)
            {
                case RoundDescriptor.Jeffpardy:
                    categoryList = _cache.JeopardyCategoryList;
                    break;
                case RoundDescriptor.SuperJeffpardy:
                    categoryList = _cache.DoubleJeopardyCategoryList;
                    break;
                case RoundDescriptor.FinalJeffpardy:
                    categoryList = _cache.FinalJeopardyCategoryList;
                    break;
            }

            if (_history?.Enabled == true)
            {
                var selected = Pick(categoryList, await GetExclusionsAsync(allowPreviouslyPlayed), 1);
                return selected.Count == 0 ? NoUnusedCategories<Category>() : await _loader.LoadCategoryAsync(selected[0]);
            }

            int categoryIndex = rand.Next(0, categoryList.Count);

            var category = await _loader.LoadCategoryAsync(categoryList[categoryIndex]);

            return category;
        }

        [Route("{season}/{fileName}")]
        public async Task<Category> GetCategoryFromFilename(int season, string fileName)
        {
            int index = int.Parse(Request.Query["index"]);
            var category = await _loader.LoadCategoryAsync(season, fileName, index);

            if (_history?.Enabled == true &&
                (await _history.GetCategoryIndexAsync(HistoryIdentity.MainRoom))
                    .TryGetValue(HistoryIdentity.Archive(season, fileName, index), out var played))
            {
                category.LastPlayed = played.LastPlayed;
                category.LastPlayedDate = played.LastPlayedDate;
            }
            return category;
        }

        private async Task<HashSet<string>> GetExclusionsAsync(bool allowPreviouslyPlayed)
        {
            // Always protect the current board, even when the host opts into past games.
            var excluded = Request.Query["exclude"].ToHashSet(StringComparer.Ordinal);
            if (!allowPreviouslyPlayed)
                excluded.UnionWith((await _history.GetCategoryIndexAsync(HistoryIdentity.MainRoom)).Keys);
            return excluded;
        }

        private static List<ManifestCategory> Pick(
            IReadOnlyList<ManifestCategory> pool, HashSet<string> excluded, int count)
        {
            return pool.OrderBy(_ => Random.Shared.Next())
                .Where(category => excluded.Add(HistoryIdentity.Archive(category.Season, category.FileName, category.Index)))
                .Take(count).ToList();
        }

        private T NoUnusedCategories<T>() where T : class
        {
            Response.StatusCode = 409;
            return null;
        }

        private async Task<Category[]> GetCategoriesAsync(IReadOnlyList<ManifestCategory> categoryList)
        {
            int categoryCount = categoryList.Count;
            int categorySegments = categoryCount / 6;

            int startCategoryIndex = rand.Next(0, categorySegments) * 6;

            List<ManifestCategory> manifestCategories = new List<ManifestCategory>();

            for (int i = startCategoryIndex; i < startCategoryIndex + 6; i++)
            {
                manifestCategories.Add(categoryList[i]);
            }

            return await LoadCategoriesAsync(manifestCategories);
        }

        private async Task<Category[]> LoadCategoriesAsync(List<ManifestCategory> manifestCategories)
        {
            var categoryLoadTasks = manifestCategories.Select(mc => _loader.LoadCategoryAsync(mc)).ToArray();

            await Task.WhenAll(categoryLoadTasks);

            return categoryLoadTasks.Select((clt) => clt.Result).ToArray();
        }

        private async Task<Category> FinalCategoryAndClueAsync(IReadOnlyList<ManifestCategory> categoryList)
        {
            int categoryIndex = rand.Next(0, categoryList.Count);

            ManifestCategory finalManifestCategory = categoryList[categoryIndex];

            var finalCategory = await _loader.LoadCategoryAsync(finalManifestCategory);

            return finalCategory;
        }

    }
}
