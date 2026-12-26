// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import * as React from "react";
import { SpecialKey } from "../../../utilities/Key";
import { Logger } from "../../../utilities/Logger";
import { IGameRound, IGameData } from "../Types";
import { IClue, ICategory } from "../../../Types";
import { formatAirDate } from "./airDate";
import { sanitizeHtml } from "../../../utilities/sanitize";

export interface IAnswerKeyProps {
    gameData: IGameData;
    onHide: () => void;
}

/** Printable answer key overlay displaying all clues and questions for every round and the Final Jeffpardy category. */
export class AnswerKey extends React.Component<IAnswerKeyProps> {
    constructor(props: IAnswerKeyProps) {
        super(props);
    }

    componentDidMount = () => {
        window.addEventListener("keydown", this.handleKeyDown);
    };

    componentWillUnmount() {
        window.removeEventListener("keydown", this.handleKeyDown);
    }

    handleKeyDown = (event: KeyboardEvent) => {
        switch (event.key) {
            case SpecialKey.ESCAPE:
                this.props.onHide();
                break;
        }
    };

    public getRoundGrid = (round: IGameRound): React.JSX.Element[] => {
        const boardGridElements: React.JSX.Element[] = [];

        if (round.categories) {
            // Generate the grid of DIVs.  Doesn't work super-well in the below because they are not
            // nested.
            let keyCounter: number = 0;
            for (let i: number = 0; i < round.categories.length; i++) {
                const category: ICategory = round.categories[i];
                boardGridElements.push(
                    <div className="answerKeyCategory" key={keyCounter++} style={{ gridRow: 1, gridColumn: i + 1 }}>
                        <div className="title">{category.title}</div>
                        <div>{category.comment}</div>
                        <div>{formatAirDate(category.airDate)}</div>
                    </div>
                );

                for (let j: number = 0; j < category.clues.length; j++) {
                    const clue: IClue = category.clues[j];
                    boardGridElements.push(
                        <div
                            className="answerKeyClue"
                            key={keyCounter++}
                            style={{ gridRow: `${3 * j + 2} / span 3`, gridColumn: i + 1 }}
                        >
                            <div className="value">
                                {clue.value}
                                {clue.isDailyDouble ? " - DD" : ""}
                            </div>
                            <div className="clue" dangerouslySetInnerHTML={{ __html: sanitizeHtml(clue.clue) }} />
                            <div
                                className="question"
                                dangerouslySetInnerHTML={{ __html: sanitizeHtml(clue.question) }}
                            />
                        </div>
                    );
                }
            }
        }

        return boardGridElements;
    };

    public render() {
        Logger.debug("AnswerKey:render", this.props.gameData);

        let finalCategory: ICategory;

        if (this.props.gameData != null) {
            finalCategory = this.props.gameData.finalJeffpardyCategory;
        }

        const styles: string = "body { background-color: white } html { background-color: white }";

        return (
            <div id="hostAnswerKey">
                <style>{styles}</style>
                <div className="answerToolbar noprint">
                    <button autoFocus className="jpAction jpSecondary" onClick={this.props.onHide}>
                        Back to setup
                    </button>
                    <button className="jpAction" onClick={() => window.print()}>
                        Print answer key
                    </button>
                </div>
                {this.props.gameData.rounds.map((round, index) => {
                    return (
                        <div className={"answerKeyRound" + (round.id == 0 ? " pageBreakAfter" : "")} key={index}>
                            <h1>{round.name}</h1>
                            <div
                                className="answerKeyClues"
                                style={{ gridTemplateColumns: `repeat(${round.categories.length},minmax(0,1fr))` }}
                            >
                                {this.getRoundGrid(round)}
                            </div>
                        </div>
                    );
                })}
                <section>
                    <h1>Final Jeffpardy</h1>
                    <div className="title">{finalCategory.title}</div>
                    <div>{finalCategory.comment}</div>
                    <div>{formatAirDate(finalCategory.airDate)}</div>
                    <div
                        className="clue"
                        dangerouslySetInnerHTML={{ __html: sanitizeHtml(finalCategory.clues[0].clue) }}
                    />
                    <div
                        className="question"
                        dangerouslySetInnerHTML={{ __html: sanitizeHtml(finalCategory.clues[0].question) }}
                    />
                </section>
            </div>
        );
    }
}
