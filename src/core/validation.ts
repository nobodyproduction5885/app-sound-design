import { LIMITS, SAMPLE_RATE, assert, type Recipe, type SourceRecord, type SoundProject, type Workspace } from './types.js';
import { hashId, identifier } from './bytes.js';
export function object(value: unknown, keys: string[], where: string): Record<string, unknown> {
    assert(value && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype, 'SCHEMA', `${where}: expected object.`);
    const rec = value as Record<string, unknown>;
    assert(Object.keys(rec).every(k => keys.includes(k)) && keys.every(k => Object.hasOwn(rec, k)), 'SCHEMA', `${where}: missing or unknown field.`);
    return rec;
}
export function number(value: unknown, min: number, max: number, name: string, integer = false): asserts value is number {
    assert(typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max && (!integer || Number.isSafeInteger(value)), 'SCHEMA', `${name} must be ${integer ? 'an integer ' : ''}between ${min} and ${max}.`);
}
export function text(value: unknown, name: string, max = 160, empty = false): asserts value is string {
    assert(typeof value === 'string' && (empty || value.trim().length > 0) && value.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value), 'SCHEMA', `${name}: invalid text.`);
}
function bool(value: unknown, name: string) { assert(typeof value === 'boolean', 'SCHEMA', `${name}: expected boolean.`); }
function array(value: unknown, max: number, name: string): asserts value is unknown[] { assert(Array.isArray(value) && value.length <= max, 'LIMIT', `${name}: too many entries or not an array.`); }
export function validateRecipe(value: unknown): Recipe {
    const r = object(value, ['schema', 'id', 'name', 'family', 'seed', 'sampleRateHz', 'channels', 'frames', 'masterGain', 'loop', 'layers'], 'Recipe');
    assert(r.schema === 'nw.sound-recipe/v1' && identifier(r.id), 'SCHEMA', 'Unsupported recipe schema or ID.');
    text(r.name, 'Recipe name');
    assert(['ui', 'impact', 'whoosh', 'ambience'].includes(r.family as string), 'SCHEMA', 'Unknown sound family.');
    assert(typeof r.seed === 'string' && /^(0|[1-9]\d{0,9})$/.test(r.seed) && Number(r.seed) <= 4294967295, 'SCHEMA', 'Seed must be a decimal uint32 string.');
    assert(r.sampleRateHz === SAMPLE_RATE && [1, 2].includes(r.channels as number), 'FORMAT', 'Only 48 kHz mono/stereo is supported.');
    const loop = object(r.loop, ['enabled', 'crossfadeFrames'], 'Loop');
    bool(loop.enabled, 'Loop enabled');
    number(r.frames, 48, loop.enabled ? LIMITS.loopFrames : LIMITS.oneShotFrames, 'Duration frames', true);
    number(loop.crossfadeFrames, 0, Math.floor(r.frames / 4), 'Crossfade frames', true);
    assert(loop.enabled ? loop.crossfadeFrames >= 2 : loop.crossfadeFrames === 0, 'SCHEMA', 'Loop needs a crossfade; a one-shot must not have one.');
    number(r.masterGain, 0, 2, 'Master gain');
    array(r.layers, LIMITS.layers, 'Layers');
    assert(r.layers.length > 0, 'SCHEMA', 'At least one layer is required.');
    const ids = new Set<string>();
    for (const raw of r.layers) {
        const l = object(raw, ['id', 'name', 'source', 'offsetFrames', 'lengthFrames', 'gain', 'pan', 'attackFrames', 'releaseFrames', 'filter'], 'Layer');
        assert(identifier(l.id) && !ids.has(l.id), 'SCHEMA', 'Invalid or duplicate layer ID.');
        ids.add(l.id);
        text(l.name, 'Layer name');
        number(l.offsetFrames, 0, r.frames - 1, 'Layer offset', true);
        number(l.lengthFrames, 1, r.frames, 'Layer frames', true);
        assert(l.offsetFrames + l.lengthFrames <= r.frames, 'SCHEMA', 'Layer exceeds recipe length.');
        number(l.gain, 0, 2, 'Layer gain');
        number(l.pan, -1, 1, 'Pan');
        number(l.attackFrames, 0, l.lengthFrames, 'Attack', true);
        number(l.releaseFrames, 0, l.lengthFrames, 'Release', true);
        assert(l.attackFrames + l.releaseFrames <= l.lengthFrames, 'SCHEMA', 'Attack plus release exceeds layer length.');
        const f = object(l.filter, ['type', 'cutoffHz', 'endCutoffHz'], 'Filter');
        assert(['none', 'lowpass', 'highpass'].includes(f.type as string), 'SCHEMA', 'Unsupported filter.');
        number(f.cutoffHz, 20, 20000, 'Filter cutoff');
        number(f.endCutoffHz, 20, 20000, 'Filter end cutoff');
        const s = l.source as Record<string, unknown>;
        assert(s && typeof s === 'object', 'SCHEMA', 'Layer source required.');
        if (s.type === 'sine') {
            object(s, ['type', 'frequencyHz', 'endFrequencyHz'], 'Oscillator');
            number(s.frequencyHz, 20, 18000, 'Frequency');
            number(s.endFrequencyHz, 20, 18000, 'End frequency');
        }
        else if (s.type === 'noise') {
            object(s, ['type', 'color'], 'Noise');
            assert(['white', 'pink', 'brown'].includes(s.color as string), 'SCHEMA', 'Unsupported noise color.');
        }
        else {
            object(s, ['type', 'hash', 'trimStartFrame', 'reverse'], 'Sample');
            assert(s.type === 'sample' && hashId(s.hash), 'SCHEMA', 'Sample must reference a SHA-256 blob.');
            number(s.trimStartFrame, 0, LIMITS.loopFrames, 'Sample trim', true);
            bool(s.reverse, 'Reverse');
        }
        // A continuous loop layer is explicitly extended for crossfade rendering.
        if (loop.enabled)
            assert(l.offsetFrames === 0 && l.lengthFrames === r.frames && l.attackFrames === 0 && l.releaseFrames === 0, 'SCHEMA', 'Loop layers must span the full loop with zero attack/release.');
    }
    return value as Recipe;
}
export function validateSource(value: unknown): SourceRecord {
    const s = object(value, ['hash', 'name', 'frames', 'channels', 'origin', 'rights'], 'Source');
    assert(hashId(s.hash), 'SCHEMA', 'Bad source hash.');
    text(s.name, 'Source name');
    number(s.frames, 1, LIMITS.loopFrames + SAMPLE_RATE * 15, 'Source frames', true);
    assert([1, 2].includes(s.channels as number) && ['recording', 'synthetic-fixture'].includes(s.origin as string), 'SCHEMA', 'Unsupported source channels/origin.');
    const rights = object(s.rights, ['status', 'note'], 'Source rights');
    assert(['owned', 'licensed', 'unknown'].includes(rights.status as string), 'SCHEMA', 'Unsupported rights status.');
    text(rights.note, 'Rights note', 1000, true);
    return value as SourceRecord;
}
export function validateProject(value: unknown): SoundProject {
    const p = object(value, ['schema', 'id', 'title', 'revision', 'selectedRecipeId', 'recipes', 'sources', 'candidates'], 'Project');
    assert(p.schema === 'nw.sound-project/v1' && identifier(p.id), 'SCHEMA', 'Unsupported project schema or ID.');
    text(p.title, 'Project title');
    number(p.revision, 0, Number.MAX_SAFE_INTEGER, 'Revision', true);
    array(p.recipes, LIMITS.recipes, 'Recipes');
    array(p.sources, LIMITS.sources, 'Sources');
    array(p.candidates, LIMITS.candidates, 'Candidates');
    const ids = p.recipes.map(r => validateRecipe(r).id);
    assert(new Set(ids).size === ids.length && ids.includes(p.selectedRecipeId as string), 'SCHEMA', 'Duplicate recipes or selected recipe not present.');
    const sources = p.sources.map(validateSource);
    assert(new Set(sources.map(s => s.hash)).size === sources.length, 'SCHEMA', 'Duplicate source hashes.');
    const candidateIds = new Set<string>();
    for (const raw of p.candidates) {
        const c = object(raw, ['id', 'name', 'recipeId', 'recipe', 'recipeHash', 'baseRecipeHash', 'inputHash', 'engine', 'wavHash', 'createdAt', 'analysis', 'review'], 'Candidate');
        assert(identifier(c.id) && !candidateIds.has(c.id), 'SCHEMA', 'Invalid or duplicate candidate ID.');
        candidateIds.add(c.id);
        text(c.name, 'Candidate name');
        const recipe = validateRecipe(c.recipe);
        assert(c.recipeId === recipe.id && ids.includes(c.recipeId as string), 'SCHEMA', 'Unknown candidate recipe.');
        assert(hashId(c.recipeHash) && hashId(c.baseRecipeHash) && hashId(c.inputHash) && hashId(c.wavHash), 'SCHEMA', 'Invalid candidate hash.');
        text(c.engine, 'Engine');
        assert(typeof c.createdAt === 'string' && Number.isFinite(Date.parse(c.createdAt)), 'SCHEMA', 'Invalid creation time.');
        const a = object(c.analysis, ['frames', 'sampleRateHz', 'channels', 'durationSeconds', 'peak', 'rms', 'dcOffset', 'clippedSamples', 'peakDbfs', 'rmsDbfs', 'silent', 'loopBoundaryJump', 'nearbyMaxStep'], 'Analysis');
        assert(a.frames === recipe.frames && a.channels === recipe.channels && a.sampleRateHz === SAMPLE_RATE && a.durationSeconds === recipe.frames / SAMPLE_RATE, 'SCHEMA', 'Analysis format mismatch.');
        for (const k of ['peak', 'rms', 'loopBoundaryJump', 'nearbyMaxStep'])
            number(a[k], 0, 1000, `Analysis ${k}`);
        number(a.dcOffset, -1000, 1000, 'DC offset');
        number(a.clippedSamples, 0, recipe.frames * recipe.channels, 'Clipped count', true);
        bool(a.silent, 'Silent');
        for (const k of ['peakDbfs', 'rmsDbfs'])
            if (a[k] !== null)
                number(a[k], -1000, 1000, k);
        const review = object(c.review, ['status', 'note', 'at', 'listened', 'rightsHash'], 'Review');
        assert(['unreviewed', 'approved', 'rejected'].includes(review.status as string), 'SCHEMA', 'Unknown review status.');
        text(review.note, 'Review note', 1000, true);
        bool(review.listened, 'Listened');
        assert(review.at === null || (typeof review.at === 'string' && Number.isFinite(Date.parse(review.at))), 'SCHEMA', 'Bad review time.');
        assert(review.rightsHash === null || hashId(review.rightsHash), 'SCHEMA', 'Bad rights digest.');
        if (review.status === 'approved')
            assert(review.listened === true && review.at !== null && hashId(review.rightsHash), 'SCHEMA', 'Approval needs a listening attestation and time.');
    }
    return value as SoundProject;
}
export function validateWorkspace(value: unknown): Workspace {
    const w = object(value, ['schema', 'project', 'blobs'], 'Workspace');
    assert(w.schema === 'nw.sound-workspace/v1', 'SCHEMA', 'Unsupported workspace schema.');
    validateProject(w.project);
    assert(w.blobs && typeof w.blobs === 'object' && !Array.isArray(w.blobs) && Object.getPrototypeOf(w.blobs) === Object.prototype, 'SCHEMA', 'Expected audio blob map.');
    const entries = Object.entries(w.blobs as Record<string, unknown>);
    assert(entries.length <= LIMITS.sources + LIMITS.candidates, 'LIMIT', 'Too many audio blobs.');
    let encoded = 0;
    for (const [key, data] of entries) {
        assert(hashId(key) && typeof data === 'string', 'BLOB', 'Invalid audio blob reference.');
        encoded += data.length;
    }
    assert(encoded <= Math.ceil(LIMITS.totalBytes / 3) * 4, 'LIMIT', 'Workspace audio exceeds 64 MiB.');
    return value as Workspace;
}
