using Azure;
using Azure.Storage.Blobs;
using Azure.Storage.Blobs.Models;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Globalization;
using System.Text.Json;
using System.Threading.Tasks;

namespace Jeffpardy;

public sealed partial class RoomHistoryStorage(BlobContainerClient container, bool createContainer = false)
{
    public bool Enabled => container != null;

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private async Task EnsurePrivateAsync(bool createIfMissing = true)
    {
        if (createContainer && createIfMissing)
            await container.CreateIfNotExistsAsync(PublicAccessType.None);
        if ((await container.GetPropertiesAsync()).Value.PublicAccess is PublicAccessType.Blob or PublicAccessType.BlobContainer)
            throw new InvalidOperationException("Room history requires a private blob container.");
    }

    private static async Task<(T Value, ETag? ETag)> ReadAsync<T>(BlobClient blob)
    {
        try
        {
            var response = (await blob.DownloadContentAsync()).Value;
            return (response.Content.ToObjectFromJson<T>(JsonOptions), response.Details.ETag);
        }
        catch (RequestFailedException ex) when (ex.Status == 404)
        {
            return (default, null);
        }
    }

    private static async Task<bool> TryWriteAsync<T>(BlobClient blob, T value, ETag? etag, IDictionary<string, string> metadata = null)
    {
        try
        {
            await blob.UploadAsync(BinaryData.FromObjectAsJson(value, JsonOptions), new BlobUploadOptions
            {
                Metadata = value is CompletedGame game ? SummaryMetadata(game, metadata) : null,
                HttpHeaders = new BlobHttpHeaders { ContentType = "application/json" },
                Conditions = etag.HasValue
                    ? new BlobRequestConditions { IfMatch = etag.Value }
                    : new BlobRequestConditions { IfNoneMatch = ETag.All }
            });
            return true;
        }
        catch (RequestFailedException ex) when (ex.Status is 409 or 412)
        {
            return false;
        }
    }

    private static string RoomPrefix(string room) => $"rooms/{Uri.EscapeDataString(room)}/";

    private static Dictionary<string, string> SummaryMetadata(CompletedGame game, IDictionary<string, string> existing)
    {
        var metadata = new Dictionary<string, string>(existing ?? new Dictionary<string, string>(), StringComparer.OrdinalIgnoreCase)
        {
            ["completedAt"] = game.CompletedAt.ToString("O", CultureInfo.InvariantCulture),
            ["recordedPlayDate"] = game.RecordedPlayDate?.ToString("O", CultureInfo.InvariantCulture) ?? "live",
            ["hasRecap"] = game.Clues.Any(c => c.Buzzes.Count > 0 || c.Rulings.Count > 0).ToString()
        };
        return metadata;
    }

    private async Task<bool> ExistsPrivateAsync()
    {
        try
        {
            await EnsurePrivateAsync(createIfMissing: false);
            return true;
        }
        catch (RequestFailedException ex) when (createContainer && ex.Status == 404)
        {
            return false;
        }
    }

    private async IAsyncEnumerable<(BlobItem Item, Guid Id)> ListGamesAsync(string room)
    {
        var prefix = $"{RoomPrefix(room)}games/";
        await foreach (var item in container.GetBlobsAsync(BlobTraits.Metadata, BlobStates.None, prefix, cancellationToken: default))
            if (item.Name.EndsWith(".json", StringComparison.Ordinal) &&
                Guid.TryParseExact(item.Name[prefix.Length..^5], "N", out var id))
                yield return (item, id);
    }

    public async Task<List<HistorySummary>> GetSummariesAsync(string room)
    {
        var summaries = new List<HistorySummary>();
        if (!await ExistsPrivateAsync()) return summaries;
        await foreach (var (item, id) in ListGamesAsync(room))
        {
            var metadata = new Dictionary<string, string>(item.Metadata, StringComparer.OrdinalIgnoreCase);
            DateOnly date = default;
            if (DateTimeOffset.TryParseExact(metadata.GetValueOrDefault("completedAt"), "O",
                    CultureInfo.InvariantCulture, DateTimeStyles.None, out var completed) &&
                metadata.TryGetValue("recordedPlayDate", out var day) &&
                (day == "live" || DateOnly.TryParseExact(day, "O", CultureInfo.InvariantCulture, DateTimeStyles.None, out date)) &&
                bool.TryParse(metadata.GetValueOrDefault("hasRecap"), out var recap))
                summaries.Add(new(id, completed, day == "live" ? null : date, recap));
            else
                summaries.Add(new(id, null, null, null));
        }
        return summaries;
    }

