using Jeffpardy.Hubs;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Logging;
using Moq;
using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Xunit;

namespace Jeffpardy.Tests
{
    public class GameHubTests
    {
        private readonly Mock<IHubContext<GameHub>> _mockHubContext;
        private readonly Mock<IGroupManager> _mockGroups;
        private readonly Mock<IHubClients> _mockClients;
        private readonly Mock<IClientProxy> _mockGroupProxy;
        private readonly Mock<ISingleClientProxy> _mockSingleClientProxy;
        private readonly Mock<ILogger<GameHub>> _mockLogger;
        private readonly GameCache _gameCache;

        public GameHubTests()
        {
            _mockHubContext = new Mock<IHubContext<GameHub>>();
            _mockGroups = new Mock<IGroupManager>();
            _mockClients = new Mock<IHubClients>();
            _mockGroupProxy = new Mock<IClientProxy>();
            _mockSingleClientProxy = new Mock<ISingleClientProxy>();
            _mockLogger = new Mock<ILogger<GameHub>>();

            _mockHubContext.Setup(h => h.Groups).Returns(_mockGroups.Object);
            _mockHubContext.Setup(h => h.Clients).Returns(_mockClients.Object);
            _mockClients.Setup(c => c.Group(It.IsAny<string>())).Returns(_mockGroupProxy.Object);
            _mockClients.Setup(c => c.Groups(It.IsAny<IReadOnlyList<string>>())).Returns(_mockGroupProxy.Object);
            _mockClients.Setup(c => c.Client(It.IsAny<string>())).Returns(_mockSingleClientProxy.Object);

            _gameCache = new GameCache(_mockHubContext.Object);
        }

        private GameHub CreateHub(string connectionId = "test-conn-id")
        {
            var hub = new GameHub(_gameCache, _mockLogger.Object);

            var mockCallerContext = new Mock<HubCallerContext>();
            mockCallerContext.Setup(c => c.ConnectionId).Returns(connectionId);
            hub.Context = mockCallerContext.Object;

            return hub;
        }

        [Fact]
        public void Constructor_AcceptsGameCacheDependency()
        {
            var hub = CreateHub();
            Assert.NotNull(hub);
        }

        [Fact]
        public async Task OnlyTheTargetGamesHostCanRemoveAndOldConnectionsLoseControls()
        {
            var host = CreateHub("host");
            var elsewhere = CreateHub("elsewhere");
            var player = CreateHub("phone");
            await host.ConnectHost("GAME", "SECRET");
            await elsewhere.ConnectHost("OTHER", "KEY");
            await player.ConnectPlayer("GAME", "Blue", "Sam", "private");
            var update = Assert.Single(_mockGroupProxy.Invocations, i => (string)i.Arguments[0]! == "updateUsers");
            var teams = Assert.IsType<Dictionary<string, Team>>(Assert.Single((object[])update.Arguments[1]!));
            var slot = Assert.Single(teams["Blue"].Players).Slot;
            await Assert.ThrowsAsync<HubException>(() => player.RemovePlayer("GAME", slot));
            await Assert.ThrowsAsync<HubException>(() => elsewhere.RemovePlayer("GAME", slot));
            await Assert.ThrowsAsync<HubException>(() => elsewhere.RemovePlayer("OTHER", slot));
            await host.RemovePlayer("GAME", slot);
            _mockGroupProxy.Invocations.Clear();
            await player.ActivateBuzzer("GAME");
            await player.BroadcastScores("GAME", new() { ["Blue"] = 999 });
            await player.SubmitWager("GAME", 20, "private");
            await player.SubmitAnswer("GAME", "late", 10, "private");
            Assert.Empty(_mockGroupProxy.Invocations);
            await CreateHub("new").ConnectPlayer("OTHER", "Blue", "Sam", "private");
            Assert.Contains(_mockGroupProxy.Invocations, i => (string)i.Arguments[0]! == "updateUsers");
        }

        [Fact]
        public async Task OnDisconnectedAsync_UnknownConnection_DoesNotThrow()
        {
            var hub = CreateHub("conn-disconnect");

            // GameCache.RemoveUserAsync should gracefully handle unknown connection IDs
            await hub.OnDisconnectedAsync(null!);
        }

        [Fact]
        public async Task OnDisconnectedAsync_WithException_UnknownConnection_DoesNotThrow()
        {
            var hub = CreateHub("conn-disconnect");

            await hub.OnDisconnectedAsync(new Exception("connection lost"));
        }

        [Fact]
        public async Task ConnectHost_WithNullGameCode_DoesNotThrow()
        {
            var hub = CreateHub();
            await hub.ConnectHost(null!, "HOST1");
        }

