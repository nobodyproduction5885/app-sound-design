import { type ReactNode } from './react.js';
export type InputEvent = {
    currentTarget: HTMLInputElement;
};
export type SelectEvent = {
    currentTarget: HTMLSelectElement;
};
export declare function Field({ label, children }: {
    label: string;
    children: ReactNode;
}): JSX.Element;
export declare function Slider({ label, value, min, max, step, onChange, format, disabled }: {
    label: string;
    value: number;
    min: number;
    max: number;
    step?: number;
    onChange: (value: number) => void;
    format?: (n: number) => string;
    disabled?: boolean;
}): JSX.Element;
