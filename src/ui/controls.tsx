import { h, cloneElement, type ReactNode } from './react.js';
export type InputEvent = {
    currentTarget: HTMLInputElement;
};
export type SelectEvent = {
    currentTarget: HTMLSelectElement;
};
export function Field({ label, children }: {
    label: string;
    children: ReactNode;
}): JSX.Element { return <label className="field"><span>{label}</span>{cloneElement(children as JSX.Element, { 'aria-label': label })}</label>; }
export function Slider({ label, value, min, max, step = .01, onChange, format, disabled = false }: {
    label: string;
    value: number;
    min: number;
    max: number;
    step?: number;
    onChange: (value: number) => void;
    format?: (n: number) => string;
    disabled?: boolean;
}): JSX.Element {
    return <label className="slider-field"><span>{label}<output>{format ? format(value) : value}</output></span><input type="range" min={min} max={max} step={step} value={value} disabled={disabled} onChange={(e: InputEvent) => onChange(Number(e.currentTarget.value))}/></label>;
}
