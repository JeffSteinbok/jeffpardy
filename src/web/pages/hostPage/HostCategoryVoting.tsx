// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { UiDialog } from "../../components/UiDialog";
import { useEffect, useLayoutEffect, useState } from "react";
import { Button, DialogActions, DialogContent } from "@mui/material";
import type { ICategory, ICategoryMetadata } from "../../Types";
import { categoryVotingVersion, useCategoryPoll } from "../../components/categoryVoting/CategoryVoting";
import { BoardOption } from "../../components/categoryVoting/BoardOption";
import type { JeffpardyHostController } from "./JeffpardyHostController";
import type { IGameRound } from "./Types";

interface Props {
    controller: JeffpardyHostController;
    gameCode: string;
    round: IGameRound;
    onStartRound: () => void;
    setRoundBlocked: (blocked: boolean) => void;
    onWinners: (winners: ICategory[]) => void;
}

interface Confirmation {
    winners: ICategory[];
}

const categoryForPoll = ({ archiveId, airDate, title, comment, clues }: ICategory) => ({
    archiveId,
    airDate,
    title,
    comment,
    clues: clues.map(({ clue, question }) => ({ clue, question })),
});

export function HostCategoryVoting({ controller, gameCode, round, onStartRound, setRoundBlocked, onWinners }: Props) {
    const { hubConnection, categoryVotingRejoined } = controller.hostSignalRClient;
    const { poll, available, checked, seconds, refresh } = useCategoryPoll(
        hubConnection,
        gameCode,
        categoryVotingRejoined
    );
    const [draft, setDraft] = useState(false);
    const [candidates, setCandidates] = useState<ICategory[]>(round.categories.slice(0, 2));
    const [duration, setDuration] = useState("20");
    const [reuse, setReuse] = useState(false);
    const [search, setSearch] = useState("");
    const [results, setResults] = useState<ICategoryMetadata[]>([]);
    const [tieChoices, setTieChoices] = useState<string[]>([]);
    const [appliedPollId, setAppliedPollId] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    const [finishedOpening, setFinishedOpening] = useState(false);
    const [canceled, setCanceled] = useState(false);
    useEffect(() => {
        if (!controller.roomAuthorized || !checked || finishedOpening) return;
        if (poll || !available || round.categories.length !== 6) {
            setFinishedOpening(true);
            return;
        }
        // A reconnect, repeated notification or remount must never start another ballot.
        controller.superVoteAttempt ??= (async () => {
            await hubConnection.invoke("BeginFirstIntermission", gameCode, categoryVotingVersion);
            await hubConnection.invoke("OpenRoundPoll", gameCode, categoryVotingVersion, {
                prepared: round.categories.map(categoryForPoll),
                from: controller.airDates.from || undefined,
                to: controller.airDates.to || undefined,
                allowPreviouslyPlayed: controller.allowPreviouslyPlayed,
                finalArchiveId: controller.gameData.finalJeffpardyCategory?.archiveId,
            });
        })();
        let active = true;
        const reconcile = async () => {
            if (active) await refresh();
            if (active) setFinishedOpening(true);
        };
        void controller.superVoteAttempt.then(reconcile, (reason) => {
            const detail = reason instanceof Error ? reason.message.split("HubException: ")[1] : "";
            if (active && detail) setError(detail);
            return reconcile();
        });
        return () => {
            active = false;
        };
    }, [controller, gameCode, hubConnection, round, checked, available, poll, refresh, finishedOpening]);

    const opening = controller.roomAuthorized && !finishedOpening && !poll;
    const retained = round.categories.slice(2);
    const drafting = draft && !poll;
    const blocked = opening || drafting || busy || Boolean(poll && poll.id !== appliedPollId);
    useLayoutEffect(() => {
        setRoundBlocked(blocked);
        return () => setRoundBlocked(false);
    }, [blocked, setRoundBlocked]);

    function invoke<T>(method: string, ...args: unknown[]) {
        return hubConnection.invoke<T>(method, gameCode, categoryVotingVersion, ...args);
    }

    async function run(action: () => Promise<void>) {
        setBusy(true);
        setError("");
        try {
            await action();
        } catch (failure) {
            if (controller.roomAuthorized) await refresh();
            const message = failure instanceof Error ? failure.message : "";
            setError(message.split("HubException: ").at(-1) || "The request failed. Please try again.");
        } finally {
            setBusy(false);
        }
    }

    function addCandidate(category: ICategory) {
        if (
            !category?.title?.trim() ||
            category.clues?.length !== 5 ||
            category.clues.some((clue) => !clue?.clue?.trim() || !clue?.question?.trim())
        ) {
            throw new Error("A candidate needs a title and five complete clues.");
        }
        if (
            [...candidates, ...retained].some(
                (entry) =>
                    (category.archiveId && entry.archiveId === category.archiveId) ||
                    entry.title.toLowerCase() === category.title.toLowerCase()
            )
        )
            throw new Error("That category is already on the shortlist or next board.");
        if (candidates.length === 8) throw new Error("The shortlist already has eight categories.");
        setCandidates((existing) => [...existing, category]);
    }

    async function openPoll() {
        const payload = {
            roundId: round.id,
            durationSeconds: Number(duration),
            allowHistoryReuse: reuse,
            candidates: candidates.map(categoryForPoll),
            retainedCategories: retained.map(categoryForPoll),
        };
        if (new TextEncoder().encode(JSON.stringify(payload)).length > 31_000) {
            throw new Error("The shortlist is too large to send. Remove a candidate with long clues.");
        }
        await invoke("OpenCategoryPoll", payload);
        setTieChoices([]);
        await refresh();
        setDraft(false);
    }

    async function confirm(winnerIds: string[]) {
        const result = await invoke<Confirmation>("ConfirmCategoryPoll", poll.id, winnerIds);
        onWinners(result.winners);
        setAppliedPollId(poll.id);
        await refresh();
    }

    const ranked = poll?.counts
        ? poll.options
              .map((option, index) => ({ ...option, votes: poll.counts[index] }))
              .sort((a, b) => b.votes - a.votes)
        : [];
    const cutoff = ranked[poll?.winnerSlots - 1]?.votes;
    const required = ranked.filter((option) => option.votes > cutoff).map((option) => option.id);
    const tied = ranked.filter((option) => option.votes === cutoff);
    const remainingSlots = (poll?.winnerSlots ?? 0) - required.length;
    const choices = tied.length === remainingSlots ? tied.map((option) => option.id) : tieChoices;
    const ready = poll?.status === "confirmed" && appliedPollId === poll.id;

    if (controller.roomAuthorized) {
        const needsChoice = poll?.status === "closed" && tied.length > 1;
        const noVotes = needsChoice && ranked.every((option) => option.votes === 0);
        const winnerId =
            poll?.status === "confirmed" ? poll.winnerIds[0] : tied.find((option) => option.id === choices[0])?.id;
        const showBoth = poll?.status === "open" || needsChoice;
        return (
            <div className="hostCategoryPoll superVote" onKeyDown={(event) => event.stopPropagation()}>
                {opening && <p role="status">Preparing the board vote…</p>}
                {!opening && !poll && (
                    <>
                        <p role="status">
                            {canceled ? "Vote canceled." : "Board voting is unavailable."} The prepared Super board is
                            ready.
                        </p>
                        <button disabled={blocked} onClick={onStartRound}>
                            Start
                        </button>
                    </>
                )}
                {poll && (
                    <div className="roundVote">
                        <h2 className="jeffpardy-label">
                            {noVotes
                                ? "No votes received"
                                : needsChoice
                                ? "Tie"
                                : showBoth
                                ? "Choose a Super Jeffpardy board"
                                : "Winning board"}
                        </h2>
                        {poll.status === "open" && (
                            <p>{seconds ? `Choose one full board on your phone · ${seconds}s` : "Checking results…"}</p>
                        )}
                        {needsChoice && (
                            <p id="boardChoiceHint" role="status">
                                {winnerId
                                    ? "Confirm your choice to continue."
                                    : noVotes
                                    ? "Choose a board to continue."
                                    : "Choose a board to break the tie."}
                            </p>
                        )}
                        <div className="roundVoteBoards">
                            {poll.options.map((option, index) =>
                                showBoth || winnerId === option.id ? (
                                    <BoardOption key={option.id} index={index} titles={option.titles}>
                                        {needsChoice && (
                                            <input
                                                type="radio"
                                                name="superBoard"
                                                aria-describedby="boardChoiceHint"
                                                disabled={busy}
                                                checked={winnerId === option.id}
                                                onChange={() => setTieChoices([option.id])}
                                            />
                                        )}
                                    </BoardOption>
                                ) : null
                            )}
                        </div>
                        {poll.status === "closed" && (
                            <button
                                aria-describedby={needsChoice ? "boardChoiceHint" : undefined}
                                disabled={busy || !winnerId}
                                onClick={() => void run(() => confirm([winnerId]))}
                            >
                                {busy ? "Loading board…" : "Confirm board"}
                            </button>
                        )}
                        {poll.status === "confirmed" ? (
                            ready ? (
                                <button disabled={busy} onClick={onStartRound}>
                                    Start round
                                </button>
                            ) : (
                                <button disabled={busy} onClick={() => void run(() => confirm(poll.winnerIds))}>
                                    {busy ? "Loading board…" : "Load winning board"}
                                </button>
                            )
                        ) : (
                            (poll.status === "open" || error) && (
                                <button
                                    disabled={busy}
                                    onClick={() =>
                                        void run(async () => {
                                            await invoke("CancelCategoryPoll", poll.id);
                                            setCanceled(true);
                                            await refresh();
                                        })
                                    }
                                >
                                    Cancel vote
                                </button>
                            )
                        )}
                    </div>
                )}
                {error && <p role="alert">{error}</p>}
            </div>
        );
    }

    return (
        <div className="hostCategoryPoll">
            {!poll && (
                <>
                    <button onClick={onStartRound} disabled={blocked}>
                        Start
                    </button>
                    {available && (
                        <button
                            onClick={() => {
                                setError("");
                                setReuse(false);
                                setDraft(true);
                            }}
                        >
                            Set up category vote
                        </button>
                    )}
                </>
            )}
            {poll?.status === "open" && (
                <>
                    <h2>Vote for the next round</h2>
                    <p>
                        {seconds
                            ? `Choose one full board on your phone · ${seconds}s`
                            : "Voting has closed. Checking results…"}
                    </p>
                    <ul>
                        {poll.options.map((option) => (
                            <li key={option.id}>{option.title}</li>
                        ))}
                    </ul>
                </>
            )}
            {poll?.status === "closed" && (
                <>
                    <h2>Confirm the winning categories</h2>
                    {ranked.every((option) => option.votes === 0) && <p>No votes were cast. Choose two categories.</p>}
                    {ranked.some((option) => option.votes > 0) && tied.length > remainingSlots && (
                        <p>
                            Choose {remainingSlots} from the categories tied for the remaining{" "}
                            {remainingSlots === 1 ? "slot" : "slots"}.
                        </p>
                    )}
                    <ul>
                        {ranked.map((option) => (
                            <li key={option.id}>
                                <label>
                                    <input
                                        type="checkbox"
                                        checked={required.includes(option.id) || choices.includes(option.id)}
                                        disabled={
                                            busy ||
                                            !tied.includes(option) ||
                                            tied.length === remainingSlots ||
                                            (!choices.includes(option.id) && choices.length === remainingSlots)
                                        }
                                        onChange={(event) =>
                                            setTieChoices(
                                                event.target.checked
                                                    ? [...tieChoices, option.id]
                                                    : tieChoices.filter((id) => id !== option.id)
                                            )
                                        }
                                    />
                                    {option.title} · {option.votes}
                                </label>
                            </li>
                        ))}
                    </ul>
                    <button
                        disabled={busy || choices.length !== remainingSlots}
                        onClick={() => void run(() => confirm([...required, ...choices]))}
                    >
                        Confirm winners
                    </button>
                </>
            )}
            {poll?.status === "confirmed" && (
                <>
                    <h2>Winning categories</h2>
                    <ul>
                        {poll.winnerIds.map((id) => (
                            <li key={id}>{poll.options.find((option) => option.id === id)?.title}</li>
                        ))}
                    </ul>
                    {ready ? (
                        <button onClick={onStartRound} disabled={busy}>
                            Start round
                        </button>
                    ) : (
                        <button disabled={busy} onClick={() => void run(() => confirm(poll.winnerIds))}>
                            Load winning categories
                        </button>
                    )}
                </>
            )}
            {poll && poll.status !== "confirmed" && (
                <button
                    disabled={busy}
                    onClick={() =>
                        void run(async () => {
                            await invoke("CancelCategoryPoll", poll.id);
                            setDraft(false);
                            await refresh();
                        })
                    }
                >
                    Cancel vote
                </button>
            )}
            {!drafting && error && <p role="alert">{error}</p>}
            {drafting && (
                <UiDialog
                    title="Set up category vote"
                    closeDisabled={busy}
                    open
                    onClose={() => !busy && setDraft(false)}
                    fullWidth
                    maxWidth="sm"
                    PaperProps={{ className: "gameDialog" }}
                >
                    <DialogContent className="categoryPollSetup">
                        <p>Players pick one category. The two winners fill the first two columns of the next board.</p>
                        <label>
                            Voting time in seconds{" "}
                            <input
                                type="number"
                                min="5"
                                max="120"
                                value={duration}
                                onChange={(event) => setDuration(event.target.value)}
                                disabled={busy}
                            />
                        </label>
                        {controller.historyId && (
                            <label>
                                <input
                                    type="checkbox"
                                    checked={reuse}
                                    disabled={busy}
                                    onChange={(event) => setReuse(event.target.checked)}
                                />{" "}
                                Allow categories already in room history
                            </label>
                        )}
                        <h3>Shortlist</h3>
                        <ul>
                            {candidates.map((category, index) => (
                                <li key={index}>
                                    {category.title}{" "}
                                    <button
                                        disabled={busy}
                                        aria-label={`Remove ${category.title}`}
                                        onClick={() => setCandidates(candidates.filter((_, i) => i !== index))}
                                    >
                                        Remove
                                    </button>
                                </li>
                            ))}
                        </ul>
                        <label>
                            Upload a category JSON file{" "}
                            <input
                                type="file"
                                accept=".json,application/json"
                                disabled={busy}
                                onChange={(event) => {
                                    const file = event.target.files[0];
                                    event.target.value = "";
                                    if (file) void run(async () => addCandidate(JSON.parse(await file.text())));
                                }}
                            />
                        </label>
                        {controller.hasStoredAccessCode() && (
                            <form
                                onSubmit={(event) => {
                                    event.preventDefault();
                                    void run(async () => {
                                        const response = await fetch(
                                            `/api/CategoryMetadata/Search/SuperJeffpardy/${encodeURIComponent(
                                                search.trim()
                                            )}`,
                                            { headers: controller.getAccessCodeHeaders() }
                                        );
                                        if (!response.ok) throw new Error("Could not search the archive.");
                                        setResults(await response.json());
                                    });
                                }}
                            >
                                <label>
                                    Search the archive{" "}
                                    <input
                                        value={search}
                                        disabled={busy}
                                        onChange={(event) => setSearch(event.target.value)}
                                    />
                                </label>{" "}
                                <button type="submit" disabled={busy || !search.trim()}>
                                    Search
                                </button>
                                <ul>
                                    {results
                                        .filter((entry) => reuse || !entry.lastPlayed)
                                        .map((entry) => (
                                            <li key={`${entry.season}/${entry.fileName}/${entry.index}`}>
                                                <button
                                                    type="button"
                                                    disabled={busy}
                                                    onClick={() =>
                                                        void run(async () => {
                                                            const response = await fetch(
                                                                `/api/Categories/${entry.season}/${encodeURIComponent(
                                                                    entry.fileName
                                                                )}?index=${entry.index}`,
                                                                { headers: controller.getAccessCodeHeaders() }
                                                            );
                                                            if (!response.ok)
                                                                throw new Error("Could not load the category.");
                                                            addCandidate(await response.json());
                                                        })
                                                    }
                                                >
                                                    {entry.title}
                                                </button>
                                                {entry.lastPlayedDate && (
                                                    <span> Last played {entry.lastPlayedDate}</span>
                                                )}
                                            </li>
                                        ))}
                                </ul>
                            </form>
                        )}
                        {error && <p role="alert">{error}</p>}
                    </DialogContent>
                    <DialogActions>
                        <Button disabled={busy} onClick={() => setDraft(false)}>
                            Back
                        </Button>
                        <Button
                            disabled={
                                busy ||
                                candidates.length < 2 ||
                                !Number.isInteger(Number(duration)) ||
                                Number(duration) < 5 ||
                                Number(duration) > 120
                            }
                            onClick={() => void run(openPoll)}
                        >
                            Open vote
                        </Button>
                    </DialogActions>
                </UiDialog>
            )}
        </div>
    );
}
