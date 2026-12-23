using System.Linq;
using System.Threading.Tasks;
using Microsoft.AspNetCore.SignalR;

namespace Jeffpardy;

partial class Game
{
    private bool roomAuthorized;

    internal void AuthorizeRoom()
    {
        lock (_lock) roomAuthorized = true;
    }

    internal void BeginFirstIntermission(string connectionId)
    {
        lock (_lock)
        {
            RequirePollHost(connectionId);
            if (!roomAuthorized || latestRound?.Id != 0 ||
                currentPhase is not (GamePhase.Round or GamePhase.FirstIntermission))
                throw new HubException("Only the room host can finish the first round.");
            currentPhase = GamePhase.FirstIntermission;
        }
    }

    private void RequireFirstIntermission(string connectionId)
    {
        RequirePollHost(connectionId);
        if (!roomAuthorized || categoryPoll != null || currentPhase != GamePhase.FirstIntermission)
            throw new HubException("Board voting is only available at the first intermission of an authorized room game.");
    }

    internal async Task<CategoryPollState> OpenRoundPollAsync(string connectionId, OpenRoundPollRequest request,
        RoomHistoryStorage history, ISeasonManifestCache manifest, ICategoryLoader loader)
    {
        Category[] first;
        lock (_lock)
        {
            RequireFirstIntermission(connectionId);
            first = latestRound.Categories ?? [];
        }

        if (request?.Prepared is not { Length: 6 } || !request.Prepared.All(CategoryPoll.IsPlayable) ||
            request.Prepared.Select(HistoryIdentity.CategoryId).Distinct().Count() != 6)
            throw new HubException("The prepared Super board needs six distinct categories with five complete clues each.");

        var used = first.Where(CategoryPoll.HasCategoryIdentity).Concat(request.Prepared).ToArray();
        var excluded = used.Select(HistoryIdentity.CategoryId).ToHashSet();
        excluded.Add(request.FinalArchiveId);
        if (history?.Enabled == true)
            excluded.UnionWith((await history.GetCategoryIndexAsync(HistoryIdentity.MainRoom)).Keys);

        var titles = used.Select(c => c.Title?.Trim()).ToHashSet(System.StringComparer.OrdinalIgnoreCase);
        var pool = manifest.DoubleJeopardyCategoryList.ToArray();
        System.Random.Shared.Shuffle(pool);
        var selected = pool.Where(c => !string.IsNullOrWhiteSpace(c.Title) &&
            excluded.Add(HistoryIdentity.Archive(c.Season, c.FileName, c.Index)) && titles.Add(c.Title.Trim()))
            .Take(6).ToArray();
        if (selected.Length != 6)
            throw new HubException("There are fewer than six unused Super categories. Play the original round.");

        var alternative = await Task.WhenAll(selected.Select(loader.LoadCategoryAsync));
        if (!alternative.All(CategoryPoll.IsPlayable))
            throw new HubException("Could not build a complete Super board. Try again or play the original round.");

        CategoryPollState result;
        lock (_lock)
        {
            RequireFirstIntermission(connectionId);
            categoryPoll = new CategoryPoll(1, [request.Prepared, alternative], [], false,
                pollClock.GetUtcNow().AddSeconds(CategoryPoll.DefaultSeconds));
            result = PollState(connectionId);
        }
        await NotifyCategoryPollAsync();
        return result;
    }
}
