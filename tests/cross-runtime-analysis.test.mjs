import test from 'node:test';
import assert from 'node:assert/strict';
import {
    newWorkspace, createCandidate, verifyWorkspace, approveCandidate,
    exportCandidate, verifyAsset, clone, sha256, fromBase64,
} from '../dist/core/index.js';

const continuous = ['peak', 'rms', 'dcOffset', 'peakDbfs', 'rmsDbfs', 'loopBoundaryJump', 'nearbyMaxStep'];
const reviewNote = 'Automated cross-runtime regression fixture, not human listening.';

test('sub-nanounit browser/Node analysis drift retains bit-exact PCM replay and technical approval gates', async () => {
    const made = await createCandidate(newWorkspace('Replay drift'), 'metal-strike');
    const workspace = clone(made.workspace);
    const candidate = workspace.project.candidates[0];
    const originalHash = candidate.wavHash;
    for (const field of continuous) {
        assert.equal(typeof candidate.analysis[field], 'number', field);
        candidate.analysis[field] += 5e-11;
    }
    const verified = await verifyWorkspace(workspace, true);
    assert.equal(await sha256(fromBase64(verified.blobs[originalHash])), originalHash);
    const approved = await approveCandidate(verified, candidate.id, reviewNote, true);
    const exported = await exportCandidate(approved, candidate.id);
    assert.equal(await sha256(exported.wav), originalHash);
    await verifyAsset(exported.manifest, exported.wav);
    assert.equal(approved.project.candidates[0].review.status, 'approved');
});

test('forged continuous analysis beyond one-billionth remains an integrity violation', async () => {
    const made = await createCandidate(newWorkspace('Tamper drift'), 'glass-confirm');
    for (const field of continuous) {
        const workspace = clone(made.workspace);
        workspace.project.candidates[0].analysis[field] += 2e-8;
        await assert.rejects(() => verifyWorkspace(workspace, true), e =>
            e.code === 'INTEGRITY' && e.message.includes(field), field);
    }
});

test('discrete clipping and silent metadata still require exact replay equality', async () => {
    const made = await createCandidate(newWorkspace(), 'glass-confirm');
    for (const [field, value] of [['clippedSamples', 1], ['silent', true]]) {
        const workspace = clone(made.workspace);
        workspace.project.candidates[0].analysis[field] = value;
        await assert.rejects(() => verifyWorkspace(workspace, true), e =>
            e.code === 'INTEGRITY' && e.message.includes(field), field);
    }
});

test('approved output manifest PCM measurements still require exact integrity', async () => {
    const made = await createCandidate(newWorkspace(), 'glass-confirm');
    const approved = await approveCandidate(made.workspace, made.candidate.id, reviewNote, true);
    const { manifest, wav } = await exportCandidate(approved, made.candidate.id);
    const forged = clone(manifest);
    forged.analysis.rms += 5e-11;
    await assert.rejects(() => verifyAsset(forged, wav), e => e.code === 'INTEGRITY');
});
