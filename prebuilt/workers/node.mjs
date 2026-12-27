import { parentPort, workerData } from 'node:worker_threads';
import { createCandidate, errorResult } from '../core/index.js';
const controller = new AbortController();
parentPort.on('message', message => { if (message === 'cancel')
    controller.abort(); });
try {
    const result = await createCandidate(workerData.workspace, workerData.recipeId, workerData.seed, { signal: controller.signal, progress: value => parentPort.postMessage({ type: 'progress', value }) });
    parentPort.postMessage({ type: 'complete', workspace: result.workspace, candidate: result.candidate });
}
catch (error) {
    parentPort.postMessage({ type: 'error', error: errorResult(error) });
}
parentPort.close();
