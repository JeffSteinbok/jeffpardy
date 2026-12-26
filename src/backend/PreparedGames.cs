using Azure;
using Azure.Storage.Blobs.Models;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

namespace Jeffpardy;

// Persist only board content. Session credentials, players, scores and asked flags are not part of this schema.
public record PreparedClue(string Clue, string Question, int? Value, bool IsDailyDouble);
public record PreparedCategory(string Title, string Comment, string AirDate, string ArchiveId, PreparedClue[] Clues,
    bool HasDailyDouble);
public record PreparedRound(int Id, string Name, PreparedCategory[] Categories);
public record PreparedBoard(PreparedRound[] Rounds, PreparedCategory FinalJeffpardyCategory)
{
    private static bool Complete(PreparedCategory category) =>
        !string.IsNullOrWhiteSpace(category?.Title) && category.Clues is { Length: > 0 } &&
        category.Clues.All(c => !string.IsNullOrWhiteSpace(c?.Clue) && !string.IsNullOrWhiteSpace(c.Question));

    internal bool IsValid() => Rounds is { Length: > 0 } && Complete(FinalJeffpardyCategory) &&
        Rounds.Select((r, index) => r?.Id == index && r.Categories is { Length: > 0 } &&
            r.Categories.All(c => Complete(c) && c.Clues.All(clue => clue.Value > 0))).All(valid => valid);
}
public record PreparedGameSummary(Guid Id, string Title, DateTimeOffset SavedAt);
public record PreparedGameStore(RoomHistoryStorage Storage);

public sealed partial class RoomHistoryStorage
{
    private static string PreparedPrefix(string room) => RoomPrefix(room) + "prepared/";

    internal async Task<PreparedGameSummary[]> ListPreparedAsync(string room)
    {
        if (!await ExistsPrivateAsync()) return [];
        var prefix = PreparedPrefix(room);
        var results = new List<PreparedGameSummary>();
        await foreach (var blob in container.GetBlobsAsync(BlobTraits.Metadata, BlobStates.None, prefix, cancellationToken: default))
        {
            if (!blob.Name.EndsWith(".json", StringComparison.Ordinal) ||
                !Guid.TryParseExact(blob.Name[prefix.Length..^5], "N", out var id)) continue;
            var title = Encoding.UTF8.GetString(Convert.FromBase64String(blob.Metadata["title"]));
            results.Add(new(id, title, blob.Properties.LastModified.Value));
        }
        return results.OrderByDescending(item => item.SavedAt).ToArray();
    }

    internal async Task<Guid> SavePreparedAsync(string room, string title, PreparedBoard board)
    {
        await EnsurePrivateAsync();
        var id = Guid.NewGuid();
        var blob = container.GetBlobClient($"{PreparedPrefix(room)}{id:N}.json");
        await blob.UploadAsync(BinaryData.FromObjectAsJson(board, JsonOptions), new BlobUploadOptions
        {
            Metadata = new Dictionary<string, string> { ["title"] = Convert.ToBase64String(Encoding.UTF8.GetBytes(title)) },
            Conditions = new BlobRequestConditions { IfNoneMatch = ETag.All },
            HttpHeaders = new BlobHttpHeaders { ContentType = "application/json", CacheControl = "no-store" }
        });
        return id;
    }

    internal async Task<PreparedBoard> LoadPreparedAsync(string room, Guid id)
    {
        if (!await ExistsPrivateAsync()) return null;
        return (await ReadAsync<PreparedBoard>(container.GetBlobClient($"{PreparedPrefix(room)}{id:N}.json"))).Value;
    }

    internal async Task<bool> RemovePreparedAsync(string room, Guid id)
    {
        if (!await ExistsPrivateAsync()) return false;
        return (await container.GetBlobClient($"{PreparedPrefix(room)}{id:N}.json").DeleteIfExistsAsync()).Value;
    }
}
