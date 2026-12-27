import { canonical, parseJson, sha256, verifyWorkspace, SoundError, LIMITS, fromBase64, toBase64, type Workspace } from '../core/index.js';
interface TauriApi {
    core: {
        invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>;
    };
}
export const native = !!(globalThis as unknown as {
    __TAURI__?: TauriApi;
}).__TAURI__;
function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> { return (globalThis as unknown as {
    __TAURI__: TauriApi;
}).__TAURI__.core.invoke<T>(command, args); }
export interface Saved {
    workspace: Workspace | null;
    digest: string | null;
}
let dbPromise: Promise<IDBDatabase> | undefined;
function database(): Promise<IDBDatabase> {
    return dbPromise ??= new Promise((resolve, reject) => {
        const request = indexedDB.open('nobodyworld-sound-design', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('workspace');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(new SoundError('STORAGE', 'Local storage could not be opened.'));
        request.onblocked = () => reject(new SoundError('STORAGE', 'Close older Sound Design tabs to open local storage.'));
    });
}
export async function loadSaved(): Promise<Saved> {
    if (native) {
        const value = await invoke<{
            json: string | null;
            digest: string | null;
        }>('load_workspace');
        return { workspace: value.json ? await verifyWorkspace(parseJson(value.json)) : null, digest: value.digest };
    }
    const db = await database();
    const record = await new Promise<{
        json: string;
        digest: string;
    } | undefined>((resolve, reject) => { const tx = db.transaction('workspace', 'readonly'); const req = tx.objectStore('workspace').get('current'); req.onsuccess = () => resolve(req.result as {
        json: string;
        digest: string;
    } | undefined); req.onerror = () => reject(req.error); });
    if (!record)
        return { workspace: null, digest: null };
    if (await sha256(record.json) !== record.digest)
        throw new SoundError('INTEGRITY', 'Saved workspace checksum mismatch. Existing storage was preserved.');
    return { workspace: await verifyWorkspace(parseJson(record.json)), digest: record.digest };
}
export async function saveSaved(workspace: Workspace, expected: string | null): Promise<string> {
    const json = canonical(workspace), digest = await sha256(json);
    if (native) {
        await invoke('save_workspace', { json, expectedDigest: expected });
        return digest;
    }
    const db = await database();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('workspace', 'readwrite'), store = tx.objectStore('workspace');
        let detail: unknown;
        const get = store.get('current');
        get.onsuccess = () => {
            const old = get.result as {
                json: string;
                digest: string;
            } | undefined;
            if ((old?.digest ?? null) !== expected) {
                detail = new SoundError('STALE', 'Another tab changed this workspace. Export your copy, then reload.');
                tx.abort();
                return;
            }
            if (old)
                store.put(old, 'previous');
            store.put({ json, digest }, 'current');
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(detail || new SoundError('STORAGE', 'Save failed. Your in-memory work remains available for a portable export.'));
        tx.onabort = () => reject(detail || new SoundError('STORAGE', 'Save was interrupted.'));
    });
    return digest;
}
export function downloadFile(name: string, bytes: Uint8Array, mime = 'application/octet-stream'): void {
    const blob = new Blob([Uint8Array.from(bytes)], { type: mime }), url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export async function deliverFile(name: string, bytes: Uint8Array, mime = 'application/octet-stream'): Promise<boolean> {
    if (native) {
        const result = await invoke<{
            saved: boolean;
        }>('export_file', { name, data: toBase64(bytes) });
        return result.saved;
    }
    downloadFile(name, bytes, mime);
    return true;
}
export async function nativeImport(kind: 'workspace' | 'wav'): Promise<{
    name: string;
    bytes: Uint8Array;
} | null> {
    const value = await invoke<{
        name: string;
        data: string;
    } | null>('import_file', { kind });
    if (!value)
        return null;
    // Workspace transport may exceed the per-WAV base64 bound; decode separately after native size validation.
    if (kind === 'wav')
        return { name: value.name, bytes: fromBase64(value.data) };
    if (value.data.length > Math.ceil(LIMITS.jsonBytes / 3) * 4)
        throw new SoundError('LIMIT', 'Workspace is too large.');
    const str = atob(value.data);
    return { name: value.name, bytes: Uint8Array.from(str, c => c.charCodeAt(0)) };
}
