import test from 'node:test';
import assert from 'node:assert/strict';
import {
    newWorkspace, clone, updateRecipe, createCandidate, approveCandidate,
    exportCandidate, verifyAsset, verifyWorkspace, rightsHash, recipeHash,
    inputHash, encodeWav, decodeWav, analyze, addSource, attachSource, sha256,
} from '../dist/core/index.js';
import { main } from '../dist/cli/main.mjs';

const fixtureNote = 'Automated regression fixture; not owner listening approval.';
function toneWorkspace(gain) {
    const w = newWorkspace('Review regression');
    const recipe = clone(w.project.recipes[0]);
    recipe.masterGain = 1;
    recipe.layers = recipe.layers.slice(0, 1);
    Object.assign(recipe.layers[0], { gain, attackFrames: 0, releaseFrames: 0,
        source: { type: 'sine', frequencyHz: 1000, endFrequencyHz: 1000 } });
    return { workspace: updateRecipe(w, recipe), recipe };
}
async function forgeReview(workspace, candidate) {
    workspace.project.candidates.find(c => c.id === candidate.id).review = {
        status: 'approved', note: fixtureNote, listened: true,
        at: '2026-10-14T00:00:00.000Z', rightsHash: await rightsHash(candidate.recipe, workspace),
    };
    // Portable imports can contain self-attested reviews; export must recheck gates.
    await verifyWorkspace(workspace);
}
test('approval checks the final PCM, not just the floating-point render', async () => {
    const { workspace, recipe } = toneWorkspace(0.000015);
    const made = await createCandidate(workspace, recipe.id);
    assert.equal(made.candidate.analysis.silent, false);
    assert.equal(analyze(decodeWav(made.render.wav).samples).silent, true);
    await assert.rejects(() => approveCandidate(made.workspace, made.candidate.id, fixtureNote, true),
        e => e.code === 'QUALITY');
    assert.equal(made.workspace.project.candidates[0].review.status, 'unreviewed');
});
for (const [name, gain] of [['silent', 0], ['clipped', 2], ['silent after quantization', 0.000015]]) {
    test(`export rejects a self-attested ${name} candidate`, async () => {
        const { workspace, recipe } = toneWorkspace(gain);
        const made = await createCandidate(workspace, recipe.id);
        await forgeReview(made.workspace, made.candidate);
        await assert.rejects(() => exportCandidate(made.workspace, made.candidate.id), e => e.code === 'QUALITY');
        assert.ok(made.workspace.blobs[made.candidate.wavHash], 'retain the original for recovery');
    });
}
test('export rechecks source clearance instead of trusting a matching review digest', async () => {
    let w = await addSource(newWorkspace(), encodeWav([new Float64Array(48000).fill(.01)]),
        'synthetic.wav', { status: 'unknown', note: '' }, 'synthetic-fixture');
    w = attachSource(w, 'metal-strike', w.project.sources[0].hash);
    const made = await createCandidate(w, 'metal-strike');
    await forgeReview(made.workspace, made.candidate);
    await assert.rejects(() => exportCandidate(made.workspace, made.candidate.id), e => e.code === 'RIGHTS');
});
test('independent asset verification refuses consistently described silent PCM', async () => {
    const made = await createCandidate(newWorkspace(), 'glass-confirm');
    const w = await approveCandidate(made.workspace, made.candidate.id, fixtureNote, true);
    const { manifest } = await exportCandidate(w, made.candidate.id);
    manifest.recipe.masterGain = 0;
    const wav = encodeWav([new Float64Array(manifest.frames)]);
    manifest.sha256 = await sha256(wav);
    manifest.recipeHash = await recipeHash(manifest.recipe);
    manifest.inputHash = await inputHash(manifest.recipe, w);
    manifest.analysis = analyze(decodeWav(wav).samples);
    await assert.rejects(() => verifyAsset(manifest, wav), e => e.code === 'QUALITY');
});
test('the CLI does not silently swallow --__proto__', async () => {
    await assert.rejects(() => main(['doctor', '--__proto__', 'ignored']), e => e.code === 'ARGUMENT');
});
test('listening approval requires the boolean true, not a truthy string', async () => {
    const made = await createCandidate(newWorkspace(), 'glass-confirm');
    await assert.rejects(() => approveCandidate(made.workspace, made.candidate.id, fixtureNote, 'false'),
        e => e.code === 'LISTENING_REQUIRED');
});

test('native string errors retain their actionable message', async () => {
    const { errorResult } = await import('../dist/core/index.js');
    assert.match(errorResult('STALE: Workspace changed. Export your copy.').message, /Workspace changed/);
});
test('portable recovery includes draft edits without saving or mutating current state', async () => {
    const { portableBytes } = await import('../dist/ui/portable.js');
    const { parseJson, canonical } = await import('../dist/core/index.js');
    const current = newWorkspace(), before = canonical(current), draft = clone(current.project.recipes[0]);
    draft.masterGain = .4;
    const copy = await verifyWorkspace(parseJson(new TextDecoder().decode(await portableBytes(current, draft, null))));
    assert.equal(copy.project.recipes[0].masterGain, .4);
    assert.equal(canonical(current), before);
});
test('portable recovery preserves the exact failed render instead of the older screen state', async () => {
    const { portableBytes } = await import('../dist/ui/portable.js');
    const { parseJson, canonical } = await import('../dist/core/index.js');
    const current = newWorkspace(), made = await createCandidate(current, 'glass-confirm');
    const copy = await verifyWorkspace(parseJson(new TextDecoder().decode(
        await portableBytes(current, current.project.recipes[0], made.workspace))));
    assert.equal(canonical(copy), canonical(made.workspace));
    assert.equal(current.project.candidates.length, 0);
    assert.ok(copy.blobs[made.candidate.wavHash]);
});
test('failed project replacement exports the new project without mixing in the old draft', async () => {
    const { portableBytes } = await import('../dist/ui/portable.js');
    const { parseJson } = await import('../dist/core/index.js');
    const current = newWorkspace('Old'), pending = newWorkspace('Replacement');
    const draft = clone(current.project.recipes[0]);
    draft.name = 'Unrelated previous edit';
    const copy = await verifyWorkspace(parseJson(new TextDecoder().decode(await portableBytes(current, draft, pending))));
    assert.equal(copy.project.id, pending.project.id);
    assert.equal(copy.project.recipes[0].name, pending.project.recipes[0].name);
});
