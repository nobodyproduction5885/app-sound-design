/** Product-owned contracts. All time values are integer PCM frames at 48 kHz. */
export const ENGINE = 'nw.sound-engine/0.1.0';
export const SAMPLE_RATE = 48000;
export const LIMITS = Object.freeze({
    sourceBytes: 32 * 1024 * 1024, totalBytes: 64 * 1024 * 1024,
    jsonBytes: 96 * 1024 * 1024, layers: 8, recipes: 64, candidates: 32,
    sources: 32, oneShotFrames: 15 * SAMPLE_RATE, loopFrames: 60 * SAMPLE_RATE,
    batch: 8, blockFrames: 8192,
});
export type Family = 'ui' | 'impact' | 'whoosh' | 'ambience';
export type Clearance = 'owned' | 'licensed' | 'unknown';
export interface SourceRecord {
    hash: string;
    name: string;
    frames: number;
    channels: 1 | 2;
    origin: 'recording' | 'synthetic-fixture';
    rights: {
        status: Clearance;
        note: string;
    };
}
export type LayerSource = {
    type: 'sine';
    frequencyHz: number;
    endFrequencyHz: number;
} | {
    type: 'noise';
    color: 'white' | 'pink' | 'brown';
} | {
    type: 'sample';
    hash: string;
    trimStartFrame: number;
    reverse: boolean;
};
export interface Layer {
    id: string;
    name: string;
    source: LayerSource;
    offsetFrames: number;
    lengthFrames: number;
    gain: number;
    pan: number;
    attackFrames: number;
    releaseFrames: number;
    filter: {
        type: 'none' | 'lowpass' | 'highpass';
        cutoffHz: number;
        endCutoffHz: number;
    };
}
export interface Recipe {
    schema: 'nw.sound-recipe/v1';
    id: string;
    name: string;
    family: Family;
    seed: string;
    sampleRateHz: 48000;
    channels: 1 | 2;
    frames: number;
    masterGain: number;
    loop: {
        enabled: boolean;
        crossfadeFrames: number;
    };
    layers: Layer[];
}
export interface AudioAnalysis {
    frames: number;
    sampleRateHz: number;
    channels: 1 | 2;
    durationSeconds: number;
    peak: number;
    rms: number;
    dcOffset: number;
    clippedSamples: number;
    peakDbfs: number | null;
    rmsDbfs: number | null;
    silent: boolean;
    loopBoundaryJump: number;
    nearbyMaxStep: number;
}
export interface Candidate {
    id: string;
    name: string;
    recipeId: string;
    recipe: Recipe;
    recipeHash: string;
    baseRecipeHash: string;
    inputHash: string;
    engine: string;
    wavHash: string;
    createdAt: string;
    analysis: AudioAnalysis;
    review: {
        status: 'unreviewed' | 'approved' | 'rejected';
        note: string;
        at: string | null;
        listened: boolean;
        rightsHash: string | null;
    };
}
export interface SoundProject {
    schema: 'nw.sound-project/v1';
    id: string;
    title: string;
    revision: number;
    selectedRecipeId: string;
    recipes: Recipe[];
    sources: SourceRecord[];
    candidates: Candidate[];
}
/** Self-contained transport. CLI expands blobs into a portable project directory. */
export interface Workspace {
    schema: 'nw.sound-workspace/v1';
    project: SoundProject;
    blobs: Record<string, string>;
}
export interface DecodedWav {
    sampleRateHz: 48000;
    channels: 1 | 2;
    frames: number;
    samples: Float64Array[];
}
export interface RenderResult {
    wav: Uint8Array;
    analysis: AudioAnalysis;
    peaks: number[];
}
export interface RenderOptions {
    signal?: AbortSignal;
    progress?: (fraction: number) => void;
}
export class SoundError extends Error {
    constructor(public code: string, message: string) { super(message); this.name = 'SoundError'; }
}
export function fail(code: string, message: string): never { throw new SoundError(code, message); }
export function assert(condition: unknown, code: string, message: string): asserts condition {
    if (!condition)
        fail(code, message);
}
export function errorResult(error: unknown): {
    code: string;
    message: string;
} {
    return error instanceof SoundError ? { code: error.code, message: error.message }
        : { code: 'INTERNAL', message: error instanceof Error ? error.message : typeof error === 'string' ? error : 'Unexpected operation failure' };
}