    public async Task<CompletedGame> GetGameAsync(string room, Guid id)
    {
        if (!await ExistsPrivateAsync()) return null;
        var (game, _) = await ReadAsync<CompletedGame>(container.GetBlobClient($"{RoomPrefix(room)}games/{id:N}.json"));
        return game?.Id == id ? game : null;
    }

    public record BackfillResult(int Games, int RecordedDates, int Recaps, int Changes);

    public async Task<BackfillResult> BackfillAsync(string room, bool apply = false)
    {
        await EnsurePrivateAsync(createIfMissing: false);
        var games = 0;
        var recordedDates = 0;
        var recaps = 0;
        var changes = 0;
        await foreach (var (item, id) in ListGamesAsync(room))
        {
            var blob = container.GetBlobClient(item.Name);
            // Take the body, metadata and ETag from the same snapshot.
            var snapshot = (await blob.DownloadContentAsync()).Value;
            var game = snapshot.Content.ToObjectFromJson<CompletedGame>(JsonOptions);
            if (game?.Id != id || game.CompletedAt == default)
                throw new InvalidOperationException("Invalid game. Check the records and retry.");
            var original = snapshot.Details.Metadata;
            var metadata = SummaryMetadata(game, original);
            games++;
            if (game.RecordedPlayDate.HasValue) recordedDates++;
            if (bool.Parse(metadata["hasRecap"])) recaps++;
            if (metadata.Count == original.Count && original.All(pair => metadata[pair.Key] == pair.Value)) continue;
            changes++;
            if (apply)
                await blob.SetMetadataAsync(metadata, new BlobRequestConditions { IfMatch = snapshot.Details.ETag });
        }
        if (apply) await RebuildCategoryIndexAsync(room);
        return new(games, recordedDates, recaps, changes);
    }

    public async Task<CategoryGame[]> GetCategoryGamesAsync(string room)
    {
        if (!await ExistsPrivateAsync()) return [];
        var (games, _) = await ReadAsync<CategoryGame[]>(container.GetBlobClient($"{RoomPrefix(room)}category-games.json"));
        if (games != null)
        {
            if (games.Any(game => game.Id == Guid.Empty || game.PlayerIds == null))
                throw new InvalidOperationException("Room history needs a category index rebuild.");
            return games;
        }
        // Legacy stores need an explicit rebuild. Never trigger a game scan from a tab.
        await foreach (var _ in ListGamesAsync(room))
            throw new InvalidOperationException("Category history needs a rebuild.");
        return [];
    }

    public async Task SaveGameAsync(string room, CompletedGame game)
    {
        await EnsurePrivateAsync();
        await TryWriteAsync(container.GetBlobClient($"{RoomPrefix(room)}games/{game.Id:N}.json"), game, null);
        // Rebuild on retries too, including a retry after the game write succeeded but the index write failed.
        await RebuildCategoryIndexAsync(room);
    }

    public async Task<bool> ImportGameAsync(string room, CompletedGame game)
    {
        await EnsurePrivateAsync();
        var blob = container.GetBlobClient($"{RoomPrefix(room)}games/{game.Id:N}.json");
        if (!await TryWriteAsync(blob, game, null))
        {
            var (saved, _) = await ReadAsync<CompletedGame>(blob);
            if (saved == null || !game.HasSamePlayRecord(saved))
                return false;
        }

        // A prior attempt may have written the game and failed to update the index.
        await RebuildCategoryIndexAsync(room);
        return true;
    }

    public async Task<bool> CorrectGameAsync(string room, Guid id, Func<CompletedGame, bool> correct)
    {
        await EnsurePrivateAsync();
        var blob = container.GetBlobClient($"{RoomPrefix(room)}games/{id:N}.json");
        for (var attempt = 0; attempt < 10; attempt++)
        {
            var (game, etag) = await ReadAsync<CompletedGame>(blob);
            if (game == null || !correct(game)) return false;
            var properties = await blob.GetPropertiesAsync();
            if (await TryWriteAsync(blob, game, etag, properties.Value.Metadata)) return true;
        }
        throw new InvalidOperationException("The game changed repeatedly. Retry the correction.");
    }

