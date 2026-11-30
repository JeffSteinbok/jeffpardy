using Azure;
using Azure.Storage.Blobs;
using Azure.Storage.Blobs.Models;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;

namespace Jeffpardy;

public sealed class RoomHistoryStorage(BlobContainerClient container, bool createContainer = false)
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

    private static async Task<bool> TryWriteAsync<T>(BlobClient blob, T value, ETag? etag)
    {
        try
        {
            await blob.UploadAsync(BinaryData.FromObjectAsJson(value, JsonOptions), new BlobUploadOptions
            {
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
            if (await TryWriteAsync(blob, game, etag)) return true;
        }
        throw new InvalidOperationException("The game changed repeatedly. Retry the correction.");
    }

    public async Task<IReadOnlyList<CompletedGame>> GetGamesAsync(string room)
    {
        try
        {
            await EnsurePrivateAsync(createIfMissing: false);
        }
        catch (RequestFailedException ex) when (createContainer && ex.Status == 404)
        {
            return [];
        }
        var games = new List<CompletedGame>();
        await foreach (var item in container.GetBlobsAsync(prefix: $"{RoomPrefix(room)}games/"))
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
        for (var attempt = 0; attempt < 10; attempt++)
        {
            // Read the version before scanning so another writer's index cannot be replaced by an older scan.
            var (_, etag) = await ReadAsync<Dictionary<string, CategoryHistory>>(blob);
            var games = await GetGamesAsync(room);
            var index = games.SelectMany(game => game.Clues.Select(clue => (game.Id, game.RecordedPlayDate, Clue: clue)))
                .GroupBy(entry => entry.Clue.CategoryId)
                .ToDictionary(group => group.Key, group =>
                {
                    var ids = group.Select(entry => entry.Id).Distinct().Order().ToArray();
                    var last = group.OrderByDescending(entry => entry.Clue.PlayedAt).ThenByDescending(entry => entry.Id).First();
                    return new CategoryHistory(last.Clue.PlayedAt, ids.Length, ids, last.RecordedPlayDate);
                });

            if (await TryWriteAsync(blob, index, etag))
                return index;
        }
        throw new InvalidOperationException("The category index changed repeatedly. Retry the operation.");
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
