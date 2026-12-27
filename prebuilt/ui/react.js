const runtime = globalThis.React;
export const h = runtime.createElement, Fragment = runtime.Fragment, cloneElement = runtime.cloneElement;
export const useState = runtime.useState, useEffect = runtime.useEffect, useMemo = runtime.useMemo, useRef = runtime.useRef;
export function mount(node, element) {
    globalThis.ReactDOM.createRoot(node).render(element);
}
//# sourceMappingURL=react.js.map