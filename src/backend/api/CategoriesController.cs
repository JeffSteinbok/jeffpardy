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


        public CategoriesController(ISeasonManifestCache cache, ICategoryLoader loader, RoomHistoryStorage history = null)
        {
            _cache = cache;
            _loader = loader;
            _history = history;
        }

        [Route("GameData")]
        [HttpGet]
        public async Task<GameData> GetGameData([FromQuery] bool allowPreviouslyPlayed = false,
            [FromQuery] DateOnly? from = null, [FromQuery] DateOnly? to = null)
        {
            var draw = new ArchiveDraw(from, to);
            if (draw.Invalid) return InvalidRange<GameData>();
            var excluded = await GetExclusionsAsync(allowPreviouslyPlayed);
            var first = draw.Pick(_cache.JeopardyCategoryList, excluded, 6);
            var second = draw.Pick(_cache.DoubleJeopardyCategoryList, excluded, 6);
            var final = draw.Pick(_cache.FinalJeopardyCategoryList, excluded, 1);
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

        [HttpGet("RandomRound/{round:int}")]
        public async Task<GameRound> GetRandomRound(int round, [FromQuery] bool allowPreviouslyPlayed = false,
            [FromQuery] DateOnly? from = null, [FromQuery] DateOnly? to = null)
        {
            if (round is not (0 or 1))
            {
                Response.StatusCode = 400;
                return null;
            }

            var pool = round == 0 ? _cache.JeopardyCategoryList : _cache.DoubleJeopardyCategoryList;
            var draw = new ArchiveDraw(from, to);
            if (draw.Invalid) return InvalidRange<GameRound>();
            var selected = draw.Pick(pool, await GetExclusionsAsync(allowPreviouslyPlayed), 6);
            return selected.Count == 6
                ? new GameRound { Id = round, Categories = await LoadCategoriesAsync(selected) }
                : NoUnusedCategories<GameRound>();
        }

        [Route("RandomCategory/{roundDescriptor}")]
        public async Task<Category> GetRandomCategory(RoundDescriptor roundDescriptor, [FromQuery] bool allowPreviouslyPlayed = false,
            [FromQuery] DateOnly? from = null, [FromQuery] DateOnly? to = null)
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

            var draw = new ArchiveDraw(from, to);
            if (draw.Invalid || categoryList == null) return InvalidRange<Category>();
            var selected = draw.Pick(categoryList, await GetExclusionsAsync(allowPreviouslyPlayed), 1);
            return selected.Count == 0 ? NoUnusedCategories<Category>() : await _loader.LoadCategoryAsync(selected[0]);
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
            var excluded = HttpContext?.Request.Query["exclude"].ToHashSet(StringComparer.Ordinal) ?? [];
            if (!allowPreviouslyPlayed && _history?.Enabled == true)
                excluded.UnionWith((await _history.GetCategoryIndexAsync(HistoryIdentity.MainRoom)).Keys);
            return excluded;
        }

        private T InvalidRange<T>() where T : class
        {
            Response.StatusCode = 400;
            return null;
        }

        private T NoUnusedCategories<T>() where T : class
        {
            Response.StatusCode = 409;
            return null;
        }

        private async Task<Category[]> LoadCategoriesAsync(List<ManifestCategory> manifestCategories)
        {
            var categoryLoadTasks = manifestCategories.Select(mc => _loader.LoadCategoryAsync(mc)).ToArray();

            await Task.WhenAll(categoryLoadTasks);

            return categoryLoadTasks.Select((clt) => clt.Result).ToArray();
        }
    }
}
