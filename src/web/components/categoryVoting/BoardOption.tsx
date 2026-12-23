// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import type { ReactNode } from "react";

interface Props {
    index: number;
    titles: string[];
    children?: ReactNode;
}

export function BoardOption({ index, titles, children }: Props) {
    const Card = children ? "label" : "div";
    return (
        <Card className="boardOption">
            <strong className="jeffpardy-label">
                {children}Board {index + 1}
            </strong>
            {titles.map((title, slot) => (
                <span key={slot}>{title}</span>
            ))}
        </Card>
    );
}
