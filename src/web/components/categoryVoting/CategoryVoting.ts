// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { useCallback, useEffect, useRef, useState } from "react";
import type { HubConnection } from "@microsoft/signalr";

export const categoryVotingVersion = 1;
export const categoryPollChanged = "categoryPollChanged";

export interface CategoryPoll {
    id: string;
    roundId: number;
    status: "open" | "closed" | "confirmed";
    closesAt: string;
    remainingMilliseconds: number;
    winnerSlots: number;
    options: { id: string; title: string; titles?: string[] }[];
    canVote: boolean;
    acceptedOptionId: string | null;
    winnerIds: string[] | null;
    counts: number[] | null;
    allowHistoryReuse: boolean;
}

export interface CategoryPollState {
    version: number;
    poll: CategoryPoll | null;
}

export function useCategoryPoll(connection: HubConnection | null, gameCode: string, rejoined?: EventTarget) {
    const [state, setState] = useState<CategoryPollState | null>(null);
    const [checked, setChecked] = useState(false);
    const [deadline, setDeadline] = useState(0);
    const [seconds, setSeconds] = useState(0);
    const request = useRef(0);

    const refresh = useCallback(async () => {
        if (!connection) return;
        const current = ++request.current;
        try {
            const result = await connection.invoke<CategoryPollState>(
                "GetCategoryPoll",
                gameCode,
                categoryVotingVersion
            );
            if (current !== request.current || result?.version !== categoryVotingVersion) return;
            setState(result);
            const remaining = result.poll?.status === "open" ? result.poll.remainingMilliseconds : 0;
            setDeadline(Date.now() + remaining);
            setSeconds(Math.ceil(remaining / 1000));
        } catch {
            // Older servers do not expose category voting. A reconnect or change notification retries the read.
        } finally {
            if (current === request.current) setChecked(true);
        }
    }, [connection, gameCode]);

    useEffect(() => {
        if (!connection) return;
        connection.on(categoryPollChanged, refresh);
        rejoined?.addEventListener("rejoined", refresh);
        void refresh();
        return () => {
            request.current++;
            connection.off(categoryPollChanged, refresh);
            rejoined?.removeEventListener("rejoined", refresh);
        };
    }, [connection, refresh, rejoined]);

    useEffect(() => {
        if (state?.poll?.status !== "open") return;
        const ticks = setInterval(() => setSeconds(Math.max(0, Math.ceil((deadline - Date.now()) / 1000))), 250);
        const close = setTimeout(() => void refresh(), Math.max(50, deadline - Date.now() + 50));
        return () => {
            clearInterval(ticks);
            clearTimeout(close);
        };
    }, [state, deadline, refresh]);

    return { checked: checked || !connection, available: state != null, poll: state?.poll, seconds, refresh };
}
