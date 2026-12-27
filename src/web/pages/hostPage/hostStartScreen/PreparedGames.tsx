// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { useEffect, useRef, useState } from "react";
import { Alert, Button, DialogActions, DialogContent, TextField } from "@mui/material";
import { UiDialog } from "../../../components/UiDialog";
import type { IGameData } from "../Types";

interface Summary {
    id: string;
    title: string;
    savedAt: string;
}

interface Props {
    mode: "save" | "load";
    board: IGameData;
    accessCode: string;
    hostCode: string;
    gameCode: string;
    onLoad: (board: IGameData) => void;
    onClose: (message?: string) => void;
}

const endpoint = "/api/PreparedGames";
const savedDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "medium" });

// Custom JSON can include arbitrary extra keys. Send only prepared content.
const fields = [
    "title",
    "board",
    "rounds",
    "id",
    "name",
    "categories",
    "finalJeffpardyCategory",
    "archiveId",
    "airDate",
    "comment",
    "clues",
    "clue",
    "question",
    "value",
    "isDailyDouble",
    "hasDailyDouble",
];

export function PreparedGames({ mode, board, accessCode, hostCode, gameCode, onLoad, onClose }: Props) {
    const [title, setTitle] = useState("");
    const [items, setItems] = useState<Summary[]>(null);
    const [remove, setRemove] = useState<Summary>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [retry, setRetry] = useState(0);
    const active = useRef<AbortController>(null);
    const pickerClose = useRef<HTMLButtonElement>(null);
    const removeButtons = useRef(new Map<string, HTMLButtonElement>());
    const restoreRow = useRef<string>(null);
    useEffect(() => {
        if (remove || !restoreRow.current) return;
        const target = removeButtons.current.get(restoreRow.current) ?? pickerClose.current;
        target?.focus({ preventScroll: true });
        target?.scrollIntoView?.({ block: "nearest" });
        restoreRow.current = null;
    }, [remove]);

    function dismissRemoval() {
        setError("");
        setRemove(null);
    }

    const saving = mode === "save";
    const invalid = !title.trim() || title.trim().length > 100 || /[\p{Cc}]/u.test(title.trim());
    const headers = { "X-Access-Code": accessCode, "X-Game-Code": gameCode, "X-Host-Code": hostCode };

    useEffect(() => {
        const session = new AbortController();
        active.current = session;
        if (!saving) {
            setError("");
            void fetch(endpoint, {
                headers: { "X-Access-Code": accessCode, "X-Game-Code": gameCode, "X-Host-Code": hostCode },
                signal: session.signal,
                cache: "no-store",
            })
                .then(async (response) => {
                    if (!response.ok) throw new Error();
                    const list: Summary[] = await response.json();
                    if (!session.signal.aborted) setItems(list);
                })
                .catch(() => {
                    if (!session.signal.aborted)
                        setError("Could not list saved games. Check room access and storage, then try again.");
                });
        }
        return () => session.abort();
    }, [accessCode, gameCode, hostCode, saving, retry]);

    async function submit(item?: Summary) {
        if (busy || (saving && invalid)) return;
        setBusy(true);
        setError("");
        setNotice("");
        const signal = active.current.signal;
        try {
            const response = await fetch(item ? endpoint + "/" + item.id : endpoint, {
                headers: { ...headers, "Content-Type": "application/json" },
                method: saving ? "POST" : remove ? "DELETE" : "GET",
                cache: "no-store",
                signal,
                body: saving ? JSON.stringify({ title: title.trim(), board }, fields) : undefined,
            });
            if (signal.aborted) return;
            if (!response.ok) {
                if (response.status === 404 && !saving) {
                    setRemove(null);
                    setItems(null);
                    setRetry((i) => i + 1);
                    setNotice("That saved game is no longer available.");
                    return;
                }
                throw new Error();
            }
            if (saving) onClose("Saved “" + title.trim() + "” in this room.");
            else if (remove) {
                const index = items.indexOf(item);
                restoreRow.current = (items[index + 1] ?? items[index - 1] ?? item).id;
                setItems((current) => current.filter((row) => row.id !== item.id));
                setNotice("Removed “" + item.title + "”.");
                setRemove(null);
            } else {
                const data: IGameData = await response.json();
                if (signal.aborted) return;
                onLoad(data);
                onClose("Loaded “" + item.title + "”.");
            }
        } catch {
            if (!signal.aborted)
                setError(
                    "Could not " +
                        (saving ? "save" : remove ? "remove" : "load") +
                        " this game. Your board is unchanged. Please try again."
                );
        } finally {
            if (!signal.aborted) setBusy(false);
        }
    }

    const picker = (
        <UiDialog
            open
            title={saving ? "Save Game" : "Load saved game"}
            maxWidth={saving ? "xs" : "md"}
            fullWidth
            focusClose={!saving}
            closeRef={pickerClose}
            closeDisabled={busy || !!remove}
            onClose={() => onClose()}
            PaperProps={{ className: "preparedGames", inert: !!remove }}
        >
            <DialogContent aria-busy={busy || (!saving && !items && !error)}>
                {error && !remove && <Alert severity="error">{error}</Alert>}
                {notice && <p role="status">{notice}</p>}
                {saving ? (
                    <form
                        id="saveBoard"
                        onSubmit={(e) => {
                            e.preventDefault();
                            void submit();
                        }}
                    >
                        <TextField
                            label="Game name"
                            autoFocus
                            fullWidth
                            margin="normal"
                            required
                            disabled={busy}
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            error={!!title && invalid}
                            helperText={
                                title && invalid
                                    ? "Enter a name with 1–100 visible characters."
                                    : "Saves a new copy in this room, even if the name already exists."
                            }
                        />
                    </form>
                ) : !items ? (
                    error ? (
                        <Button onClick={() => setRetry((i) => i + 1)}>Retry</Button>
                    ) : (
                        <p role="status">Loading saved games…</p>
                    )
                ) : !items.length ? (
                    <p role="status">No games saved in this room yet.</p>
                ) : (
                    <table aria-label="Saved games">
                        <thead>
                            <tr>
                                <th>Title</th>
                                <th>Date/time saved</th>
                                <th aria-label="Actions" />
                            </tr>
                        </thead>
                        <tbody>
                            {items.map((item) => (
                                <tr key={item.id}>
                                    <th scope="row">{item.title}</th>
                                    <td>
                                        <time dateTime={item.savedAt}>{savedDate.format(new Date(item.savedAt))}</time>
                                    </td>
                                    <td>
                                        <div className="savedGameActions">
                                            <Button
                                                disabled={busy}
                                                aria-label={"Load " + item.title}
                                                onClick={() => void submit(item)}
                                            >
                                                Load
                                            </Button>
                                            <Button
                                                disabled={busy}
                                                aria-label={"Remove " + item.title}
                                                ref={(button) => {
                                                    if (button) removeButtons.current.set(item.id, button);
                                                    else removeButtons.current.delete(item.id);
                                                }}
                                                onClick={() => {
                                                    restoreRow.current = item.id;
                                                    setRemove(item);
                                                    setNotice("");
                                                    setError("");
                                                }}
                                            >
                                                Remove
                                            </Button>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
                {busy && !remove && <p role="status">{saving ? "Saving…" : "Loading game…"}</p>}
            </DialogContent>
            {saving && (
                <DialogActions>
                    <Button disabled={busy} onClick={() => onClose()}>
                        Cancel
                    </Button>
                    <Button type="submit" form="saveBoard" disabled={invalid || busy}>
                        Save
                    </Button>
                </DialogActions>
            )}
        </UiDialog>
    );

    return (
        <>
            {picker}
            {remove && (
                <UiDialog
                    open
                    title="Remove saved game?"
                    maxWidth="xs"
                    fullWidth
                    disableRestoreFocus
                    focusClose={false}
                    closeDisabled={busy}
                    onClose={dismissRemoval}
                    PaperProps={{ className: "removeSavedGame" }}
                >
                    <DialogContent aria-busy={busy}>
                        Remove “{remove.title}” from this room? Your current board and played games will stay unchanged.
                        {error && <Alert severity="error">{error}</Alert>}
                        {busy && <p role="status">Removing…</p>}
                    </DialogContent>
                    <DialogActions>
                        <Button autoFocus disabled={busy} onClick={dismissRemoval}>
                            Cancel
                        </Button>
                        <Button disabled={busy} onClick={() => void submit(remove)}>
                            Remove
                        </Button>
                    </DialogActions>
                </UiDialog>
            )}
        </>
    );
}
