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
    public record BuzzCorrection(string PlayerId, bool Won);
    public record RulingCorrection(string Team, string PlayerId, bool? Correct);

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
    public async Task<IActionResult> LobbyRoster(string gameCode)
    {
        if (!storage.Enabled || !IsGameCode(gameCode) || !games.HasHistory(gameCode)) return NotFound();
        Response.Headers.CacheControl = "no-store";
        return Ok(await games.GetLobbyRosterAsync(gameCode));
    }

    [HttpGet("Roster")]
    [ServiceFilter(typeof(AccessCodeFilter))]
    public async Task<IActionResult> Roster() =>
        storage.Enabled ? PrivateResult(await storage.GetRosterAsync(Room)) : NotFound();

    [HttpPut("Roster/{id:guid}")]
    [ServiceFilter(typeof(AccessCodeFilter))]
    public async Task<IActionResult> SavePlayer(Guid id, RoomPlayer request)
    {
        if (!storage.Enabled) return NotFound();
        if (id == Guid.Empty || string.IsNullOrWhiteSpace(request.Name) || request.Name.Trim().Length > 80)
            return BadRequest();
        return PrivateResult(await storage.SavePlayerAsync(Room, new RoomPlayer(id, request.Name.Trim())));
    }

    [HttpGet("Games")]
    [ServiceFilter(typeof(AccessCodeFilter))]
    public async Task<IActionResult> History() => storage.Enabled
        ? PrivateResult((await storage.GetGamesAsync(Room)).OrderByDescending(game => game.CompletedAt))
        : NotFound();

    [HttpPut("Games/{id:guid}/Players/{playerId}")]
    [ServiceFilter(typeof(AccessCodeFilter))]
    public async Task<IActionResult> CorrectPlayer(Guid id, string playerId, RoomPlayer request)
    {
        if (!storage.Enabled) return NotFound();
        var player = request.Id == Guid.Empty
            ? new RoomPlayer(Guid.Empty, request.Name?.Trim())
            : (await storage.GetRosterAsync(Room)).FirstOrDefault(entry => entry.Id == request.Id);
        if (string.IsNullOrWhiteSpace(player?.Name) || player.Name.Length > 80) return BadRequest();
        var changed = await storage.CorrectGameAsync(Room, id, game =>
        {
            if (!game.Players.ContainsKey(playerId)) return false;
            game.Players[playerId] = player;
            return true;
        });
        return changed ? NoContent() : NotFound();
    }

    [HttpPut("Games/{id:guid}/Clues/{index:int}/Buzzes/{attempt:int}")]
    [ServiceFilter(typeof(AccessCodeFilter))]
    public async Task<IActionResult> CorrectBuzz(Guid id, int index, int attempt, BuzzCorrection request)
    {
        if (!storage.Enabled) return NotFound();
        var changed = await storage.CorrectGameAsync(Room, id, game =>
        {
            if (index < 0 || index >= game.Clues.Count || request.PlayerId == null ||
                !game.Players.ContainsKey(request.PlayerId)) return false;
            var buzzes = game.Clues[index].Buzzes;
            if (attempt < 0 || attempt >= buzzes.Count) return false;
            var buzz = buzzes[attempt];
            if (request.Won && buzz.Window != 0)
            {
                for (var i = 0; i < buzzes.Count; i++)
                    if (buzzes[i].Window == buzz.Window && buzzes[i].Won)
                        buzzes[i] = buzzes[i] with { Won = false };
            }
            buzzes[attempt] = buzz with { PlayerId = request.PlayerId, Won = request.Won };
            return true;
        });
        return changed ? NoContent() : NotFound();
    }

    [HttpPut("Games/{id:guid}/Clues/{index:int}/Rulings")]
    [ServiceFilter(typeof(AccessCodeFilter))]
    public async Task<IActionResult> CorrectRuling(Guid id, int index, RulingCorrection request)
    {
        if (!storage.Enabled) return NotFound();
        if (string.IsNullOrWhiteSpace(request.Team) || request.Team.Length > 80) return BadRequest();
        var changed = await storage.CorrectGameAsync(Room, id, game =>
        {
            if (index < 0 || index >= game.Clues.Count ||
                (request.PlayerId != null && !game.Players.ContainsKey(request.PlayerId))) return false;
            var rulings = game.Clues[index].Rulings;
            var position = rulings.FindIndex(ruling => ruling.Team == request.Team);
            var correction = new AnswerRuling(request.PlayerId, request.Team, request.Correct);
            if (position < 0) rulings.Add(correction);
            else rulings[position] = correction;
            return true;
        });
        return changed ? NoContent() : NotFound();
    }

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
