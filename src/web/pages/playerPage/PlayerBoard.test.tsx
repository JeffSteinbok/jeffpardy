import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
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
