// Copyright (c) Jeff Steinbok. All rights reserved.
// Licensed under the MIT License. See LICENSE in the project root for license information.

import { useEffect, useId, useRef, useState, type Ref } from "react";
import { ClickAwayListener, Popper } from "@mui/material";
import { UiIcon } from "../../../components/UiIcon";

interface Props {
    label: string;
    hint: string;
    checked?: boolean;
    onClick: () => void;
    disabled: boolean;
    buttonRef?: Ref<HTMLButtonElement>;
}

export function SetupControl({ label, hint, checked, onClick, disabled, buttonRef }: Props) {
    const [open, setOpen] = useState(false);
    useEffect(() => {
        if (!open) return;
        const close = (event: KeyboardEvent) => {
            if (event.key === "Escape") setOpen(false);
        };
        document.addEventListener("keydown", close);
        return () => document.removeEventListener("keydown", close);
    }, [open]);
    const hold = useRef<number>(null);
    const held = useRef(false);
    const cancelHold = () => window.clearTimeout(hold.current);
    useEffect(() => cancelHold, []);
    const id = useId();
    const anchor = useRef<HTMLDivElement>(null);
    const reroll = checked === undefined;
    return (
        <ClickAwayListener onClickAway={() => setOpen(false)}>
            <div
                ref={anchor}
                className={reroll ? "setupControl redrawBoard" : "setupControl"}
                onPointerEnter={(e) => {
                    if (e.pointerType === "mouse") setOpen(true);
                }}
                onPointerLeave={(e) => {
                    if (e.pointerType === "mouse") setOpen(false);
                }}
                onFocus={(e) => {
                    if (e.target.matches(":focus-visible")) setOpen(true);
                }}
                onBlur={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
                }}
            >
                <button
                    ref={buttonRef}
                    type="button"
                    disabled={disabled}
                    className="boardSwitch"
                    role={reroll ? undefined : "switch"}
                    aria-checked={checked}
                    aria-label={label}
                    aria-describedby={id}
                    onPointerDown={(event) => {
                        held.current = false;
                        if (event.pointerType !== "touch") return;
                        hold.current = window.setTimeout(() => {
                            held.current = true;
                            setOpen(true);
                        }, 450);
                    }}
                    onPointerCancel={cancelHold}
                    onPointerUp={cancelHold}
                    onContextMenu={(event) => {
                        if (held.current) event.preventDefault();
                    }}
                    onClick={(event) => {
                        if (held.current && event.detail !== 0) {
                            held.current = false;
                            return;
                        }
                        setOpen(false);
                        onClick();
                    }}
                >
                    {reroll && <UiIcon name="reroll" />} {label}
                    {!reroll && <span className="switchState">{checked ? "On" : "Off"}</span>}
                </button>
                <span id={id} hidden>
                    {hint}
                </span>
                <Popper
                    open={open && !disabled}
                    anchorEl={anchor.current}
                    placement="top"
                    className="setupTip"
                    role="tooltip"
                >
                    {hint}
                </Popper>
            </div>
        </ClickAwayListener>
    );
}