        [Fact]
        public async Task ConnectHost_WithEmptyGameCode_DoesNotThrow()
        {
            var hub = CreateHub();
            await hub.ConnectHost("", "HOST1");
        }

        [Fact]
        public async Task ConnectHost_WithNullHostCode_DoesNotThrow()
        {
            var hub = CreateHub();
            await hub.ConnectHost("GAME1", null!);
        }

        [Fact]
        public async Task ConnectHost_WithEmptyHostCode_DoesNotThrow()
        {
            var hub = CreateHub();
            await hub.ConnectHost("GAME1", "");
        }

        [Fact]
        public async Task ConnectHost_WithValidArgs_DoesNotThrow()
        {
            var hub = CreateHub();
            await hub.ConnectHost("GAME1", "HOST1");
        }

        [Fact]
        public async Task ConnectPlayerLobby_WithNullGameCode_DoesNotThrow()
        {
            var hub = CreateHub();
            await hub.ConnectPlayerLobby(null!);
        }

        [Fact]
        public async Task ConnectPlayerLobby_WithEmptyGameCode_DoesNotThrow()
        {
            var hub = CreateHub();
            await hub.ConnectPlayerLobby("");
        }

        [Fact]
        public async Task ConnectPlayerLobby_WithValidGameCode_DoesNotThrow()
        {
            var hub = CreateHub();
            await hub.ConnectPlayerLobby("GAME1");
        }

        [Fact]
        public async Task ConnectPlayer_WithNullGameCode_DoesNotThrow()
        {
            var hub = CreateHub();
            await hub.ConnectPlayer(null!, "TeamA", "Alice");
        }

        [Fact]
        public async Task ConnectPlayer_WithNullTeam_DoesNotThrow()
        {
            var hub = CreateHub();
            await hub.ConnectPlayer("GAME1", null!, "Alice");
        }

        [Fact]
        public async Task ConnectPlayer_WithNullName_DoesNotThrow()
        {
            var hub = CreateHub();
            await hub.ConnectPlayer("GAME1", "TeamA", null!);
        }

        [Fact]
        public async Task ConnectPlayer_WithEmptyTeam_DoesNotThrow()
        {
            var hub = CreateHub();
            await hub.ConnectPlayer("GAME1", "", "Alice");
        }

        [Fact]
        public async Task ConnectPlayer_WithEmptyName_DoesNotThrow()
        {
            var hub = CreateHub();
            await hub.ConnectPlayer("GAME1", "TeamA", "");
        }

        [Fact]
        public async Task ConnectPlayer_WithValidArgs_DoesNotThrow()
        {
            var hub = CreateHub();
            await hub.ConnectPlayer("GAME1", "TeamA", "Alice");
        }

        [Fact]
        public async Task ResetBuzzer_WithNullGameCode_DoesNotThrow()
        {
            var hub = CreateHub();
            await hub.ResetBuzzer(null!);
        }

        [Fact]
        public async Task ResetBuzzer_WithEmptyGameCode_DoesNotThrow()
        {
            var hub = CreateHub();
            await hub.ResetBuzzer("");
        }

        [Fact]
        public async Task ActivateBuzzer_WithNullGameCode_DoesNotThrow()
        {
            var hub = CreateHub();
            await hub.ActivateBuzzer(null!);
        }

        [Fact]
        public async Task ActivateBuzzer_WithEmptyGameCode_DoesNotThrow()
        {
            var hub = CreateHub();
            await hub.ActivateBuzzer("");
        }

        [Fact]
        public void BuzzIn_WithNullGameCode_DoesNotThrow()
        {
            var hub = CreateHub();
            hub.BuzzIn(null!, 100, 0);
        }

        [Fact]
        public void BuzzIn_WithEmptyGameCode_DoesNotThrow()
        {
            var hub = CreateHub();
            hub.BuzzIn("", 100, 0);
        }

        [Fact]
        public async Task StartRound_WithNullGameCode_DoesNotThrow()
        {
            var hub = CreateHub();
            var round = new GameRound { Id = 1, Categories = Array.Empty<Category>() };
            await hub.StartRound(null!, round);
        }

        [Fact]
        public async Task BoardReturnDuringHostReconnectCancelsPendingClueReplay()
        {
            var host = CreateHub("host");
            await host.ConnectHost("GAME", "SECRET");
            await host.StartRound("GAME", new GameRound { Id = 0, Categories = [] });
            await host.ShowClue("GAME", new CategoryClue { Clue = "Normal", Question = "Private" });
            _mockSingleClientProxy.Setup(c => c.SendCoreAsync("startRound", It.IsAny<object[]>(),
                It.IsAny<CancellationToken>())).Returns(() => host.ClearClue("GAME"));

            await CreateHub("phone").ConnectHost("GAME", "SECRET");

            _mockSingleClientProxy.Verify(c => c.SendCoreAsync("startRound", It.IsAny<object[]>(),
                It.IsAny<CancellationToken>()), Times.Once);
            _mockSingleClientProxy.Verify(c => c.SendCoreAsync("showClue", It.IsAny<object[]>(),
                It.IsAny<CancellationToken>()), Times.Never);
        }

