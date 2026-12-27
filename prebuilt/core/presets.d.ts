import { type Recipe, type Family } from './types.js';
export declare const FAMILY_LABELS: Record<Family, string>;
export declare const FAMILY_NOTES: Record<Family, string>;
export declare function presets(): Recipe[];
export declare function resizeRecipe(recipe: Recipe, frames: number): Recipe;
