// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import * as React from "react";
import { RoomHistory } from "../RoomHistory";
import { JeffpardyHostController } from "../JeffpardyHostController";

/** End-of-game screen showing the winner and final scores. */
export function EndGame({ controller }: { controller: JeffpardyHostController }) {
    const showHistory = controller.historyId && controller.saveStats !== false;
    const [status, setStatus] = React.useState<"saving" | "saved" | "failed">("saving");
    const save = React.useCallback(() => {
        setStatus("saving");
        void controller.endGame().then(
            () => setStatus("saved"),
            () => setStatus("failed")
        );
    }, [controller]);

    React.useEffect(save, [save]);

    return (
        <div className={showHistory ? "jeffpardyEndGame endGameWithHistory" : "jeffpardyEndGame"}>
            {showHistory && <img src="/images/EndGame.png" className="endGameBackdrop" alt="" />}
            <img src="/images/EndGame.png" className="endGameImage" alt="Thank you for playing Jeffpardy!" />
            <div className="endGameActions">
                {showHistory && (
                    <>
                        {status === "saving" && <p role="status">Saving game history…</p>}
                        {status === "saved" && (
                            <RoomHistory
                                key={controller.historyId}
                                controller={controller}
                                gameId={controller.historyId}
                            />
                        )}
                        {status === "failed" && <button onClick={save}>Retry saving game history</button>}
                    </>
                )}
                <div className="endGameHint">Reload to start a new game</div>
            </div>
        </div>
    );
}
