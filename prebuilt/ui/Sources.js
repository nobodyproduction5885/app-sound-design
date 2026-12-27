import { h, useState } from './react.js';
import { Field } from './controls.js';
import { Icon } from './icons.js';
export function SourceRow({ source, onAttach, onRights, disabled }) {
    const [status, setStatus] = useState(source.rights.status), [note, setNote] = useState(source.rights.note);
    return h("article", { className: "source-row" },
        h("div", { className: "section-heading" },
            h("div", null,
                h("h3", null, source.name),
                h("p", { className: "muted small" },
                    (source.frames / 48000).toFixed(2),
                    " s \u00B7 ",
                    source.channels === 1 ? 'Mono' : 'Stereo',
                    " \u00B7 48 kHz / PCM16 \u00B7 ",
                    source.origin)),
            h("button", { disabled: disabled, onClick: onAttach },
                h(Icon, { name: "plus", size: 14 }),
                "Add to recipe")),
        h("code", { className: "hash" },
            "SHA-256 ",
            source.hash),
        h("div", { className: "control-grid" },
            h(Field, { label: "Source rights" },
                h("select", { disabled: disabled, value: status, onChange: (e) => setStatus(e.currentTarget.value) },
                    h("option", { value: "unknown" }, "Unknown \u2014 review needed"),
                    h("option", { value: "owned" }, "I own this recording"),
                    h("option", { value: "licensed" }, "Licensed for this use"))),
            h(Field, { label: "Source / license note" },
                h("input", { maxLength: 1000, disabled: disabled, value: note, onChange: (e) => setNote(e.currentTarget.value) }))),
        h("button", { disabled: disabled, onClick: () => onRights({ status, note }) }, "Save source clearance"),
        h("span", { className: "small muted" }, " Changing clearance requires a new review of affected candidates."));
}
//# sourceMappingURL=Sources.js.map