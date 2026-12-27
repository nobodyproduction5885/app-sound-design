/** Product-owned contracts. All time values are integer PCM frames at 48 kHz. */
export const ENGINE = 'nw.sound-engine/0.1.0';
export const SAMPLE_RATE = 48000;
export const LIMITS = Object.freeze({
    sourceBytes: 32 * 1024 * 1024, totalBytes: 64 * 1024 * 1024,
    jsonBytes: 96 * 1024 * 1024, layers: 8, recipes: 64, candidates: 32,
    sources: 32, oneShotFrames: 15 * SAMPLE_RATE, loopFrames: 60 * SAMPLE_RATE,
    batch: 8, blockFrames: 8192,
});
export class SoundError extends Error {
    code;
    constructor(code, message) {
        super(message);
        this.code = code;
        this.name = 'SoundError';
    }
}
export function fail(code, message) { throw new SoundError(code, message); }
export function assert(condition, code, message) {
    if (!condition)
        fail(code, message);
}
export function errorResult(error) {
    return error instanceof SoundError ? { code: error.code, message: error.message }
        : { code: 'INTERNAL', message: error instanceof Error ? error.message : 'Unexpected operation failure' };
}
//# sourceMappingURL=types.js.map