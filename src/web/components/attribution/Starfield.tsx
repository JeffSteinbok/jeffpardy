// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { memo } from "react";

// Keep one sky across routes. Each layer moves as a unit, without a JS animation loop.
export const Starfield = memo(function Starfield() {
    let seed = 834;
    function sample() {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
    }
    return (
        <div aria-hidden="true" className="starfield">
            {[118, 67, 32].map((count, layer) => (
                <svg key={layer} width="100%" height="100%">
                    {Array.from({ length: count }, (_, index) => (
                        <circle
                            key={index}
                            cx={sample() * 100 + "%"}
                            cy={sample() * 100 + "%"}
                            r={0.5 + layer * 0.36 + sample() * 0.5}
                            opacity={0.25 + sample() * 0.6}
                            fill={sample() < 0.25 ? "#a6d9ff" : "#fff"}
                        />
                    ))}
                </svg>
            ))}
        </div>
    );
});
