# Gameplay browser checks

These captures use isolated synthetic games with local SignalR and separate Chromium contexts. The gameplay branch is based on main. Host setup and the broader dialog theme live in separate changes.

| Before at split width | After at split width |
| --- | --- |
| ![Board clipped](base-board.jpg) | ![Six visible columns](clean-board720.jpg) |

[Desktop board](clean-board1280.jpg) · [Reveal progress and skip](clean-progress.jpg) · [Private QR warning](clean-warning.jpg) · [Super ballot](clean-vote.jpg)

| First press | Teammate | Other team |
| --- | --- | --- |
| ![Winning press](clean-winner.jpg) | ![Teammate lockout](clean-teammate.jpg) | ![Other team lockout](clean-rival.jpg) |

The real three-player run awarded 100 points once. The host could skip reveals. At 640, 720, 960, 1280 and 1600 pixels wide the sixth column stayed inside the board. The private code did not mount before confirmation.

| Final category | Ruling |
| --- | --- |
| ![Category and date](resume-splash.jpg) | ![Incorrect and next action](resume-incorrect.jpg) |

[Waiting for the clue after reconnect](resume-wait.jpg) · [Final scores after reconnect](resume-end.jpg)

In Super, entering 1000 and cancelling or pressing Escape sent no score events. OK produced one update per client. A mobile visibility change forced a fresh socket after wager submission, after response submission and after the game. An incorrect response deducted the 600 wager once, leaving 400 on host and player. Space advanced to scores and no response form remained.
