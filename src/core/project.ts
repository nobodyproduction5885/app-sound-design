import { ENGINE, LIMITS, assert, type Recipe, type SourceRecord, type Candidate, type Workspace, type RenderOptions, type RenderResult, type DecodedWav, type AudioAnalysis } from './types.js';
import { canonical, clone, sha256, fromBase64, toBase64, uid, hashId } from './bytes.js';
import { validateWorkspace, validateRecipe, validateSource, object, text } from './validation.js';
import { presets } from './presets.js';
import { decodeWav, analyze } from './wav.js';
import { render, randomStream } from './render.js';
export function newWorkspace(title = 'Untitled sound project'): Workspace {
    text(title, 'Project title');
    return { schema: 'nw.sound-workspace/v1', project: { schema: 'nw.sound-project/v1', id: uid('project'), title, revision: 0, selectedRecipeId: 'metal-strike', recipes: presets(), sources: [], candidates: [] }, blobs: {} };
}
export async function recipeHash(recipe: Recipe): Promise<string> { return sha256(canonical(validateRecipe(recipe))); }
export function usedSources(recipe: Recipe, workspace: Workspace): SourceRecord[] {
    const hashes = new Set(recipe.layers.flatMap(l => l.source.type === 'sample' ? [l.source.hash] : []));
    return [...hashes].sort().map(hash => { const source = workspace.project.sources.find(s => s.hash === hash); assert(source, 'SOURCE_MISSING', `Missing recorded-source metadata: ${hash.slice(0, 12)}`); return source; });
}
export async function inputHash(recipe: Recipe, workspace: Workspace): Promise<string> { return sha256(canonical({ engine: ENGINE, recipe, sources: usedSources(recipe, workspace).map(s => ({ hash: s.hash, frames: s.frames, channels: s.channels })) })); }
export async function rightsHash(recipe: Recipe, workspace: Workspace): Promise<string> { return sha256(canonical(usedSources(recipe, workspace).map(s => ({ hash: s.hash, origin: s.origin, rights: s.rights })))); }
export async function verifyWorkspace(value: unknown, replay = false): Promise<Workspace> {
    const w = validateWorkspace(value);
    let total = 0;
    const decoded = new Map<string, {
        frames: number;
        channels: 1 | 2;
    }>();
    for (const [hash, base64] of Object.entries(w.blobs)) {
        const bytes = fromBase64(base64);
        total += bytes.length;
        assert(total <= LIMITS.totalBytes, 'LIMIT', 'Workspace audio exceeds the aggregate limit.');
        assert(await sha256(bytes) === hash, 'INTEGRITY', 'Audio blob hash mismatch.');
        const wav = decodeWav(bytes);
        decoded.set(hash, { frames: wav.frames, channels: wav.channels });
    }
    const expected = new Set([...w.project.sources.map(s => s.hash), ...w.project.candidates.map(c => c.wavHash)]);
    assert(Object.keys(w.blobs).length === expected.size && [...expected].every(h => decoded.has(h)), 'INTEGRITY', 'Missing or unreferenced project audio.');
    for (const s of w.project.sources) {
        const wav = decoded.get(s.hash)!;
        assert(wav.frames === s.frames && wav.channels === s.channels, 'INTEGRITY', 'Source metadata differs from actual WAV.');
    }
    for (const r of w.project.recipes) {
        usedSources(r, w);
    }
    for (const c of w.project.candidates) {
        assert(c.engine === ENGINE, 'ENGINE_MISMATCH', 'This candidate belongs to an unsupported engine.');
        assert(c.recipeHash === await recipeHash(c.recipe) && c.inputHash === await inputHash(c.recipe, w), 'INTEGRITY', 'Candidate recipe/input identity mismatch.');
        const wav = decoded.get(c.wavHash)!;
        assert(wav.frames === c.recipe.frames && wav.channels === c.recipe.channels, 'INTEGRITY', 'Candidate WAV format mismatch.');
        if (replay)
            await replayCandidate(w, c);
    }
    return w;
}
export async function addSource(w: Workspace, bytes: Uint8Array, name: string, rights: SourceRecord['rights'], origin: SourceRecord['origin'] = 'recording'): Promise<Workspace> {
    const decoded = decodeWav(bytes), hash = await sha256(bytes);
    const record: SourceRecord = { hash, name, frames: decoded.frames, channels: decoded.channels, origin, rights };
    validateSource(record);
    if (w.project.sources.some(s => s.hash === hash))
        return w;
    assert(w.project.sources.length < LIMITS.sources, 'LIMIT', 'Source limit reached.');
    const next = clone(w);
    next.project.sources.push(record);
    next.blobs[hash] = toBase64(bytes);
    next.project.revision++;
    validateWorkspace(next);
    return next;
}
export function updateRecipe(w: Workspace, recipeValue: Recipe): Workspace {
    const recipe = clone(validateRecipe(recipeValue)), next = clone(w), index = next.project.recipes.findIndex(r => r.id === recipe.id);
    assert(index >= 0, 'NOT_FOUND', 'Recipe is not in the current project.');
    usedSources(recipe, w);
    if (canonical(recipe) === canonical(next.project.recipes[index]))
        return w;
    next.project.recipes[index] = recipe;
    next.project.selectedRecipeId = recipe.id;
    next.project.revision++;
    return next;
}
export function attachSource(w: Workspace, recipeId: string, hash: string): Workspace {
    const found = w.project.recipes.find(r => r.id === recipeId);
    assert(found, 'NOT_FOUND', 'Recipe not found.');
    const recipe = clone(found);
    const source = w.project.sources.find(s => s.hash === hash);
    assert(source, 'NOT_FOUND', 'Recorded source not found.');
    assert(recipe.layers.length < LIMITS.layers, 'LIMIT', 'Eight layers maximum.');
    const frames = recipe.loop.enabled ? recipe.frames : Math.min(recipe.frames, source.frames);
    assert(!recipe.loop.enabled || source.frames >= recipe.frames + recipe.loop.crossfadeFrames, 'SOURCE_MISSING', 'Looped sample must include the full loop and extra crossfade frames.');
    recipe.layers.push({ id: uid('sample'), name: source.name, source: { type: 'sample', hash, trimStartFrame: 0, reverse: false }, offsetFrames: 0, lengthFrames: frames, gain: .3, pan: 0, attackFrames: recipe.loop.enabled ? 0 : Math.min(48, Math.floor(frames / 4)), releaseFrames: recipe.loop.enabled ? 0 : Math.min(480, Math.floor(frames / 4)), filter: { type: 'none', cutoffHz: 8000, endCutoffHz: 8000 } });
    return updateRecipe(w, recipe);
}
export async function createCandidate(w: Workspace, recipeId: string, seed?: string, options: RenderOptions = {}): Promise<{
    workspace: Workspace;
    candidate: Candidate;
    render: RenderResult;
}> {
    assert(w.project.candidates.length < LIMITS.candidates, 'LIMIT', '32 candidates maximum. Export or remove unneeded candidates before rendering more.');
    const base = w.project.recipes.find(r => r.id === recipeId);
    assert(base, 'NOT_FOUND', 'Recipe not found.');
    const recipe = seed !== undefined && seed !== base.seed ? varyRecipe(base, seed) : clone(base);
    validateRecipe(recipe);
    const decoded = new Map<string, DecodedWav>();
    for (const source of usedSources(recipe, w)) {
        const data = w.blobs[source.hash];
        assert(data, 'SOURCE_MISSING', 'Audio source is missing.');
        const bytes = fromBase64(data);
        assert(await sha256(bytes) === source.hash, 'INTEGRITY', 'Source bytes changed.');
        decoded.set(source.hash, decodeWav(bytes));
    }
    const result = await render(recipe, decoded, options), hash = await sha256(result.wav);
    const candidate: Candidate = { id: uid('candidate'), name: `${recipe.name.slice(0, 145)} · ${recipe.seed}`, recipeId, recipe, recipeHash: await recipeHash(recipe), baseRecipeHash: await recipeHash(base), inputHash: await inputHash(recipe, w), engine: ENGINE, wavHash: hash, createdAt: new Date().toISOString(), analysis: result.analysis, review: { status: 'unreviewed', note: '', at: null, listened: false, rightsHash: null } };
    const next = clone(w);
    next.project.candidates.push(candidate);
    next.project.selectedRecipeId = recipeId;
    next.project.revision++;
    next.blobs[hash] = toBase64(result.wav);
    validateWorkspace(next);
    return { workspace: next, candidate, render: result };
}
export async function candidateCurrent(w: Workspace, c: Candidate): Promise<boolean> {
    const current = w.project.recipes.find(r => r.id === c.recipeId);
    return !!current && c.baseRecipeHash === await recipeHash(current) && c.inputHash === await inputHash(c.recipe, w);
}
/** WAV/recipe/source hashes remain exact. Browser and Node V8 math can differ
 * by tiny fractions of one PCM16 unit in pre-quantization analysis metrics.
 * Only continuous measurements may drift <= 1e-9; integer/boolean format and
 * clipping/silence gates are exact. Exported PCM analysis remains bit-exact.
 */
