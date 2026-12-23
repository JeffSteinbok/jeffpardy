import * as React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { JeffpardyHostController } from "../JeffpardyHostController";
import { EndGame } from "./EndGame";

function host(historyId: string | null = "finished", endGame = vi.fn().mockResolvedValue(undefined)) {
    return {
        historyId,
        endGame,
        getAccessCodeHeaders: () => ({ "X-Host": "synthetic" }),
    } as unknown as JeffpardyHostController;
}

afterEach(() => vi.unstubAllGlobals());

it("keeps history private until View Stats and returns to Game Over after closing", async () => {
    const game = { id: "finished", completedAt: "2026-08-21", players: { a: { id: "1", name: "Avery" } }, clues: [] };
    const other = { ...game, id: "older", players: { b: { id: "2", name: "Blair" } } };
    const request = vi.fn(async (path: string) => Response.json(path.endsWith("Games") ? [other, game] : []));
    vi.stubGlobal("fetch", request);
    const controller = host();
    const { rerender } = render(<EndGame controller={controller} />);
    const button = () => screen.findByRole("button", { name: "View Stats" });
    await button();
    rerender(<EndGame controller={controller} />);
    expect(controller.endGame).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(request).not.toHaveBeenCalled();

    fireEvent.click(await button());
    expect(await screen.findByText("Avery")).toBeVisible();
    expect(screen.queryByText("Blair")).not.toBeInTheDocument();
    expect(request).toHaveBeenCalledWith(
        "/api/RoomHistory/Games",
        expect.objectContaining({ headers: expect.objectContaining({ "X-Host": "synthetic" }) })
    );
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText("Reload to start a new game")).toBeVisible();
    request.mockClear();
    // Simulate the same host reconnecting and the view mounting again.
    rerender(<EndGame controller={host()} />);
    await button();
    rerender(<EndGame key="reload" controller={host()} />);
    await button();
    expect(request).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(await button());
    expect(await screen.findByText("Avery")).toBeVisible();
});

it("waits for a successful save, including a retry, without opening stats", async () => {
    const request = vi.fn();
    vi.stubGlobal("fetch", request);
    let finish: () => void;
    const retry = new Promise<void>((resolve) => {
        finish = resolve;
    });
    const endGame = vi.fn().mockRejectedValueOnce(new Error("save failed")).mockReturnValueOnce(retry);
    render(<EndGame controller={host("finished", endGame)} />);
    fireEvent.click(await screen.findByText("Retry saving game history"));
    expect(screen.getByRole("status")).toHaveTextContent("Saving game history");
    expect(screen.queryByText("View Stats")).not.toBeInTheDocument();
    await act(async () => finish());
    expect(await screen.findByRole("button", { name: "View Stats" })).toBeVisible();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(request).not.toHaveBeenCalled();
});

it("still ends games with storage disabled and offers no stats or host data", async () => {
    const request = vi.fn();
    vi.stubGlobal("fetch", request);
    const controller = host(null);
    await act(async () => {
        render(<EndGame controller={controller} />);
    });
    expect(controller.endGame).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(request).not.toHaveBeenCalled();
});

it("stays closed when history finishes loading after Close", async () => {
    let finish: () => void;
    const loading = new Promise<void>((resolve) => {
        finish = resolve;
    });
    vi.stubGlobal("fetch", async () => {
        await loading;
        return Response.json([]);
    });
    render(<EndGame controller={host()} />);
    fireEvent.click(await screen.findByRole("button", { name: "View Stats" }));
    expect(screen.getByText("Loading room history…")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await act(async () => finish());
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "View Stats" })).toBeVisible();
});

it("ends a room game with recording off without claiming a save or offering retries", async () => {
    const controller = host("room", vi.fn().mockRejectedValue(new Error("offline")));
    controller.saveStats = false;
    await act(async () => {
        render(<EndGame controller={controller} />);
    });
    expect(controller.endGame).toHaveBeenCalledOnce();
    expect(screen.queryByText(/history|stats/i)).toBeNull();
});