    public async Task<IReadOnlyList<CompletedGame>> GetGamesAsync(string room)
    {
        if (!await ExistsPrivateAsync()) return [];
        var games = new List<CompletedGame>();
        await foreach (var item in container.GetBlobsAsync(BlobTraits.None, BlobStates.None, $"{RoomPrefix(room)}games/", cancellationToken: default))
        {
            var (game, _) = await ReadAsync<CompletedGame>(container.GetBlobClient(item.Name));
            if (game != null)
                games.Add(game);
        }
        return games;
    }

    public async Task<Dictionary<string, CategoryHistory>> GetCategoryIndexAsync(string room)
    {
        await EnsurePrivateAsync();
        var (index, _) = await ReadAsync<Dictionary<string, CategoryHistory>>(
            container.GetBlobClient($"{RoomPrefix(room)}category-index.json"));
        return index ?? await RebuildCategoryIndexAsync(room);
    }

    public async Task<Dictionary<string, CategoryHistory>> RebuildCategoryIndexAsync(string room)
    {
        await EnsurePrivateAsync();
        var blob = container.GetBlobClient($"{RoomPrefix(room)}category-index.json");
        var titles = container.GetBlobClient($"{RoomPrefix(room)}category-games.json");
        for (var attempt = 0; attempt < 10; attempt++)
        {
            // Read the version before scanning so another writer's index cannot be replaced by an older scan.
            var (_, etag) = await ReadAsync<Dictionary<string, CategoryHistory>>(blob);
            var (_, titleVersion) = await ReadAsync<CategoryGame[]>(titles);
            var games = await GetGamesAsync(room);
            var appearances = games.Select(game => new CategoryGame(game.CompletedAt, game.RecordedPlayDate,
                game.Clues.DistinctBy(c => (c.Round, c.CategoryId)).Select(c => c.Category).ToArray(),
                game.Id, game.Players.Values.Select(p => p.Id).Where(id => id != Guid.Empty).Distinct().ToArray())).ToArray();
            var index = games.SelectMany(game => game.Clues.Select(clue => (game.Id, game.RecordedPlayDate, Clue: clue)))
                .GroupBy(entry => entry.Clue.CategoryId)
                .ToDictionary(group => group.Key, group =>
                {
                    var ids = group.Select(entry => entry.Id).Distinct().Order().ToArray();
                    var last = group.OrderByDescending(entry => entry.Clue.PlayedAt).ThenByDescending(entry => entry.Id).First();
                    return new CategoryHistory(last.Clue.PlayedAt, ids.Length, ids, last.RecordedPlayDate);
                });

            if (await TryWriteAsync(titles, appearances, titleVersion) && await TryWriteAsync(blob, index, etag))
                return index;
        }
        throw new InvalidOperationException("The category index changed repeatedly. Retry the operation.");
    }

    internal async Task<(RoomPlayer[] Players, Guid PublicId)> GetRosterWithIdAsync(string room)
    {
        var players = await GetRosterAsync(room);
        var blob = container.GetBlobClient($"{RoomPrefix(room)}public-id.json");
        var (id, etag) = await ReadAsync<Guid>(blob);
        if (!etag.HasValue)
        {
            // Concurrent first reads must all return the winning create-only write.
            id = Guid.NewGuid();
            if (!await TryWriteAsync(blob, id, null))
                (id, _) = await ReadAsync<Guid>(blob);
        }
        if (id == Guid.Empty) throw new InvalidOperationException("Invalid public room ID.");
        return (players, id);
    }

    public async Task<RoomPlayer[]> GetRosterAsync(string room)
    {
        await EnsurePrivateAsync();
        var (roster, _) = await ReadAsync<RoomPlayer[]>(container.GetBlobClient($"{RoomPrefix(room)}roster.json"));
        return roster ?? [];
    }

    public async Task<RoomPlayer> SavePlayerAsync(string room, RoomPlayer player)
    {
        await EnsurePrivateAsync();
        var blob = container.GetBlobClient($"{RoomPrefix(room)}roster.json");
        for (var attempt = 0; attempt < 10; attempt++)
        {
            var (existing, etag) = await ReadAsync<RoomPlayer[]>(blob);
            var roster = (existing ?? []).Where(entry => entry.Id != player.Id).Append(player)
                .OrderBy(entry => entry.Name, StringComparer.OrdinalIgnoreCase).ToArray();
            if (await TryWriteAsync(blob, roster, etag))
                return player;
        }
        throw new InvalidOperationException("The room roster changed repeatedly. Retry the operation.");
    }
}
