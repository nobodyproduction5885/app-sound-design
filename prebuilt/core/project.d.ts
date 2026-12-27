import { type Recipe, type SourceRecord, type Candidate, type Workspace, type RenderOptions, type RenderResult } from './types.js';
import { analyze } from './wav.js';
export declare function newWorkspace(title?: string): Workspace;
export declare function recipeHash(recipe: Recipe): Promise<string>;
export declare function usedSources(recipe: Recipe, workspace: Workspace): SourceRecord[];
export declare function inputHash(recipe: Recipe, workspace: Workspace): Promise<string>;
export declare function rightsHash(recipe: Recipe, workspace: Workspace): Promise<string>;
export declare function verifyWorkspace(value: unknown, replay?: boolean): Promise<Workspace>;
export declare function addSource(w: Workspace, bytes: Uint8Array, name: string, rights: SourceRecord['rights'], origin?: SourceRecord['origin']): Promise<Workspace>;
export declare function updateRecipe(w: Workspace, recipeValue: Recipe): Workspace;
export declare function attachSource(w: Workspace, recipeId: string, hash: string): Workspace;
export declare function createCandidate(w: Workspace, recipeId: string, seed?: string, options?: RenderOptions): Promise<{
    workspace: Workspace;
    candidate: Candidate;
    render: RenderResult;
}>;
export declare function candidateCurrent(w: Workspace, c: Candidate): Promise<boolean>;
export declare function replayCandidate(w: Workspace, c: Candidate): Promise<RenderResult>;
export declare function approveCandidate(w: Workspace, id: string, note: string, listened: boolean): Promise<Workspace>;
export declare function rejectCandidate(w: Workspace, id: string, note?: string): Workspace;
export declare function removeCandidate(w: Workspace, id: string): Workspace;
export declare function setSourceRights(w: Workspace, hash: string, rights: SourceRecord['rights']): Workspace;
export interface ExportManifest {
    schema: 'nw.sound-asset/v1';
    id: string;
    name: string;
    family: string;
    file: string;
    sha256: string;
    encoding: 'pcm_s16le';
    sampleRateHz: 48000;
    channels: 1 | 2;
    frames: number;
    loop: {
        startFrame: number;
        endFrameExclusive: number;
        crossfadeFrames: number;
    } | null;
    engine: string;
    recipe: Recipe;
    recipeHash: string;
    inputHash: string;
    analysis: ReturnType<typeof analyze>;
    review: Candidate['review'];
    sources: SourceRecord[];
    clearanceStatement: string;
}
export declare function exportCandidate(w: Workspace, id: string): Promise<{
    manifest: ExportManifest;
    wav: Uint8Array;
}>;
export declare function verifyAsset(value: unknown, wav: Uint8Array): Promise<ExportManifest>;
/** Bounded material variation. Resolved parameters are stored, never a hidden playback effect. */
export declare function varyRecipe(base: Recipe, seed: string): Recipe;
