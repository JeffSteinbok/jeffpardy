// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { ICategory } from "../../../Types";
import { IGameData, IGameRound } from "../Types";
import { UiIcon } from "../../../components/UiIcon";
import { formatAirDate } from "./airDate";

export type RedrawTarget = "all" | IGameRound | ICategory | null;

interface CategoryGridProps {
    redrawing: RedrawTarget;
    gameData: IGameData | null;
    canReroll: boolean;
    onRerollRound: (round: IGameRound) => void;
    onReroll: (category: ICategory) => void;
    onDetails: (round: IGameRound | null, category: ICategory) => void;
}

export function CategoryGrid({
    gameData,
    redrawing,
    canReroll,
    onRerollRound,
    onReroll,
    onDetails,
}: CategoryGridProps) {
    // Reserve the two archive rounds and Final while fetching. Custom boards use their actual counts.
    const rounds = gameData ? gameData.rounds : [null, null];
    const renderRound = (round: IGameRound | null, index: number) => {
        const final = index === rounds.length;
        const name = final ? "Final Jeffpardy" : round?.name ?? (index === 0 ? "Jeffpardy" : "Super Jeffpardy");
        const categories: ICategory[] = final
            ? [gameData?.finalJeffpardyCategory]
            : round?.categories ?? Array(6).fill(null);
        return (
            <section key={index} className={final ? "finalRound" : undefined}>
                <h2>
                    {canReroll && !final && (
                        <button
                            type="button"
                            disabled={!round}
                            title="Reroll round"
                            aria-label={`Reroll round: ${name}`}
                            onClick={() => onRerollRound(round)}
                        >
                            <UiIcon name="reroll" />
                        </button>
                    )}
                    <span>{name}</span>
                </h2>
                <ul>
                    {categories.map((category, slot) => {
                        const pending =
                            !category ||
                            redrawing === "all" ||
                            redrawing === category ||
                            (!final && redrawing === round);
                        const date = pending ? "" : formatAirDate(category.airDate);
                        return (
                            <li key={slot} aria-busy={pending}>
                                {canReroll && (
                                    <button
                                        type="button"
                                        title="Reroll category"
                                        disabled={!category}
                                        aria-label={`Reroll category: ${category?.title ?? ""}`}
                                        onClick={() => onReroll(category)}
                                    >
                                        <UiIcon name="reroll" />
                                    </button>
                                )}
                                <button
                                    className="viewCategory"
                                    type="button"
                                    disabled={!category}
                                    title={category?.title}
                                    aria-label={`View category: ${category?.title ?? ""}${
                                        date ? ", aired " + date : ""
                                    }`}
                                    onClick={() => onDetails(round, category)}
                                >
                                    <span className="categoryTitle">{!pending && category.title}</span>
                                    <span className="categoryDate">{date}</span>
                                </button>
                            </li>
                        );
                    })}
                </ul>
            </section>
        );
    };
    return (
        <div className="categoryListContainer" aria-busy={!gameData || !!redrawing}>
            {rounds.map(renderRound)}
            {renderRound(null, rounds.length)}
        </div>
    );
}
