import { createCandidate, errorResult, verifyWorkspace, approveCandidate, exportCandidate, type Workspace } from '../core/index.js';
const port = globalThis as unknown as {
    postMessage(message: unknown): void;
    onmessage: ((event: MessageEvent) => void) | null;
};
let controller: AbortController | null = null;
port.onmessage = async (event: MessageEvent) => {
    const request = event.data as {
        type: string;
        workspace: Workspace;
        recipeId: string;
        seed?: string;
        id: string;
        note: string;
        listened: boolean;
    };
    if (request.type === 'cancel') {
        controller?.abort();
        return;
    }
    if (controller) {
        port.postMessage({ type: 'error', error: { code: 'BUSY', message: 'A worker operation is already active.' } });
        return;
    }
    controller = new AbortController();
    try {
        const w = await verifyWorkspace(request.workspace);
        if (request.type === 'render') {
            const result = await createCandidate(w, request.recipeId, request.seed, { signal: controller.signal, progress: value => port.postMessage({ type: 'progress', value }) });
            port.postMessage({ type: 'complete', workspace: result.workspace, candidateId: result.candidate.id });
        }
        else if (request.type === 'approve')
            port.postMessage({ type: 'complete', workspace: await approveCandidate(w, request.id, request.note, request.listened) });
        else if (request.type === 'export') {
            const result = await exportCandidate(w, request.id);
            port.postMessage({ type: 'complete', ...result });
        }
        else
            throw new Error('Unknown worker operation.');
    }
    catch (error) {
        port.postMessage({ type: 'error', error: errorResult(error) });
    }
    finally {
        controller = null;
    }
};
