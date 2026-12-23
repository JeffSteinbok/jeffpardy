// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { ICategory } from "../../../Types";
import { IGameData, IGameRound } from "../Types";

interface CategoryGridProps {
    gameData: IGameData | null;
    canReroll: boolean;
    onRerollRound: (round: IGameRound) => void;
    onReroll: (category: ICategory) => void;
    onDetails: (round: IGameRound | null, category: ICategory) => void;
}

export function CategoryGrid({ gameData, canReroll, onRerollRound, onReroll, onDetails }: CategoryGridProps) {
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
                            aria-label={`Replace ${name} round`}
                            onClick={() => onRerollRound(round)}
                        >
                            🔄
                        </button>
                    )}
                    {name}
                </h2>
                <ul>
                    {categories.map((category, slot) => (
                        <li key={slot}>
                            {canReroll && (
                                <button
                                    type="button"
                                    disabled={!category}
                                    aria-label={`Replace category: ${category?.title ?? ""}`}
                                    onClick={() => onReroll(category)}
                                >
                                    🔄
                                </button>
                            )}
                            <button
                                type="button"
                                disabled={!category}
                                aria-label={`View category: ${category?.title ?? ""}`}
                                onClick={() => onDetails(round, category)}
                            >
                                🔎
                            </button>
                            <span className="categoryTitle">{category?.title}</span>
                            <span className="categoryDate">
                                {category?.airDate && new Date(category.airDate).toLocaleDateString("en-US")}
                            </span>
                        </li>
                    ))}
                </ul>
            </section>
        );
    };
    return (
        <div className="categoryListContainer" aria-busy={!gameData}>
            {rounds.map(renderRound)}
            {renderRound(null, rounds.length)}
        </div>
    );
}
