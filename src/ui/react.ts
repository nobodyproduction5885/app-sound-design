/** Typed facade over the genuine React 18.2.0 runtime shipped in vendor/react.
 * This declares only public APIs used here; it does not implement React. */
export type ReactNode = JSX.Element | string | number | boolean | null | undefined | ReactNode[];
export type Setter<T> = (next: T | ((previous: T) => T)) => void;
export interface Ref<T> {
    current: T;
}
interface ReactApi {
    createElement(type: unknown, props: unknown, ...children: unknown[]): JSX.Element;
    cloneElement(child: JSX.Element, props: Record<string, unknown>): JSX.Element;
    Fragment: (props: {
        children?: ReactNode;
    }) => JSX.Element;
    useState<T>(initial: T | (() => T)): [
        T,
        Setter<T>
    ];
    useEffect(effect: () => void | (() => void), dependencies?: readonly unknown[]): void;
    useMemo<T>(factory: () => T, dependencies: readonly unknown[]): T;
    useRef<T>(initial: T): Ref<T>;
}
const runtime = (globalThis as unknown as {
    React: ReactApi;
}).React;
export const h = runtime.createElement, Fragment = runtime.Fragment, cloneElement = runtime.cloneElement;
export const useState = runtime.useState, useEffect = runtime.useEffect, useMemo = runtime.useMemo, useRef = runtime.useRef;
export function mount(node: Element, element: JSX.Element): void {
    (globalThis as unknown as {
        ReactDOM: {
            createRoot(node: Element): {
                render(element: JSX.Element): void;
            };
        };
    }).ReactDOM.createRoot(node).render(element);
}
declare global {
    namespace JSX {
        interface Element {
            readonly type: unknown;
            readonly props: unknown;
            readonly key: string | null;
        }
        interface IntrinsicAttributes {
            key?: string | number;
        }
        interface IntrinsicElements {
            [tag: string]: Record<string, unknown>;
        }
        interface ElementChildrenAttribute {
            children: unknown;
        }
    }
}
