namespace Jeffpardy.Tests;

public class ArchiveDrawTests
{
    private static readonly DateOnly Day = new(2000, 2, 29);

    private static ManifestCategory Entry(int index, int day = 0, string file = "001.json") => new()
    {
        Season = 1, FileName = file, Index = index, Title = $"Category {index}",
        AirDate = Day.AddDays(day).ToDateTime(new TimeOnly(23, 59))
    };

    private sealed class ChooseStart(int start, int expectedStarts) : Random
    {
        public override int Next(int maxValue)
        {
            Assert.Equal(expectedStarts, maxValue);
            return start;
        }
    }

    [Theory]
    [InlineData(0)]
    [InlineData(1)]
    [InlineData(2)]
    public void AnyCompleteStartSkipsExclusionsAndDuplicatesWithoutWrapping(int start)
    {
        var pool = new[] { Entry(0, -2), Entry(9, 1), Entry(4), Entry(2), Entry(6), Entry(1, -1),
            Entry(5), Entry(3), Entry(6), Entry(8, 1), Entry(7, 0, "002.json"), Entry(10, 2) };
        var draw = new ArchiveDraw(Day.AddDays(-1), Day.AddDays(1));
        HashSet<string> excluded = ["archive:1/001.json/3"];
        var selected = draw.Pick(pool, excluded, 6, random: new ChooseStart(start, 3));
        Assert.Equal(new[] { 1, 2, 4, 5, 6, 7, 8, 9 }.Skip(start).Take(6), selected.Select(c => c.Index));
        Assert.Equal(7, excluded.Count);
    }

    [Fact]
    public void OpenEndsIncludeTheBoundaryAndShortRangesDoNotConsumeIds()
    {
        var pool = new[] { Entry(0, -1), Entry(1), Entry(2, 1) };
        HashSet<string> excluded = [];
        Assert.Empty(new ArchiveDraw(Day, Day).Pick(pool, excluded, 6));
        Assert.Empty(excluded);
        Assert.Equal(1, new ArchiveDraw(null, Day).Pick(pool, excluded, 1, random: new ChooseStart(1, 2)).Single().Index);
        Assert.Equal(2, new ArchiveDraw(Day, null).Pick(pool, excluded, 1).Single().Index);
    }

    [Fact]
    public void BallotStartMustLeaveSixDistinctTitles()
    {
        var pool = Enumerable.Range(0, 9).Select(i => Entry(i)).ToArray();
        pool[7].Title = " category 5 ";
        pool[8].Title = "Category 6";
        var selected = new ArchiveDraw().Pick(pool, [], 6,
            new HashSet<string>(StringComparer.OrdinalIgnoreCase) { "Category 0" }, new ChooseStart(0, 1));
        Assert.Equal(Enumerable.Range(1, 6), selected.Select(c => c.Index));
    }
}
