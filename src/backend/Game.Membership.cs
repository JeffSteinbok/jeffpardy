using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.SignalR;

namespace Jeffpardy;

partial class Game
{
    // Serialize group changes and roster/winner publications across awaits. In particular,
    // a reconnect must never finish adding a connection after removal has swept its slot.
    private readonly SemaphoreSlim membership = new(1, 1);
    private readonly HashSet<string> removedPlayers = new();
    private readonly HashSet<string> removedConnections = new();
    // A second web tab may still be on the registration screen for this same slot.
    private readonly Dictionary<string, string> lobbyIdentities = new();
    private int nextSeat;

    private async Task ChangeMembershipAsync(Func<Task> change)
    {
        await membership.WaitAsync();
        try { await change(); }
        finally { membership.Release(); }
    }

    public Task RemovePlayerAsync(string host, Guid slot) => ChangeMembershipAsync(async () =>
    {
        string[] targets;
        bool resetWinner;
        lock (_lock)
        {
            if (!hostConnections.Contains(host)) throw new HubException("Only a connected host can remove players.");
            var player = players.Values.SingleOrDefault(p => p.Slot == slot)
                ?? throw new HubException("Player no longer available.");
            removedPlayers.Add(player.PlayerId);
            players.Remove(player.PlayerId);
            targets = connectionToPlayerId.Concat(lobbyIdentities)
                .Where(pair => pair.Value == player.PlayerId).Select(pair => pair.Key).ToArray();
            foreach (var id in targets)
            {
                ForgetConnection(id);
            }

            // Keep earned scores, recorded history and accepted ballots. Only pending
            // attempts participate in the next winner selection.
            buzzerAttempts.RemoveAll(a => a.Player == player);
            resetWinner = winningBuzzerUser == player && !isBuzzerActive;
            if (winningBuzzerUser == player)
            {
                if (resetWinner)
                {
                    buzzerWinnerTeams.Remove(player.Team);
                    buzzerAttempts.Clear();
                    buzzerGeneration++;
                }
                var next = buzzerAttempts.OrderBy(a => a.TimeInMilliseconds).FirstOrDefault();
                winningBuzzerUser = next.Player;
                winningBuzzerTimeInMilliseconds = next.Player == null ? int.MaxValue : next.TimeInMilliseconds;
                if (next.Player == null) buzzerWindowTimer.Stop();
            }
        }

        await Task.WhenAll(targets.Select(NotifyRemovalAsync));
        if (resetWinner) await gameHubContext.Clients.Group(GameCode).SendAsync("resetBuzzer");
        await SendUserListToAllClientsAsync();
    });

    private void ForgetConnection(string connectionId)
    {
        lobbyIdentities.Remove(connectionId);
        connectionToPlayerId.Remove(connectionId);
        removedConnections.Add(connectionId);
        connections.Remove(connectionId);
    }

    private Task RevokeAsync(string connectionId)
    {
        lock (_lock) ForgetConnection(connectionId);
        return NotifyRemovalAsync(connectionId);
    }

    private async Task NotifyRemovalAsync(string connectionId)
    {
        await gameHubContext.Groups.RemoveFromGroupAsync(connectionId, GameCode);
        await gameHubContext.Clients.Client(connectionId).SendAsync("playerRemoved");
    }
}
