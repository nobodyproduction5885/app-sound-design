import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
    creativeStudyRecipes, CREATIVE_STUDY_ID, presets, newWorkspace,
    validateRecipe, createCandidate, verifyWorkspace, render,
    decodeWav, analyze, sha256
} from '../dist/core/index.js';

const proposals = () => creativeStudyRecipes();
const expectedIds = [
    'glass-bead-tap-study3', 'glass-double-tick-study3',
    'metal-anvil-ring-study3', 'metal-latch-clack-study3'
];

test('opt-in study leaves the four shipping default presets, air and wind untouched', () => {
    assert.equal(CREATIVE_STUDY_ID, 'nw.sound-design.material-contrast/2026-10-29');
    const defaults = presets();
    assert.deepEqual(defaults.map(r => r.id), [
        'glass-confirm', 'metal-strike', 'air-shift', 'evening-wind'
    ]);
    const initial = newWorkspace();
    assert.deepEqual(initial.project.recipes.map(r => r.id), defaults.map(r => r.id));
    assert.equal(initial.project.candidates.length, 0);
    assert.deepEqual(proposals().map(option => option.recipe.id), expectedIds);
    for (const p of proposals()) {
        assert.ok(!defaults.some(r => r.id === p.recipe.id));
        validateRecipe(p.recipe);
        assert.equal(p.recipe.seed, '42');
        assert.equal(p.recipe.channels, 1);
        assert.equal(p.recipe.sampleRateHz, 48000);
        assert.equal(p.recipe.loop.enabled, false);
    }
});

test('glass alternatives are percussive and structurally unlike both earlier oscillator-only chirps', () => {
    const [tap, double] = proposals().map(x => x.recipe);
    const original = presets()[0];
    assert.ok(original.layers.every(l => l.source.type === 'sine'));
    assert.ok(tap.layers.some(l => l.source.type === 'noise'));
    assert.ok(tap.layers.filter(l => l.source.type === 'sine').length >= 3);
    assert.ok(double.layers.some(l => l.offsetFrames >= 4800));
    assert.equal(double.layers.filter(l => l.source.type === 'noise').length, 2);
    assert.ok(tap.layers.every(l => l.source.type !== 'sine' ||
        l.source.frequencyHz === l.source.endFrequencyHz));
});

test('metal designs replace the sustained noisy sweep with a short impact and either distinct resonances or a second latch strike', () => {
    const [anvil, latch] = proposals().slice(2).map(x => x.recipe);
    const old = presets()[1];
    const noise = r => r.layers.filter(l => l.source.type === 'noise');
    assert.ok(noise(old).some(l => l.lengthFrames === old.frames));
    assert.ok(noise(anvil).every(l => l.lengthFrames < 1500));
    assert.ok(anvil.layers.filter(l => l.source.type === 'sine').length >= 4);
    assert.ok(latch.layers.some(l => l.offsetFrames >= 4000));
    assert.ok(noise(latch).length >= 2);
    for (const sound of [anvil, latch]) {
        assert.ok(sound.layers.every(l => l.source.type !== 'sine' ||
            l.source.frequencyHz === l.source.endFrequencyHz));
    }
});

test('four proposed sounds deterministically produce distinct, unclipped, nonsilent 48 kHz PCM16 WAV bytes', async () => {
    const known = new Set();
    const base = presets();
    const baseline = {
        ui: await sha256((await render(base[0])).wav),
        impact: await sha256((await render(base[1])).wav)
    };
    for (const { recipe } of proposals()) {
        const one = await render(recipe);
        const again = await render(recipe);
        assert.deepEqual(one.wav, again.wav);
        const hash = await sha256(one.wav);
        assert.ok(!known.has(hash), 'A proposal duplicated another preview.');
        known.add(hash);
        assert.notEqual(hash, baseline[recipe.family], 'A study unexpectedly reproduced the original WAV.');
        const pcm = decodeWav(one.wav);
        const final = analyze(pcm.samples);
        assert.equal(pcm.sampleRateHz, 48000);
        assert.equal(pcm.channels, 1);
        assert.equal(pcm.frames, recipe.frames);
        assert.equal(one.analysis.clippedSamples, 0);
        assert.equal(final.clippedSamples, 0);
        assert.ok(final.peak < 1 && final.rms > .00001);
        assert.equal(final.silent, false);
    }
});

test('opt-in study candidates remain unreviewed, identity-bound and replayable', async () => {
    let workspace = newWorkspace('Disposable creative test only');
    workspace.project.recipes.push(...proposals().map(p => p.recipe));
    for (const id of expectedIds) {
        const result = await createCandidate(workspace, id);
        workspace = result.workspace;
        assert.equal(result.candidate.review.status, 'unreviewed');
        assert.equal(result.candidate.review.listened, false);
        assert.equal(result.candidate.review.at, null);
        assert.equal(result.candidate.review.rightsHash, null);
        assert.ok(workspace.blobs[result.candidate.wavHash]);
    }
    assert.equal(workspace.project.candidates.length, 4);
    await verifyWorkspace(workspace, true);
});

test('creative preview command refuses omitted, relative, existing and checkout-internal output without building', () => {
    const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
    const script = path.join(root, 'scripts/render-creative-study.mjs');
    for (const args of [
        [],
        ['--out', 'relative-dir'],
        ['--out', root],
        ['--out', path.join(root, 'tests', 'must-not-create-study')]
    ]) {
        const p = spawnSync(process.execPath, [script, ...args], {
            cwd: root, encoding: 'utf8', timeout: 10_000
        });
        assert.ifError(p.error);
        assert.equal(p.status, 2, p.stderr || p.stdout);
    }
});
