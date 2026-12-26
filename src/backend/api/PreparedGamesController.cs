using System;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.Extensions.Configuration;

namespace Jeffpardy;

public sealed class PreparedGameHostFilter(PreparedGameStore store, GameCache games, IConfiguration config) : IAuthorizationFilter
{
    public void OnAuthorization(AuthorizationFilterContext context)
    {
        var headers = context.HttpContext.Request.Headers;
        var access = config["AccessCode"];
        if (string.IsNullOrWhiteSpace(access) || headers["X-Access-Code"] != access ||
            !games.IsConnectedHost(headers["X-Game-Code"], headers["X-Host-Code"]))
            context.Result = new UnauthorizedResult();
        else if (!store.Storage.Enabled)
            context.Result = new StatusCodeResult(503);
    }
}

[ApiController]
[ServiceFilter(typeof(PreparedGameHostFilter))]
[Route("api/PreparedGames")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class PreparedGamesController(PreparedGameStore store) : ControllerBase
{
    // The deployment has a single configured room. Never take a room or blob path from the request.
    private const string Room = HistoryIdentity.MainRoom;
    public record SaveRequest(string Title, PreparedBoard Board);

    [HttpGet]
    public async Task<IActionResult> List() => Ok(await store.Storage.ListPreparedAsync(Room));

    [HttpPost]
    public async Task<IActionResult> Save(SaveRequest request)
    {
        var title = request?.Title?.Trim();
        if (string.IsNullOrEmpty(title) || title.Length > 100 || title.Any(char.IsControl) ||
            request.Board?.IsValid() != true) return BadRequest();
        return Ok(new { id = await store.Storage.SavePreparedAsync(Room, title, request.Board) });
    }

    [HttpGet("{id:guid}")]
    public async Task<IActionResult> Load(Guid id)
    {
        var board = await store.Storage.LoadPreparedAsync(Room, id);
        return board == null ? NotFound() : board.IsValid() ? Ok(board) : UnprocessableEntity();
    }

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Remove(Guid id) =>
        await store.Storage.RemovePreparedAsync(Room, id) ? NoContent() : NotFound();
}
