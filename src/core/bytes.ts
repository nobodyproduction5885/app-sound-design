import { LIMITS, assert, fail } from './types.js';
/** Strict, finite JSON reader: duplicate and unsafe keys, depth and size are rejected. */
export function parseJson(text: string): unknown {
    assert(typeof text === 'string' && text.length <= LIMITS.jsonBytes, 'LIMIT', 'JSON exceeds the input budget.');
    let at = 0;
    function whitespace() { while (at < text.length && /[\x20\t\n\r]/.test(text[at]!))
        at++; }
    function string(): string {
        const start = at++;
        while (at < text.length) {
            const c = text[at++];
            if (c === '\\') {
                at++;
                continue;
            }
            if (c === '"') {
                try {
                    return JSON.parse(text.slice(start, at)) as string;
                }
                catch {
                    return fail('JSON', 'Invalid JSON string.');
                }
            }
        }
        return fail('JSON', 'Unterminated JSON string.');
    }
    function value(depth: number): unknown {
        assert(depth <= 32, 'LIMIT', 'JSON nesting is too deep.');
        whitespace();
        const c = text[at];
        if (c === '"')
            return string();
        if (c === '{') {
            at++;
            whitespace();
            const out: Record<string, unknown> = {};
            const keys = new Set<string>();
            if (text[at] === '}') {
                at++;
                return out;
            }
            while (at < text.length) {
                whitespace();
                assert(text[at] === '"', 'JSON', 'Expected an object key.');
                const key = string();
                assert(!keys.has(key) && !['__proto__', 'prototype', 'constructor'].includes(key), 'JSON', 'Duplicate or unsafe JSON key.');
                keys.add(key);
                whitespace();
                assert(text[at++] === ':', 'JSON', 'Expected colon.');
                out[key] = value(depth + 1);
                whitespace();
                const end = text[at++];
                if (end === '}')
                    return out;
                assert(end === ',', 'JSON', 'Expected comma or closing brace.');
            }
        }
        if (c === '[') {
            at++;
            whitespace();
            const out: unknown[] = [];
            if (text[at] === ']') {
                at++;
                return out;
            }
            while (at < text.length) {
                assert(out.length < 100000, 'LIMIT', 'Too many JSON elements.');
                out.push(value(depth + 1));
                whitespace();
                const end = text[at++];
                if (end === ']')
                    return out;
                assert(end === ',', 'JSON', 'Expected comma or closing bracket.');
            }
        }
        for (const [token, result] of [['true', true], ['false', false], ['null', null]] as const) {
            if (text.startsWith(token, at)) {
                at += token.length;
                return result;
            }
        }
        const number = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(at, at + 128));
        if (number) {
            at += number[0].length;
            const n = Number(number[0]);
            assert(Number.isFinite(n), 'JSON', 'Non-finite JSON number.');
            return n;
        }
        return fail('JSON', `Invalid JSON near offset ${at}.`);
    }
    const out = value(0);
    whitespace();
    assert(at === text.length, 'JSON', 'Trailing JSON input.');
    return out;
}
export function canonical(value: unknown): string {
    if (value === null || typeof value === 'string' || typeof value === 'boolean')
        return JSON.stringify(value);
    if (typeof value === 'number') {
        assert(Number.isFinite(value), 'SCHEMA', 'Non-finite number.');
        return JSON.stringify(value);
    }
    if (Array.isArray(value))
        return '[' + value.map(canonical).join(',') + ']';
    assert(typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype, 'SCHEMA', 'Expected plain JSON data.');
    return '{' + Object.keys(value).sort().map(k => {
        assert(!['__proto__', 'prototype', 'constructor'].includes(k), 'SCHEMA', 'Unsafe object key.');
        return JSON.stringify(k) + ':' + canonical((value as Record<string, unknown>)[k]);
    }).join(',') + '}';
}
export async function sha256(bytes: Uint8Array | string): Promise<string> {
    const input = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : Uint8Array.from(bytes);
    const hash = await crypto.subtle.digest('SHA-256', input);
    return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
}
export function toBase64(bytes: Uint8Array): string {
    let text = '';
    for (let i = 0; i < bytes.length; i += 16384)
        text += String.fromCharCode(...bytes.subarray(i, i + 16384));
    return btoa(text);
}
export function fromBase64(value: string): Uint8Array {
    assert(typeof value === 'string' && value.length <= Math.ceil(LIMITS.sourceBytes / 3) * 4, 'LIMIT', 'Audio blob exceeds per-file budget.');
    assert(value.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(value), 'BLOB', 'Invalid base64 audio.');
    let str: string;
    try {
        str = atob(value);
    }
    catch {
        return fail('BLOB', 'Invalid base64 audio.');
    }
    const out = Uint8Array.from(str, c => c.charCodeAt(0));
    assert(toBase64(out) === value, 'BLOB', 'Non-canonical base64 audio.');
    return out;
}
export function hashId(value: unknown): value is string { return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value); }
export function identifier(value: unknown): value is string { return typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(value); }
export function uid(prefix: string): string { return `${prefix}-${crypto.randomUUID()}`; }
export function clone<T>(value: T): T { return JSON.parse(canonical(value)) as T; }
