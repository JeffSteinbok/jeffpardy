using System.Globalization;
using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Jeffpardy;

return await HistoryImport.RunAsync();

internal static class HistoryImport
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { AllowDuplicateProperties = false };

    internal sealed record Request(string[] Boards, string Review, string Server, bool Apply);
    internal sealed record Board(Round[] Rounds, BoardCategory FinalJeffpardyCategory);
    internal sealed record Round(int? Id, BoardCategory[] Categories);
    internal sealed record BoardCategory(string Title, string ArchiveId, CategoryClue[] Clues);
    internal sealed record Review(string GameKey, string BoardSha256, string PlayedDate, ReviewedCategory[] Categories);
    internal sealed record ReviewedCategory(
        [property: JsonRequired] int Round, [property: JsonRequired] int Category, int[] Clues, string Identity);
    private sealed record Candidate(int Source, CompletedGame Game);

    public static async Task<int> RunAsync()
    {
        try
        {
            var request = await JsonSerializer.DeserializeAsync<Request>(Console.OpenStandardInput(), Json);
            using var client = Connect(request.Server);
            var reviews = request.Review == null
                ? new Dictionary<string, Review>()
                : JsonSerializer.Deserialize<Dictionary<string, Review>>(File.ReadAllBytes(request.Review), Json);
            if (reviews == null)
                throw new ImportException("invalid review manifest");

            var existing = client == null ? [] : await ReadHistoryAsync(client);
            var byId = existing.ToDictionary(game => game.Id);
            var candidates = new List<Candidate>();
            var unmatchedReviews = reviews.Keys.ToHashSet(StringComparer.Ordinal);
            var uncertain = 0;
            for (var i = 0; i < request.Boards.Length; i++)
            {
                var path = request.Boards[i];
                var name = Path.GetFileName(path);
                unmatchedReviews.Remove(name);
                try
                {
                    reviews.TryGetValue(name, out var review);
                    var (game, unconfirmed) = BuildGame(path, review);
                    candidates.Add(new Candidate(i + 1, game));
                    Console.WriteLine($"Board {i + 1}: {game.Clues.Count} confirmed clue(s), " +
                        $"{unconfirmed} unconfirmed clue(s) excluded.");
                }
                catch (Exception ex) when (ex is ImportException or JsonException or IOException or UnauthorizedAccessException)
                {
                    uncertain++;
                    var reason = ex is ImportException ? ex.Message : "unreadable board or invalid board JSON";
                    Console.WriteLine($"Board {i + 1}: review needed ({reason}).");
                }
            }

            var duplicates = 0;
            var conflicts = 0;
            var ready = new List<CompletedGame>();
            var retries = new List<CompletedGame>();
            foreach (var group in candidates.GroupBy(candidate => candidate.Game.Id))
            {
                var first = group.First();
                var sources = string.Join(", ", group.Select(candidate => candidate.Source));
                if (group.Any(candidate => !first.Game.HasSamePlayRecord(candidate.Game)))
                {
                    conflicts++;
                    Console.WriteLine($"Boards {sources}: conflicting entries for one game key.");
                    continue;
                }

                if (group.Count() > 1)
                {
                    duplicates += group.Count() - 1;
                    Console.WriteLine($"Boards {sources}: duplicate entries for one game key.");
                }

                if (byId.TryGetValue(first.Game.Id, out var saved))
                {
                    if (first.Game.HasSamePlayRecord(saved))
                    {
                        duplicates++;
                        retries.Add(first.Game);
                        Console.WriteLine($"Board {first.Source}: already in room history.");
                    }
                    else
                    {
                        conflicts++;
                        Console.WriteLine($"Board {first.Source}: game key conflicts with room history.");
                    }
                    continue;
                }
                ready.Add(first.Game);
            }

            Console.WriteLine($"{(request.Apply ? "Apply" : "Dry run")}: {ready.Count} new game(s), " +
                $"{duplicates} duplicate(s), {conflicts} conflict(s), {uncertain} board(s) needing review, " +
                $"{unmatchedReviews.Count} review entry/entries without a source board.");
            if (client == null)
                Console.WriteLine("Room history comparison was skipped (offline scan).");
            if (!request.Apply)
                return 0;
            if (client == null)
                throw new ImportException("apply requires a server");

            foreach (var game in ready.Concat(retries))
            {
                // Retries also repair a category index if a previous write failed after saving its game.
                using var response = await client.PutAsJsonAsync($"api/RoomHistory/Games/{game.Id:D}/Import", game, Json);
                RequireStatus(response, HttpStatusCode.NoContent);
            }
            Console.WriteLine($"Import requests completed for {ready.Count} new game(s) and {retries.Count} existing game(s).");
            return 0;
        }
        catch (ImportException ex)
        {
            Console.Error.WriteLine($"Import stopped ({ex.Message}).");
        }
        catch (Exception ex) when (ex is JsonException or IOException or UnauthorizedAccessException or
            HttpRequestException or OperationCanceledException or ArgumentException or InvalidOperationException)
        {
            // Exception details can include private filenames, payloads, or connection information.
            Console.Error.WriteLine("Import stopped (input could not be read or the history service could not be reached).");
        }
        return 1;
    }

    internal static (CompletedGame Game, int Unconfirmed) BuildGame(string path, Review review)
    {
        if (review == null)
            throw new ImportException("play status unknown");
        if (string.IsNullOrWhiteSpace(review.GameKey) || review.GameKey != review.GameKey.Trim())
            throw new ImportException("missing or invalid stable game key");
        if (!DateOnly.TryParseExact(review.PlayedDate, "yyyy-MM-dd", CultureInfo.InvariantCulture,
            DateTimeStyles.None, out var date) || date == DateOnly.MinValue)
            throw new ImportException("missing or invalid recorded play date");

        var bytes = File.ReadAllBytes(path);
        if (!Convert.ToHexString(SHA256.HashData(bytes)).Equals(review.BoardSha256, StringComparison.OrdinalIgnoreCase))
            throw new ImportException("board digest differs from reviewed copy");
        var board = JsonSerializer.Deserialize<Board>(StripBom(bytes), Json);
        if (board?.Rounds == null || board.Rounds.Any(round => round?.Id is not (0 or 1) ||
            round.Categories == null) || board.Rounds.Select(round => round.Id).Distinct().Count() != board.Rounds.Length)
            throw new ImportException("invalid round data");
        if (review.Categories is not { Length: > 0 } || review.Categories.Any(selection => selection == null) ||
            review.Categories.Select(selection => (selection.Round, selection.Category)).Distinct().Count() != review.Categories.Length)
            throw new ImportException("missing or repeated category selections");

        var playedAt = new DateTimeOffset(date.ToDateTime(new TimeOnly(12, 0)), TimeSpan.Zero);
        var clues = new List<PlayedClue>();
        foreach (var selection in review.Categories.OrderBy(item => item.Round).ThenBy(item => item.Category))
        {
            var categories = selection.Round == 2 ? new[] { board.FinalJeffpardyCategory }
                : board.Rounds.SingleOrDefault(round => round.Id == selection.Round)?.Categories;
            if (categories == null || selection.Category < 0 || selection.Category >= categories.Length ||
                categories[selection.Category] is not { Clues.Length: > 0 } category ||
                string.IsNullOrWhiteSpace(category.Title) ||
                category.Clues.Any(clue => string.IsNullOrWhiteSpace(clue?.Clue) || string.IsNullOrWhiteSpace(clue.Question)))
                throw new ImportException("category selection or clue data is invalid");
            if (selection.Clues is not { Length: > 0 } || selection.Clues.Distinct().Count() != selection.Clues.Length ||
                selection.Clues.Any(index => index < 0 || index >= category.Clues.Length))
                throw new ImportException("missing, repeated, or out-of-range clue selection");

            var identityCategory = new Category
            {
                ArchiveId = ResolveArchiveId(selection.Identity, category.ArchiveId),
                Clues = category.Clues
            };
            var categoryId = HistoryIdentity.CategoryId(identityCategory);
            foreach (var index in selection.Clues.Order())
            {
                clues.Add(new PlayedClue(selection.Round, categoryId, category.Title,
                    HistoryIdentity.ClueId(identityCategory, index), category.Clues[index].Clue, playedAt, [], [],
                    selection.Round == 2 ? null : (index + 1) * 100 * (selection.Round + 1)));
            }
        }

        var total = board.Rounds.SelectMany(round => round.Categories).Sum(category => category?.Clues?.Length ?? 0)
            + (board.FinalJeffpardyCategory?.Clues?.Length ?? 0);
        var id = new Guid(SHA256.HashData(Encoding.UTF8.GetBytes("jeffpardy:main:onedrive:v1:" + review.GameKey))
            .AsSpan(0, 16));
        return (new CompletedGame(id, playedAt, [], clues, date), total - clues.Count);
    }

    private static ReadOnlySpan<byte> StripBom(byte[] bytes) =>
        bytes.AsSpan().StartsWith(Encoding.UTF8.Preamble) ? bytes.AsSpan(Encoding.UTF8.Preamble.Length) : bytes;

    private static string ResolveArchiveId(string reviewedIdentity, string savedIdentity)
    {
        if (reviewedIdentity == "custom")
            return null;
        var identity = reviewedIdentity ?? savedIdentity ?? "";
        var match = Regex.Match(identity, @"\Aarchive:([0-9]+)/([^/\\\s]+\.json)/([0-9]+)\z");
        if (!match.Success || !int.TryParse(match.Groups[1].Value, out var season) ||
            !int.TryParse(match.Groups[3].Value, out var index))
            throw new ImportException("archive identity missing or invalid. Review as archive or custom");
        return HistoryIdentity.Archive(season, match.Groups[2].Value, index);
    }

    private static HttpClient Connect(string server)
    {
        if (server == null)
            return null;
        if (!Uri.TryCreate(server, UriKind.Absolute, out var uri) || !string.IsNullOrEmpty(uri.UserInfo) ||
            uri.AbsolutePath != "/" || uri.Query.Length != 0 || uri.Fragment.Length != 0 ||
            (uri.Scheme != "https" && !(uri.IsLoopback && uri.Scheme == "http")))
            throw new ImportException("server must be an HTTPS origin or a loopback HTTP origin");

        var accessCode = Environment.GetEnvironmentVariable("JEFFPARDY_IMPORT_ACCESS_CODE");
        if (string.IsNullOrWhiteSpace(accessCode))
            throw new ImportException("host access code environment variable is required");
        var client = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false }) { BaseAddress = uri };
        client.DefaultRequestHeaders.Add("X-Access-Code", accessCode);
        return client;
    }

    private static async Task<CompletedGame[]> ReadHistoryAsync(HttpClient client)
    {
        using var response = await client.GetAsync("api/RoomHistory/Games");
        RequireStatus(response, HttpStatusCode.OK);
        return await response.Content.ReadFromJsonAsync<CompletedGame[]>(Json);
    }

    private static void RequireStatus(HttpResponseMessage response, HttpStatusCode expected)
    {
        if (response.StatusCode != expected)
            throw new ImportException($"history endpoint returned HTTP {(int)response.StatusCode}");
    }

    internal sealed class ImportException(string message) : Exception(message);
}
