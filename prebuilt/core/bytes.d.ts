/** Strict, finite JSON reader: duplicate and unsafe keys, depth and size are rejected. */
export declare function parseJson(text: string): unknown;
export declare function canonical(value: unknown): string;
export declare function sha256(bytes: Uint8Array | string): Promise<string>;
export declare function toBase64(bytes: Uint8Array): string;
export declare function fromBase64(value: string): Uint8Array;
export declare function hashId(value: unknown): value is string;
export declare function identifier(value: unknown): value is string;
export declare function uid(prefix: string): string;
export declare function clone<T>(value: T): T;
