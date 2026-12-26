using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace Jeffpardy;

public record RoomPlayer(Guid Id, string Name);
public record PlayedBuzz(string PlayerId, string Team, int Milliseconds, bool Won, int Window = 0);
public record AnswerRuling(string PlayerId, string Team, bool? Correct);
public record PlayedClue(
    int Round, string CategoryId, string Category, string ClueId, string Clue, DateTimeOffset PlayedAt,
    List<PlayedBuzz> Buzzes, List<AnswerRuling> Rulings, int? Points = null);
public record CompletedGame(
    Guid Id, DateTimeOffset CompletedAt, Dictionary<string, RoomPlayer> Players, List<PlayedClue> Clues,
    DateOnly? RecordedPlayDate = null)
{
    internal bool HasSamePlayRecord(CompletedGame other) =>
        CompletedAt == other.CompletedAt && RecordedPlayDate == other.RecordedPlayDate &&
        Clues.Select(PlayRecord).SequenceEqual(other.Clues.Select(PlayRecord));

    private static (int, string, string, string, string, DateTimeOffset) PlayRecord(PlayedClue clue) =>
        (clue.Round, clue.CategoryId, clue.Category, clue.ClueId, clue.Clue, clue.PlayedAt);
}

public record HistorySummary(Guid Id, DateTimeOffset? CompletedAt, DateOnly? RecordedPlayDate, bool? HasRecap);
public record CategoryGame(DateTimeOffset CompletedAt, DateOnly? RecordedPlayDate, string[] Titles, Guid Id, Guid[] PlayerIds);

public record CategoryHistory(DateTimeOffset LastPlayed, int Count, Guid[] GameIds, DateOnly? LastPlayedDate = null);

internal static class HistoryIdentity
{
    public const string MainRoom = "main";

    public static string Archive(int season, string fileName, int index) => $"archive:{season}/{fileName}/{index}";

    public static string CategoryId(Category category) => category.ArchiveId ??
        $"custom:{Hash(string.Join(" ", category.Clues.Select(ClueId).Order(StringComparer.Ordinal)))}";

    public static string ClueId(CategoryClue clue) =>
        Hash(System.Text.Json.JsonSerializer.Serialize(new[] { Normalize(clue.Clue), Normalize(clue.Question) }));

    public static string ClueId(Category category, int clueIndex) => category.ArchiveId == null
        ? ClueId(category.Clues[clueIndex])
        : $"{category.ArchiveId}/{clueIndex}";

    private static string Normalize(string text) =>
        Regex.Replace((text ?? "").Normalize(NormalizationForm.FormKC).Trim(), @"\s+", " ").ToUpperInvariant();

    private static string Hash(string text) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(text)));
}
