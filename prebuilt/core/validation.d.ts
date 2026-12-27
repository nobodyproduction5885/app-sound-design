import { type Recipe, type SourceRecord, type SoundProject, type Workspace } from './types.js';
export declare function object(value: unknown, keys: string[], where: string): Record<string, unknown>;
export declare function number(value: unknown, min: number, max: number, name: string, integer?: boolean): asserts value is number;
export declare function text(value: unknown, name: string, max?: number, empty?: boolean): asserts value is string;
export declare function validateRecipe(value: unknown): Recipe;
export declare function validateSource(value: unknown): SourceRecord;
export declare function validateProject(value: unknown): SoundProject;
export declare function validateWorkspace(value: unknown): Workspace;
