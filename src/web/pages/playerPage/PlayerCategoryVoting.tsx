// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { useState, type ReactNode } from "react";
import type { HubConnection } from "@microsoft/signalr";
import {
    categoryVotingVersion,
    useCategoryPoll,
    type CategoryPollState,
} from "../../components/categoryVoting/CategoryVoting";
import { BoardOption } from "../../components/categoryVoting/BoardOption";

interface Props {
    connection: HubConnection | null;
    gameCode: string;
    children: ReactNode;
}

export function PlayerCategoryVoting({ connection, gameCode, children }: Props) {
    const { poll, seconds, refresh } = useCategoryPoll(connection, gameCode);

    if (!poll) return children;
    return (
        <PlayerBallot
            key={poll.id}
            poll={poll}
            seconds={seconds}
            connected={connection != null}
            submit={async (optionId) => {
                const result = await connection.invoke<{ status: string; state: CategoryPollState }>(
                    "CastCategoryBallot",
                    gameCode,
                    categoryVotingVersion,
                    poll.id,
                    optionId
                );
                await refresh();
                return result;
            }}
        />
    );
}

interface BallotProps {
    poll: NonNullable<ReturnType<typeof useCategoryPoll>["poll"]>;
    seconds: number;
    connected: boolean;
    submit: (optionId: string) => Promise<{ status: string; state: CategoryPollState }>;
}

function PlayerBallot({ poll, seconds, connected, submit }: BallotProps) {
    const [selection, setSelection] = useState<string | null>(null);
    const [pending, setPending] = useState(false);
    const [receipt, setReceipt] = useState<string | null>(null);
    const accepted = poll.acceptedOptionId ?? receipt;
    const [error, setError] = useState("");
    const open = poll.status === "open" && seconds > 0;

    async function vote() {
        setPending(true);
        setError("");
        try {
            const { status, state } = await submit(selection);
            if (status === "accepted" || status === "alreadyVoted") setReceipt(state.poll?.acceptedOptionId ?? null);
            else if (status === "closed" || status === "stalePoll") setError("Voting has closed.");
            else setError("Could not accept your vote.");
        } catch {
            setError("Could not verify your vote. Try again when connected.");
        } finally {
            setPending(false);
        }
    }

    const boards = Boolean(poll.options[0]?.titles);
    const title = (id: string) =>
        boards
            ? `Board ${poll.options.findIndex((option) => option.id === id) + 1}`
            : poll.options.find((option) => option.id === id)?.title;
    return (
        <section
            className={boards ? "playerCategoryPoll superVote" : "playerCategoryPoll"}
            aria-label={boards ? "Board vote" : "Category vote"}
            onKeyDown={(event) => event.stopPropagation()}
        >
            <h1 className={boards ? "jeffpardy-label" : undefined}>
                {boards ? "Choose a Super Jeffpardy board" : "Choose a category"}
            </h1>
            {open && <p>Voting closes in {seconds}s</p>}
            {!open && <p>Voting has closed.</p>}
            {accepted && <p role="status">Vote accepted for {title(accepted)}.</p>}
            {!accepted && open && !poll.canVote && <p>Join with a player identity to vote.</p>}
            {!accepted && open && poll.canVote && (
                <form
                    onSubmit={(event) => {
                        event.preventDefault();
                        void vote();
                    }}
                >
                    <fieldset disabled={pending || !connected} aria-label={boards ? "Boards" : "Categories"}>
                        {poll.options.map((option, index) => {
                            const radio = (
                                <input
                                    type="radio"
                                    name="categoryVote"
                                    checked={selection === option.id}
                                    onChange={() => setSelection(option.id)}
                                />
                            );
                            return option.titles ? (
                                <BoardOption key={option.id} index={index} titles={option.titles}>
                                    {radio}
                                </BoardOption>
                            ) : (
                                <label key={option.id}>
                                    {radio}
                                    {option.title}
                                </label>
                            );
                        })}
                    </fieldset>
                    <p aria-live="polite">
                        {!connected
                            ? "Reconnect to vote."
                            : !selection
                            ? boards
                                ? "Choose one full board to enable Vote."
                                : "Choose one category to enable Vote."
                            : ""}
                    </p>
                    <button type="submit" disabled={selection == null || pending || !connected}>
                        {pending ? "Sending…" : "Vote"}
                    </button>
                </form>
            )}
            {poll.winnerIds && (
                <p>
                    {boards ? "Winning board" : "Winners"} · {poll.winnerIds.map(title).join(" and ")}
                </p>
            )}
            {error && open && <p role="alert">{error}</p>}
        </section>
    );
}
