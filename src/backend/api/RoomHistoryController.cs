using System;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Configuration;

namespace Jeffpardy;

[ApiController]
[Route("api/RoomHistory")]
public sealed class RoomHistoryController(RoomHistoryStorage storage, GameCache games, IConfiguration configuration = null) : ControllerBase
{
    private const string Room = HistoryIdentity.MainRoom;

    public record RegisterRequest(string GameCode, string HostCode, bool? SaveStats = null);

    [HttpGet("Enabled")]
    public object Enabled() => new { storage.Enabled };

    [HttpPost("Register")]
    [ServiceFilter(typeof(AccessCodeFilter))]
    public IActionResult Register(RegisterRequest request)
    {
        // AccessCodeFilter also allows an empty code on unconfigured installations.
        var roomAuthorized = !string.IsNullOrWhiteSpace(configuration?["AccessCode"]);
        if (!storage.Enabled && !roomAuthorized) return NotFound();
        if (!IsGameCode(request.GameCode) || !IsGameCode(request.HostCode)) return BadRequest();
        try
        {
            Guid? id = storage.Enabled
                ? games.RegisterHistoryGame(request.GameCode, request.HostCode, request.SaveStats)
                : null;
            if (roomAuthorized) games.AuthorizeRoom(request.GameCode, request.HostCode);
            return Ok(new { id, roomAuthorized, saveStats = games.SavesStats(request.GameCode) });
        }
        catch (ArgumentException)
        {
            return Conflict();
        }
    }

    [HttpGet("Lobby/{gameCode}/Roster")]
    public Task<IActionResult> LobbyRoster(string gameCode)
    {
        return RoomRoster(IsGameCode(gameCode) ? games.GetHistoryRoom(gameCode) : null);
    }

    [HttpGet("Roster")]
    [ServiceFilter(typeof(AccessCodeFilter))]
    public Task<IActionResult> Roster() => RoomRoster(Room);

    private async Task<IActionResult> RoomRoster(string room)
    {
        if (!storage.Enabled || room == null) return NotFound();
        var (players, publicId) = await storage.GetRosterWithIdAsync(room);
        Response.Headers["X-Jeffpardy-Room-Id"] = publicId.ToString("D");
        return PrivateResult(players);
    }

    [HttpGet("Games")]
    [ServiceFilter(typeof(AccessCodeFilter))]
    public async Task<IActionResult> History() => storage.Enabled
        ? PrivateResult((await storage.GetGamesAsync(Room)).OrderByDescending(game => game.CompletedAt))
        : NotFound();

    [HttpGet("Summaries")]
    [ServiceFilter(typeof(AccessCodeFilter))]
    public async Task<IActionResult> Summaries() =>
        storage.Enabled ? PrivateResult(await storage.GetSummariesAsync(Room)) : NotFound();

    [HttpGet("Games/{id:guid}")]
    [ServiceFilter(typeof(AccessCodeFilter))]
    public async Task<IActionResult> Detail(Guid id)
    {
        if (!storage.Enabled) return NotFound();
        var game = await storage.GetGameAsync(Room, id);
        return game == null ? NotFound() : PrivateResult(game);
    }

    [HttpGet("Categories")]
    [ServiceFilter(typeof(AccessCodeFilter))]
    public async Task<IActionResult> Categories() =>
        storage.Enabled ? PrivateResult(await storage.GetCategoryGamesAsync(Room)) : NotFound();

    [HttpPut("Games/{id:guid}/Import")]
    [ServiceFilter(typeof(AccessCodeFilter))]
    public async Task<IActionResult> Import(Guid id, CompletedGame game)
    {
        if (!storage.Enabled) return NotFound();
        if (id == Guid.Empty || id != game.Id || game.CompletedAt == default || game.Players == null ||
            game.Players.Any(entry => string.IsNullOrWhiteSpace(entry.Value?.Name)) ||
            game.Clues == null || game.Clues.Any(clue => clue == null || string.IsNullOrWhiteSpace(clue.CategoryId) ||
                string.IsNullOrWhiteSpace(clue.ClueId) || clue.PlayedAt == default ||
                clue.Buzzes == null || clue.Rulings == null ||
                clue.Buzzes.Any(buzz => buzz?.PlayerId == null || !game.Players.ContainsKey(buzz.PlayerId)) ||
                clue.Rulings.Any(ruling => ruling == null ||
                    (ruling.PlayerId != null && !game.Players.ContainsKey(ruling.PlayerId)))))
            return BadRequest();
        return await storage.ImportGameAsync(Room, game) ? NoContent() : Conflict();
    }

    [HttpPost("RebuildCategoryIndex")]
    [ServiceFilter(typeof(AccessCodeFilter))]
    public async Task<IActionResult> Rebuild() =>
        storage.Enabled ? PrivateResult(await storage.RebuildCategoryIndexAsync(Room)) : NotFound();

    private IActionResult PrivateResult(object value)
    {
        Response.Headers.CacheControl = "no-store";
        return Ok(value);
    }

    private static bool IsGameCode(string code) =>
        code != null && Regex.IsMatch(code, "\\A[A-Za-z0-9]{6}\\z");
}
