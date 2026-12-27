import { h, cloneElement } from './react.js';
export function Field({ label, children }) { return h("label", { className: "field" },
    h("span", null, label),
    cloneElement(children, { 'aria-label': label })); }
export function Slider({ label, value, min, max, step = .01, onChange, format, disabled = false }) {
    return h("label", { className: "slider-field" },
        h("span", null,
            label,
            h("output", null, format ? format(value) : value)),
        h("input", { type: "range", min: min, max: max, step: step, value: value, disabled: disabled, onChange: (e) => onChange(Number(e.currentTarget.value)) }));
}
//# sourceMappingURL=controls.js.map