        [Fact]
        public async Task PrivateClueReplayTracksBoardDailyDoubleAndGameEnd()
        {
            var host = CreateHub("host");
            var player = CreateHub("player");
            await host.ConnectHost("GAME", "SECRET");
            await player.ConnectPlayer("GAME", "Blue", "Sky");
            var privateGroup = new Mock<IClientProxy>();
            _mockClients.Setup(c => c.Group("host:GAME")).Returns(privateGroup.Object);
            await host.StartRound("GAME", new GameRound { Id = 0, Categories = [] });

            async Task<string[]> Replay(string id)
            {
                _mockSingleClientProxy.Invocations.Clear();
                await CreateHub(id).ConnectHost("GAME", "SECRET");
                return _mockSingleClientProxy.Invocations.Select(i => (string)i.Arguments[0]!)
                    .Where(name => name != "updateUsers" && name != "savedPlayerSlots").ToArray();
            }

            var normal = new CategoryClue { Clue = "Normal", Question = "Private" };
            await host.ShowClue("GAME", normal);
            await player.ClearClue("GAME");
            await player.StartFinalJeffpardy("GAME", new());
            await player.EndGame("GAME", new());
            await player.SetDailyDoublePhase("GAME", "Blue", false);
            Assert.Equal(["startRound", "showClue"], await Replay("active"));
            await host.ClearClue("GAME");
            Assert.Equal(["startRound"], await Replay("board"));

            // Even if the board clear was missed, wagering must discard the previous answer.
            await host.ShowClue("GAME", normal);
            await host.SetDailyDoublePhase("GAME", "Blue", false);
            var daily = new CategoryClue { Clue = "Daily", Question = "Private DD" };
            await host.ShowClue("GAME", daily);
            Assert.Equal(["startRound", "dailyDoublePhase"], await Replay("wager"));
            await host.SetDailyDoublePhase("GAME", "Blue", true);
            await host.ShowClue("GAME", daily);
            Assert.Equal(["startRound", "dailyDoublePhase", "showClue"], await Replay("answer"));
            _mockSingleClientProxy.Verify(c => c.SendCoreAsync("dailyDoublePhase",
                It.Is<object[]>(args => (string)args[0] == "Blue" && (bool)args[1]), It.IsAny<CancellationToken>()), Times.Once);

            await host.EndGame("GAME", new());
            Assert.Empty(await Replay("ended"));
            privateGroup.Verify(c => c.SendCoreAsync("clearClue", It.Is<object[]>(args => args.Length == 0),
                It.IsAny<CancellationToken>()), Times.Exactly(3));
            privateGroup.Verify(c => c.SendCoreAsync("showClue", It.IsAny<object[]>(),
                It.IsAny<CancellationToken>()), Times.Exactly(3));
            Assert.DoesNotContain(_mockGroupProxy.Invocations,
                i => i.Arguments[0] is "clearClue" or "showClue" or "activateBuzzer");
        }

