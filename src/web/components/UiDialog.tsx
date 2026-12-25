// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { useId, type ReactNode, type Ref } from "react";
import { Dialog, DialogTitle, type DialogProps } from "@mui/material";
import "./WebTheme.css";
import "./UiDialog.css";

interface UiDialogProps extends Omit<DialogProps, "title" | "onClose"> {
    title: ReactNode;
    onClose: () => void;
    closeRef?: Ref<HTMLButtonElement>;
    closeDisabled?: boolean;
    focusClose?: boolean;
}

/** Let MUI own focus trapping, restoration, backdrop dismissal and Escape. */
export function UiDialog({
    title,
    onClose,
    closeRef,
    closeDisabled,
    focusClose = true,
    children,
    onKeyDown,
    PaperProps,
    ...props
}: UiDialogProps) {
    const id = useId();
    return (
        <Dialog
            {...props}
            aria-labelledby={props["aria-labelledby"] ?? id}
            PaperProps={{ ...PaperProps, className: `jpDialog ${PaperProps?.className ?? ""}` }}
            onClose={() => {
                if (!closeDisabled) onClose();
            }}
            onKeyDown={(event) => {
                event.stopPropagation();
                onKeyDown?.(event);
            }}
        >
            <DialogTitle className="jpDialogTitle" id={id}>
                {props.fullScreen && <img src="/images/JeffpardyTitle.png" alt="Jeffpardy" />}
                <span>{title}</span>
                <button
                    type="button"
                    className="jpClose"
                    ref={closeRef}
                    autoFocus={focusClose}
                    disabled={closeDisabled}
                    onClick={onClose}
                >
                    Close
                </button>
            </DialogTitle>
            {children}
        </Dialog>
    );
}
