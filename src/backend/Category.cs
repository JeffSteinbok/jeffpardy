using System;

namespace Jeffpardy
{
    public class CategoryClue
    {
        public string Clue { get; set; }

        public string Question { get; set; }

        public int? HistoryCategoryIndex { get; set; }
        public int? HistoryClueIndex { get; set; }

        public Category FinalHistoryCategory { get; set; }
    }

    public class Category
    {
        public string ArchiveId { get; set; }

        public DateTimeOffset? LastPlayed { get; set; }

        public DateOnly? LastPlayedDate { get; set; }

        public string Title { get; set; }

        public DateTime AirDate { get; set; }

        public string Comment { get; set; }

        public CategoryClue[] Clues { get; set; }
    }

    public class CategoryMetadata
    {
        public DateTimeOffset? LastPlayed { get; set; }

        public DateOnly? LastPlayedDate { get; set; }

        public string Title { get; set; }

        public DateTime AirDate { get; set; }

        public int Season { get; set; }

        public string FileName { get; set; }

        public int Index { get; set; }
    }
}
