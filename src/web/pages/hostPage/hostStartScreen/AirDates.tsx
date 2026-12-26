import { useId, useState } from "react";
import { Popover } from "@mui/material";
import { UiIcon } from "../../../components/UiIcon";
import type { JeffpardyHostController } from "../JeffpardyHostController";
import { formatAirDate } from "./airDate";

const anyTime = { from: "", to: "" };
const presets = [
    { label: "Any time", dates: anyTime },
    ...[1990, 2000, 2010, 2020].map((year) => ({
        label: year + "s",
        dates: { from: year + "-01-01", to: year + 9 + "-12-31" },
    })),
];

function presetLabel({ from, to }: typeof anyTime) {
    return presets.find(({ dates }) => dates.from === from && dates.to === to)?.label;
}

function summary(dates: typeof anyTime) {
    const from = formatAirDate(dates.from);
    const to = formatAirDate(dates.to);
    return presetLabel(dates) || (from && to ? from + " – " + to : from ? "From " + from : "Through " + to);
}

export function AirDates({ controller, disabled }: { controller: JeffpardyHostController; disabled: boolean }) {
    const [anchor, setAnchor] = useState<HTMLButtonElement>(null);
    const [draft, setDraft] = useState(controller.airDates);
    const id = useId();
    const invalid = Boolean(draft.from && draft.to && draft.from > draft.to);
    const close = () => setAnchor(null);
    return (
        <>
            <button
                className="airDatesButton"
                type="button"
                disabled={disabled}
                aria-expanded={!!anchor}
                aria-controls={anchor ? id : undefined}
                aria-haspopup="dialog"
                onClick={(event) => {
                    setDraft(controller.airDates);
                    setAnchor(event.currentTarget);
                }}
            >
                <UiIcon name="calendar" />
                <span>Air dates · {summary(controller.airDates)}</span>
                <UiIcon name="down" />
            </button>
            <Popover
                open={!!anchor}
                anchorEl={anchor}
                onClose={close}
                anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
                transformOrigin={{ vertical: "top", horizontal: "center" }}
                PaperProps={{ className: "airDatesPaper" }}
            >
                <form
                    id={id}
                    className="airDatesPanel"
                    role="dialog"
                    aria-label="Air dates"
                    onSubmit={(event) => {
                        event.preventDefault();
                        if (invalid) return;
                        controller.airDates = draft;
                        close();
                    }}
                >
                    <div className="datePresets">
                        {presets.map(({ label, dates }) => (
                            <button
                                type="button"
                                key={label}
                                aria-pressed={presetLabel(draft) === label}
                                onClick={() => setDraft(dates)}
                            >
                                {label}
                            </button>
                        ))}
                    </div>
                    <div className="dateFields">
                        {(["from", "to"] as const).map((field) => (
                            <label key={field}>
                                {field === "from" ? "From" : "To"}
                                <input
                                    type="date"
                                    max="9999-12-31"
                                    value={draft[field]}
                                    onChange={(event) => setDraft({ ...draft, [field]: event.target.value })}
                                />
                            </label>
                        ))}
                    </div>
                    <p>
                        Both dates are included. Leave either blank for an open end. Applies to the next draw or reroll,
                        including Final and the alternative Super board.
                    </p>
                    {invalid && <p role="alert">Choose an end date on or after the start date.</p>}
                    <footer>
                        <button type="button" onClick={() => setDraft(anyTime)}>
                            Clear
                        </button>
                        <button type="button" onClick={close}>
                            Cancel
                        </button>
                        <button type="submit" disabled={invalid}>
                            Apply dates
                        </button>
                    </footer>
                </form>
            </Popover>
        </>
    );
}
