import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { PlayerBoard, type PlayerView } from "./PlayerBoard";

const board: PlayerView = {
    revision: 1,
    round: 0,
    phase: "Board",
    remainingMs: 0,
    dailyDouble: false,
    board: [{ title: "SPACE", values: [100, null, 300] }],
};

it("shows available values, a sanitized active clue and only the public reveal", () => {
    const { container, rerender } = render(<PlayerBoard view={board} />);
    expect(screen.getByText("100")).toBeVisible();
    expect(screen.queryByText("200")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    const clue = {
        ...board,
        board: null,
        phase: "Clue",
        category: "SPACE",
        value: 100,
        clue: "<i>Red</i> planet<img src=x onerror=alert(1)>",
        remainingMs: 4300,
    };
    rerender(<PlayerBoard view={clue} />);
    expect(screen.getByText("Red").tagName).toBe("I");
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByLabelText("Time remaining")).toHaveStyle({ animationDuration: "4300ms" });
    expect(screen.queryByText("Mars")).toBeNull();
    rerender(<PlayerBoard view={clue} stopped />);
    expect(screen.queryByLabelText("Time remaining")).toBeNull();
    rerender(<PlayerBoard view={{ ...clue, phase: "Question", answer: "Mars", remainingMs: 0 }} />);
    expect(screen.getByText("Mars")).toBeVisible();
    rerender(<PlayerBoard view={board} />);
    expect(screen.queryByText("Mars")).toBeNull();
});

it("keeps the host's six columns and blank spent tiles without host links", () => {
    const { container } = render(
        <PlayerBoard
            view={{
                ...board,
                board: Array.from({ length: 6 }, (_, index) => ({
                    title: "Category " + index,
                    values: [100, null, 300, 400, 500],
                })),
            }}
        />
    );
    expect(container.querySelectorAll(".jeffpardyCategory")).toHaveLength(6);
    expect(container.querySelectorAll(".jeffpardyClue")).toHaveLength(30);
    expect(container.querySelectorAll(".jeffpardyClue")[1]).toHaveTextContent("");
    expect(container.querySelectorAll(".jeffpardyClue")[29]).toHaveStyle({ gridColumn: "6", gridRow: "6" });
    expect(screen.queryByRole("link")).toBeNull();
});

it("requests landscape only on the explicit gesture and leaves play available after rejection", async () => {
    const lock = vi.fn().mockRejectedValue(new Error("unavailable"));
    vi.stubGlobal("screen", { orientation: { lock } });
    try {
        const { rerender } = render(<PlayerBoard view={board} />);
        expect(lock).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: /Use landscape/ }));
        expect(lock).toHaveBeenCalledWith("landscape");
        expect(await screen.findByRole("status")).toHaveTextContent("rotation");
        for (const phase of ["Clue", "FinalCategory", "FinalClue", "Intermission"]) {
            rerender(<PlayerBoard view={{ ...board, phase, board: null }} />);
            expect(screen.queryByText("Rotate to landscape")).toBeNull();
        }
    } finally {
        vi.unstubAllGlobals();
    }
});
