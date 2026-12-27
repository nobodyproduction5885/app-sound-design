/** Typed facade over the genuine React 18.2.0 runtime shipped in vendor/react.
 * This declares only public APIs used here; it does not implement React. */
export type ReactNode = JSX.Element | string | number | boolean | null | undefined | ReactNode[];
export type Setter<T> = (next: T | ((previous: T) => T)) => void;
export interface Ref<T> {
    current: T;
}
export declare const h: (type: unknown, props: unknown, ...children: unknown[]) => JSX.Element, Fragment: (props: {
    children?: ReactNode;
}) => JSX.Element, cloneElement: (child: JSX.Element, props: Record<string, unknown>) => JSX.Element;
export declare const useState: <T>(initial: T | (() => T)) => [T, Setter<T>], useEffect: (effect: () => void | (() => void), dependencies?: readonly unknown[]) => void, useMemo: <T>(factory: () => T, dependencies: readonly unknown[]) => T, useRef: <T>(initial: T) => Ref<T>;
export declare function mount(node: Element, element: JSX.Element): void;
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
