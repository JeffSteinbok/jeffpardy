// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { createRoot } from "react-dom/client";
import { DialogContent } from "@mui/material";
import { UiDialog } from "./UiDialog";

/** API and connection callbacks may run outside the active page component. */
export function showNotice(message: string) {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const close = () => {
        root.unmount();
        container.remove();
    };
    root.render(
        <UiDialog open title="Something went wrong" onClose={close}>
            <DialogContent sx={{ whiteSpace: "pre-line" }}>{message}</DialogContent>
        </UiDialog>
    );
}
