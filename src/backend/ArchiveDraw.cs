using System;
using System.Collections.Generic;
using System.Linq;

namespace Jeffpardy;

internal readonly record struct ArchiveDraw(DateOnly? From, DateOnly? To)
{
    public bool Invalid => From > To;

    private bool Includes(ManifestCategory category)
    {
        if (From == null && To == null) return true;
        var day = DateOnly.FromDateTime(category.AirDate);
        return category.AirDate != default && !(day < From || day > To);
    }

    private static string Id(ManifestCategory category) =>
        HistoryIdentity.Archive(category.Season, category.FileName, category.Index);

    public List<ManifestCategory> Pick(IEnumerable<ManifestCategory> pool, HashSet<string> excluded,
        int count, HashSet<string> excludedTitles = null, Random random = null)
    {
        var seen = new HashSet<string>(excluded);
        var eligible = pool.Where(Includes)
            .Where(c => excludedTitles == null ||
                (!string.IsNullOrWhiteSpace(c.Title) && !excludedTitles.Contains(c.Title.Trim())))
            .Where(c => seen.Add(Id(c)));
        var ordered = eligible.OrderBy(c => c.AirDate.Date).ThenBy(c => c.Season)
            .ThenBy(c => c.FileName, StringComparer.Ordinal).ThenBy(c => c.Index).ToList();

        // Every start through the last complete suffix is valid. Ballots also need
        // six distinct titles, so find the last valid start by scanning backwards.
        int last = ordered.Count - count;
        if (excludedTitles != null)
        {
            var titles = new HashSet<string>(excludedTitles.Comparer);
            last = ordered.Count;
            while (last > 0 && titles.Count < count) titles.Add(ordered[--last].Title.Trim());
            if (titles.Count < count) return [];
        }
        if (last < 0) return [];

        int start = (random ?? Random.Shared).Next(last + 1);
        var selected = ordered.Skip(start)
            .Where(c => excludedTitles == null || excludedTitles.Add(c.Title.Trim()))
            .Take(count).ToList();
        excluded.UnionWith(selected.Select(Id));
        return selected;
    }
}
