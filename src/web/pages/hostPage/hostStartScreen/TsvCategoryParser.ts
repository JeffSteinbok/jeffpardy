// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { ICategory } from "../../../Types";
import { IGameData } from "../Types";

/**
 * Parses game data from TSV (tab-separated values) format,
 * typically pasted from an Excel template.
 */
export function parseGameDataFromTsv(tsv: string): IGameData {
    if (!tsv.trim()) throw new Error("Paste the filled Excel template before loading.");
    const lines = tsv.replace(/\r\n?/g, "\n").trimEnd().split("\n");
    const final = lines.length === 30 ? 26 : 13;
    if (lines.length !== final + 4)
        throw new Error("Copy all 30 rows (17 for one round), including blank separator rows.");
    for (let start = 0; start < final; start += 13) {
        if (lines[start].trim() !== "Round " + (1 + start / 13) || lines[start + 12].trim()) {
            throw new Error("Keep the round headings and blank rows from the template.");
        }
        for (let row = start + 1; row <= start + 11; row++) {
            const cells = lines[row].split("\t");
            if (cells.length !== 6 || cells.some((cell) => !cell.trim()))
                throw new Error(`Row ${row + 1} needs six filled cells separated by tabs.`);
        }
    }
    if (
        !/^(Round 3|Final Jeffpardy)$/i.test(lines[final].trim()) ||
        lines.slice(final + 1).some((row) => !row.trim() || row.trimEnd().includes("\t"))
    ) {
        throw new Error(
            "Finish with Round 3, then the Final category, clue and response on separate rows in column A."
        );
    }

    const gameData: IGameData = {
        rounds: [],
        finalJeffpardyCategory: null,
    };

    gameData.rounds.push({
        id: 0,
        name: "Jeffpardy",
        categories: parseRoundFromTsv(lines, 0),
    });

    if (final === 26) {
        gameData.rounds.push({
            id: 1,
            name: "Super Jeffpardy",
            categories: parseRoundFromTsv(lines, 13),
        });
    }

    gameData.finalJeffpardyCategory = {
        title: lines[final + 1].trim(),
        comment: "",
        airDate: "1900-01-21T00:11:00",
        hasDailyDouble: false,
        isAsked: false,
        clues: [
            {
                clue: lines[final + 2].trim(),
                question: lines[final + 3].trim(),
                isDailyDouble: false,
                isAsked: false,
                value: 0,
            },
        ],
    };

    return gameData;
}

/** Parses a single round's categories from tab-separated lines starting at the given line index. */
export function parseRoundFromTsv(lines: string[], startLineIndex: number): ICategory[] {
    const categories: ICategory[] = [];

    lines[startLineIndex + 1].split("\t").forEach((value, _index) => {
        const category: ICategory = {
            title: value,
            clues: [],
            comment: "",
            airDate: "1900-01-21T00:11:00",
            hasDailyDouble: false,
            isAsked: false,
        };
        categories.push(category);
    });

    for (let i: number = 0; i < 5; i++) {
        const clues: string[] = lines[startLineIndex + 2 + i * 2].split("\t");
        const questions: string[] = lines[startLineIndex + 2 + i * 2 + 1].split("\t");

        for (let j: number = 0; j < 6; j++) {
            categories[j].clues.push({
                clue: clues[j],
                question: questions[j],
                isAsked: false,
                isDailyDouble: false,
                value: 0,
            });
        }
    }

    return categories;
}
