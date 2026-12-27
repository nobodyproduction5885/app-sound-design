/** Minimal ZIP STORE writer for safe, portable final asset delivery; no archive import. */
export declare function zipFiles(files: {
    name: string;
    bytes: Uint8Array;
}[]): Uint8Array;
