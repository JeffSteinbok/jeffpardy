import * as React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PreparedGames } from "./PreparedGames";

afterEach(() => vi.unstubAllGlobals());

async function picker() {
    const rows = ["Friday", "Sunday"].map((title, id) => ({ title, id: String(id), savedAt: "2026-01-01" }));
    const request = vi.fn().mockResolvedValueOnce(Response.json(rows));
    vi.stubGlobal("fetch", request);
    const onLoad = vi.fn();
    const onClose = vi.fn();
    render(
        <PreparedGames
            mode="load"
            board={null}
            accessCode="demo"
            hostCode="fake"
            gameCode="test"
            onLoad={onLoad}
            onClose={onClose}
        />
    );
    const trigger = await screen.findByRole("button", { name: "Remove Friday" });
    const list = screen.getByRole("dialog");
    act(() => trigger.focus());
    fireEvent.click(trigger);
    return {
        request,
        onClose,
        onLoad,
        trigger,
        list,
        confirm: screen.getByRole("dialog", { name: /Remove saved game/ }),
    };
}

it.each(["Close", "Cancel", "Escape"])("dismisses only the confirmation with %s", async (key) => {
    const { list, trigger, confirm, request, onClose } = await picker();
    expect(list).toHaveAttribute("inert");
    expect(within(confirm).getByText("Cancel")).toHaveFocus();
    if (key === "Escape") fireEvent.keyDown(confirm, { key });
    else fireEvent.click(within(confirm).getByText(key));
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(screen.getByRole("dialog")).toBe(list);
    expect(list).not.toHaveAttribute("inert");
    expect(request).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
});

it("blocks duplicate removals, allows retry and focuses the next row or Close", async () => {
    const { list, confirm, request, onLoad, onClose } = await picker();
    let finish: (response: Response) => void;
    request
        .mockReturnValueOnce(
            new Promise<Response>((resolve) => {
                finish = resolve;
            })
        )
        .mockImplementation(async () => new Response(null, { status: 204 }));
    const remove = within(confirm).getByText("Remove");
    fireEvent.click(remove);
    expect(remove).toBeDisabled();
    fireEvent.click(remove);
    expect(request).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenLastCalledWith("/api/PreparedGames/0", expect.objectContaining({ method: "DELETE" }));
    await act(async () => finish(new Response(null, { status: 500 })));
    expect(within(confirm).getByRole("alert")).toHaveTextContent("Could not remove");
    await act(async () => fireEvent.click(remove));
    expect(screen.queryByText("Friday")).toBeNull();
    const last = screen.getByRole("button", { name: "Remove Sunday" });
    expect(last).toHaveFocus();
    fireEvent.click(last);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Remove" })));
    expect(screen.getByText(/No games saved/)).toBeVisible();
    expect(within(list).getByText("Close")).toHaveFocus();
    expect(onLoad).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
});
