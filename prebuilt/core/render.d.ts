import { ENGINE, type Recipe, type DecodedWav, type RenderOptions, type RenderResult } from './types.js';
export { ENGINE };
/** Mulberry32 with FNV-1a stream separation. Not a cryptographic generator. */
export declare function randomStream(seed: number, key: string): () => number;
export declare function render(recipeValue: Recipe, sources?: Map<string, DecodedWav>, options?: RenderOptions): Promise<RenderResult>;