function assertReplayAnalysis(recorded: AudioAnalysis, reproduced: AudioAnalysis): void {
    for (const key of ['frames', 'sampleRateHz', 'channels', 'durationSeconds', 'clippedSamples', 'silent'] as const)
        assert(recorded[key] === reproduced[key], 'INTEGRITY', `Candidate analysis ${key} differs from a fresh render.`);
    const tolerance = 1e-9;
    for (const key of ['peak', 'rms', 'dcOffset', 'peakDbfs', 'rmsDbfs', 'loopBoundaryJump', 'nearbyMaxStep'] as const) {
        const a = recorded[key], b = reproduced[key];
        const drift = typeof a === 'number' && typeof b === 'number' && Number.isFinite(a) && Number.isFinite(b)
            ? Math.abs(a - b) : a === null && b === null ? 0 : Infinity;
        assert(drift <= tolerance, 'INTEGRITY', `Candidate analysis ${key} differs beyond the cross-runtime precision allowance (absolute drift: ${drift}).`);
    }
}
export async function replayCandidate(w: Workspace, c: Candidate): Promise<RenderResult> {
    assert(c.engine === ENGINE, 'ENGINE_MISMATCH', 'Unsupported candidate engine.');
    const sources = new Map<string, DecodedWav>();
    for (const s of usedSources(c.recipe, w)) {
        const data = w.blobs[s.hash];
        assert(data, 'SOURCE_MISSING', 'Source audio missing.');
        const b = fromBase64(data);
        assert(await sha256(b) === s.hash, 'INTEGRITY', 'Changed source audio.');
        sources.set(s.hash, decodeWav(b));
    }
    const result = await render(c.recipe, sources);
    assert(await sha256(result.wav) === c.wavHash, 'REPLAY_MISMATCH', 'The candidate does not reproduce on this engine/runtime. Retain it and render a new candidate; do not transfer approval.');
    assertReplayAnalysis(c.analysis, result.analysis);
    return result;
}
/** Technical gates must be repeated at export: imported reviews are attestations, not authority. */
function assertProductionQuality(rendered: ReturnType<typeof analyze>, encoded: ReturnType<typeof analyze>): void {
    assert(!rendered.silent && rendered.clippedSamples === 0 && !encoded.silent,
        'QUALITY', 'Silent or clipped audio cannot be approved or exported. Check both render gain and final PCM precision.');
}
function assertSourceClearance(sources: SourceRecord[]): void {
    for (const source of sources)
        assert(source.rights.status === 'owned' ||
            (source.rights.status === 'licensed' && source.rights.note.trim()),
        'RIGHTS', 'Every recorded layer needs owned or documented licensed source clearance.');
}
export async function approveCandidate(w: Workspace, id: string, note: string, listened: boolean): Promise<Workspace> {
    validateWorkspace(w);
    assert(listened === true, 'LISTENING_REQUIRED', 'Confirm that you listened to this exact candidate. Automated validation cannot approve sound quality.');
    text(note, 'Review note', 1000, true);
    const c = w.project.candidates.find(c => c.id === id);
    assert(c, 'NOT_FOUND', 'Candidate not found.');
    assert(await candidateCurrent(w, c), 'STALE', 'Recipe changed. Render a new candidate before approval.');
    const replay = await replayCandidate(w, c);
    assertProductionQuality(replay.analysis, analyze(decodeWav(replay.wav).samples));
    assertSourceClearance(usedSources(c.recipe, w));
    const next = clone(w), target = next.project.candidates.find(c => c.id === id)!;
    target.review = { status: 'approved', note, at: new Date().toISOString(), listened: true, rightsHash: await rightsHash(c.recipe, w) };
    next.project.revision++;
    return next;
}
export function rejectCandidate(w: Workspace, id: string, note = ''): Workspace {
    text(note, 'Review note', 1000, true);
    const next = clone(w), c = next.project.candidates.find(c => c.id === id);
    assert(c, 'NOT_FOUND', 'Candidate not found.');
    c.review = { status: 'rejected', note, at: new Date().toISOString(), listened: false, rightsHash: null };
    next.project.revision++;
    return next;
}
export function removeCandidate(w: Workspace, id: string): Workspace {
    const next = clone(w), c = next.project.candidates.find(c => c.id === id);
    assert(c, 'NOT_FOUND', 'Candidate not found.');
    assert(c.review.status !== 'approved', 'APPROVED', 'Reject an approved candidate before removing it.');
    next.project.candidates = next.project.candidates.filter(c => c.id !== id);
    if (!next.project.sources.some(s => s.hash === c.wavHash) && !next.project.candidates.some(s => s.wavHash === c.wavHash))
        delete next.blobs[c.wavHash];
    next.project.revision++;
    return next;
}
export function setSourceRights(w: Workspace, hash: string, rights: SourceRecord['rights']): Workspace {
    const next = clone(w), source = next.project.sources.find(s => s.hash === hash);
    assert(source, 'NOT_FOUND', 'Source not found.');
    source.rights = rights;
    validateSource(source);
    for (const c of next.project.candidates)
        if (c.recipe.layers.some(l => l.source.type === 'sample' && l.source.hash === hash))
            c.review = { status: 'unreviewed', note: 'Source clearance changed; review again.', at: null, listened: false, rightsHash: null };
    next.project.revision++;
    return next;
}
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
export async function exportCandidate(w: Workspace, id: string): Promise<{
    manifest: ExportManifest;
    wav: Uint8Array;
}> {
    validateWorkspace(w);
    const c = w.project.candidates.find(c => c.id === id);
    assert(c, 'NOT_FOUND', 'Candidate not found.');
    assert(c.review.status === 'approved' && await candidateCurrent(w, c), 'APPROVAL', 'Export requires an approved candidate for the current recipe revision.');
    assert(c.review.rightsHash === await rightsHash(c.recipe, w), 'RIGHTS', 'Source clearance changed after approval.');
    assertSourceClearance(usedSources(c.recipe, w));
    const replay = await replayCandidate(w, c);
    const data = w.blobs[c.wavHash];
    assert(data, 'SOURCE_MISSING', 'Candidate audio is missing.');
    const wav = fromBase64(data);
    assert(await sha256(wav) === c.wavHash, 'INTEGRITY', 'Approved audio bytes changed.');
    const encodedAnalysis = analyze(decodeWav(wav).samples);
    assertProductionQuality(replay.analysis, encodedAnalysis);
    const manifest: ExportManifest = { schema: 'nw.sound-asset/v1', id: c.id, name: c.name, family: c.recipe.family, file: `${c.recipeId}-${c.recipe.seed}.wav`, sha256: c.wavHash, encoding: 'pcm_s16le', sampleRateHz: 48000, channels: c.recipe.channels, frames: c.recipe.frames, loop: c.recipe.loop.enabled ? { startFrame: 0, endFrameExclusive: c.recipe.frames, crossfadeFrames: c.recipe.loop.crossfadeFrames } : null, engine: c.engine, recipe: clone(c.recipe), recipeHash: c.recipeHash, inputHash: c.inputHash, analysis: encodedAnalysis, review: clone(c.review), sources: clone(usedSources(c.recipe, w)), clearanceStatement: 'Rights and listening are user attestations, not a legal clearance or cryptographic signature.' };
    return { manifest, wav };
}
export async function verifyAsset(value: unknown, wav: Uint8Array): Promise<ExportManifest> {
    const m = object(value, ['schema', 'id', 'name', 'family', 'file', 'sha256', 'encoding', 'sampleRateHz', 'channels', 'frames', 'loop', 'engine', 'recipe', 'recipeHash', 'inputHash', 'analysis', 'review', 'sources', 'clearanceStatement'], 'Export manifest');
    assert(m.schema === 'nw.sound-asset/v1' && m.encoding === 'pcm_s16le' && hashId(m.sha256) && typeof m.file === 'string' && /^[a-z0-9][a-z0-9-]{0,100}\.wav$/.test(m.file), 'SCHEMA', 'Invalid exported asset format or filename.');
    text(m.id, 'Asset ID');
    text(m.name, 'Asset name');
    assert(m.engine === ENGINE && hashId(m.inputHash), 'SCHEMA', 'Unsupported export engine or input hash.');
    const review = object(m.review, ['status', 'note', 'at', 'listened', 'rightsHash'], 'Asset review');
    assert(review.status === 'approved' && review.listened === true && hashId(review.rightsHash) && typeof review.at === 'string' && Number.isFinite(Date.parse(review.at)), 'APPROVAL', 'Export needs an explicit approval attestation.');
    text(review.note, 'Review note', 1000, true);
    const recipe = validateRecipe(m.recipe);
    assert(m.family === recipe.family && m.channels === recipe.channels, 'SCHEMA', 'Export family or channel mismatch.');
    assert(m.recipeHash === await recipeHash(recipe) && m.sha256 === await sha256(wav), 'INTEGRITY', 'Asset/recipe hash mismatch.');
    const decoded = decodeWav(wav);
    assert(m.sampleRateHz === 48000 && m.channels === decoded.channels && m.frames === decoded.frames && recipe.frames === decoded.frames, 'INTEGRITY', 'Export metadata differs from WAV.');
    const measured = analyze(decoded.samples);
    assert(canonical(measured) === canonical(m.analysis), 'INTEGRITY', 'Export measurements differ from WAV.');
    assert(!measured.silent, 'QUALITY', 'Exported PCM is silent. A review field cannot override audio validation.');
    const expectedLoop = recipe.loop.enabled ? { startFrame: 0, endFrameExclusive: recipe.frames, crossfadeFrames: recipe.loop.crossfadeFrames } : null;
    assert(canonical(expectedLoop) === canonical(m.loop), 'INTEGRITY', 'Loop metadata mismatch.');
    assert(Array.isArray(m.sources) && m.sources.length <= LIMITS.sources, 'SCHEMA', 'Invalid source inventory.');
    m.sources.forEach(validateSource);
    assert(new Set(m.sources.map(s => (s as SourceRecord).hash)).size === m.sources.length, 'INTEGRITY', 'Duplicate source records.');
    const stub = newWorkspace();
    stub.project.sources = m.sources as SourceRecord[];
    const used = usedSources(recipe, stub);
    assert(used.length === m.sources.length, 'INTEGRITY', 'Unreferenced export sources.');
    assert(m.inputHash === await inputHash(recipe, stub) && review.rightsHash === await rightsHash(recipe, stub), 'INTEGRITY', 'Export source/rights digest mismatch.');
    assertSourceClearance(used);
    return value as ExportManifest;
}
/** Bounded material variation. Resolved parameters are stored, never a hidden playback effect. */
export function varyRecipe(base: Recipe, seed: string): Recipe {
    const r = clone(base);
    r.seed = seed;
    validateRecipe(r);
    for (const l of r.layers) {
        const rng = randomStream(Number(seed), 'variation/' + l.id);
        const pitch = .94 + rng() * .12;
        if (l.source.type === 'sine') {
            l.source.frequencyHz = Math.min(18000, Math.max(20, Math.round(l.source.frequencyHz * pitch)));
            l.source.endFrequencyHz = Math.min(18000, Math.max(20, Math.round(l.source.endFrequencyHz * pitch)));
        }
        l.gain = Math.min(2, Math.round(l.gain * (.88 + rng() * .24) * 100000) / 100000);
        if (l.filter.type !== 'none') {
            const factor = .88 + rng() * .24;
            l.filter.cutoffHz = Math.max(20, Math.min(20000, Math.round(l.filter.cutoffHz * factor)));
            l.filter.endCutoffHz = Math.max(20, Math.min(20000, Math.round(l.filter.endCutoffHz * factor)));
        }
    }
    return validateRecipe(r);
}
