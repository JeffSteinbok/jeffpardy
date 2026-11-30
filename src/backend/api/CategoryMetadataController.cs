using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Mvc;

namespace Jeffpardy
{
    [ApiController]
    [Route("api/CategoryMetadata")]
    [ServiceFilter(typeof(AccessCodeFilter))]
    public class CategoryMetadataController : Controller
    {
        private readonly ISeasonManifestCache _cache;

        private readonly RoomHistoryStorage _history;

        public CategoryMetadataController(ISeasonManifestCache cache, RoomHistoryStorage history = null)
        {
            _cache = cache;
            _history = history;
        }

        [Route("Search/{roundDescriptor}/{searchTerm}")]
        public async Task<CategoryMetadata[]> SearchWithHistory(RoundDescriptor roundDescriptor, string searchTerm)
        {
            var results = Search(roundDescriptor, searchTerm);
            if (_history?.Enabled == true && results.Length > 0)
            {
                var index = await _history.GetCategoryIndexAsync(HistoryIdentity.MainRoom);
                foreach (var result in results)
                {
                    if (index.TryGetValue(HistoryIdentity.Archive(result.Season, result.FileName, result.Index), out var played))
                    {
                        result.LastPlayed = played.LastPlayed;
                        result.LastPlayedDate = played.LastPlayedDate;
                    }
                }
            }
            return results;
        }

        [NonAction]
        public CategoryMetadata[] Search(RoundDescriptor roundDescriptor, string searchTerm)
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

            var searchResultCategoryMetadata = categoryList.Where(m => m.Title.Contains(searchTerm, StringComparison.OrdinalIgnoreCase)).
                                                                    Take(100).
                                                                    Select(m => new CategoryMetadata()
                                                                    {
                                                                        AirDate = m.AirDate,
                                                                        Title = m.Title,
                                                                        Season = m.Season,
                                                                        FileName = m.FileName,
                                                                        Index = m.Index
                                                                    }).
                                                                    ToArray();

            return searchResultCategoryMetadata;
        }
    }
}