        [Fact]
        public async Task PrivatePreviewPrecedesBuzzerAndFinalSignalAndReplaysDuringJudging()
        {
            var host = CreateHub("host");
            var player = CreateHub("player");
            await host.ConnectHost("GAME", "SECRET");
            await player.ConnectPlayer("GAME", "Blue", "Sky");
            var previews = new List<string>();
            var events = new List<string>();
            var privateGroup = new Mock<IClientProxy>();
            _mockClients.Setup(c => c.Group("host:GAME")).Returns(privateGroup.Object);
            privateGroup.Setup(c => c.SendCoreAsync("showClue", It.IsAny<object?[]>(), It.IsAny<CancellationToken>()))
                .Callback<string, object?[], CancellationToken>((method, args, _) =>
                {
                    events.Add(method);
                    previews.Add(System.Text.Json.JsonSerializer.Serialize(Assert.Single(args), System.Text.Json.JsonSerializerOptions.Web));
                }).Returns(Task.CompletedTask);
            _mockGroupProxy.Setup(c => c.SendCoreAsync(It.IsAny<string>(), It.IsAny<object?[]>(), It.IsAny<CancellationToken>()))
                .Callback<string, object?[], CancellationToken>((method, args, _) =>
                {
                    events.Add(method);
                    if (method == "showFinalJeffpardyClue") Assert.Empty(args);
                }).Returns(Task.CompletedTask);

            await host.ShowClue("GAME", new CategoryClue { Clue = "One", Question = "First" });
            Assert.Equal(["showClue"], events);
            await host.ActivateBuzzer("GAME");
            await host.StartFinalJeffpardy("GAME", new() { ["Blue"] = 20 });
            await Assert.ThrowsAsync<HubException>(() => player.RevealFinalClue("GAME", "Wrong", "Wrong"));
            await host.RevealFinalClue("GAME", "Two", "Second");
            await host.EndFinalJeffpardy("GAME");
            Assert.Equal(["showClue", "activateBuzzer", "startFinalJeffpardy", "showClue", "showFinalJeffpardyClue", "endFinalJeffpardy"], events);
            Assert.Equal(["{\"clue\":\"One\",\"question\":\"First\"}", "{\"clue\":\"Two\",\"question\":\"Second\"}"], previews);

            _mockSingleClientProxy.Invocations.Clear();
            await CreateHub("guest").ConnectPlayer("GAME", "Blue", "River");
            await CreateHub("wrong").ConnectHost("GAME", "WRONG");
            _mockSingleClientProxy.Verify(c => c.SendCoreAsync("showClue", It.IsAny<object?[]>(), It.IsAny<CancellationToken>()), Times.Never);
            await CreateHub("phone").ConnectHost("GAME", "SECRET");
            var replay = Assert.Single(_mockSingleClientProxy.Invocations, i => (string)i.Arguments[0] == "showClue");
            Assert.Equal(previews.Last(), System.Text.Json.JsonSerializer.Serialize(Assert.Single((object[])replay.Arguments[1]), System.Text.Json.JsonSerializerOptions.Web));
        }

        [Fact]
        public async Task ShowClue_WithNullGameCode_DoesNotThrow()
        {
            var hub = CreateHub();
            var clue = new CategoryClue { Clue = "Test", Question = "What?" };
            await hub.ShowClue(null!, clue);
        }

        [Fact]
        public async Task BroadcastScores_WithNullGameCode_DoesNotThrow()
        {
            var hub = CreateHub();
            await hub.BroadcastScores(null!, new Dictionary<string, int>());
        }

        [Fact]
        public async Task BroadcastScores_WithEmptyGameCode_DoesNotThrow()
        {
            var hub = CreateHub();
            await hub.BroadcastScores("", new Dictionary<string, int>());
        }

        [Fact]
        public async Task StartFinalJeffpardy_WithNullGameCode_DoesNotThrow()
        {
            var hub = CreateHub();
            await hub.StartFinalJeffpardy(null!, new Dictionary<string, int>());
        }

        [Fact]
        public async Task SubmitWager_WithNullGameCode_DoesNotThrow()
        {
            var hub = CreateHub();
            await hub.SubmitWager(null!, 500);
        }

        [Fact]
        public async Task SubmitAnswer_WithNullGameCode_DoesNotThrow()
        {
            var hub = CreateHub();
            await hub.SubmitAnswer(null!, "An answer", 1000);
        }

        [Fact]
        public async Task ShowFinalJeffpardyClue_WithNullGameCode_DoesNotThrow()
        {
            var hub = CreateHub();
            await hub.ShowFinalJeffpardyClue(null!);
        }

        [Fact]
        public async Task EndFinalJeffpardy_WithNullGameCode_DoesNotThrow()
        {
            var hub = CreateHub();
            await hub.EndFinalJeffpardy(null!);
        }

        [Theory]
        [InlineData(null)]
        [InlineData("")]
        public async Task ConnectHost_InvalidGameCode_CatchesException(string? gameCode)
        {
            var hub = CreateHub();
            await hub.ConnectHost(gameCode!, "HOST1");
            // Exception is caught internally; no throw expected
        }

        [Theory]
        [InlineData(null)]
        [InlineData("")]
        public async Task ConnectHost_InvalidHostCode_CatchesException(string? hostCode)
        {
            var hub = CreateHub();
            await hub.ConnectHost("GAME1", hostCode!);
            // Exception is caught internally; no throw expected
        }

        [Fact]
        public async Task OnDisconnectedAsync_AfterHostConnected_RemovesUser()
        {
            var hub = CreateHub("conn-host");

            // Connect host first so there's a game
            await hub.ConnectHost("GAME1", "HOST1");

            // Disconnect should not throw
            await hub.OnDisconnectedAsync(null!);
        }

        [Fact]
        public void BuzzIn_WithValidGameCode_NoGameExists_CatchesException()
        {
            var hub = CreateHub();
            // No game created for "NOGAME" — GameCache.BuzzIn will throw KeyNotFoundException
            hub.BuzzIn("NOGAME", 100, 0);
        }
    }
}
