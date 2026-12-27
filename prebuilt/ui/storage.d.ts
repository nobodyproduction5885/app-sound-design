import { type Workspace } from '../core/index.js';
export declare const native: boolean;
export interface Saved {
    workspace: Workspace | null;
    digest: string | null;
}
export declare function loadSaved(): Promise<Saved>;
export declare function saveSaved(workspace: Workspace, expected: string | null): Promise<string>;
export declare function downloadFile(name: string, bytes: Uint8Array, mime?: string): void;
export declare function deliverFile(name: string, bytes: Uint8Array, mime?: string): Promise<boolean>;
export declare function nativeImport(kind: 'workspace' | 'wav'): Promise<{
    name: string;
    bytes: Uint8Array;
} | null>;
