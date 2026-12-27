/** Versioned, opt-in creative audio previews; never replaces a user project. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
if (args.length !== 2 || args[0] !== '--out' || !path.isAbsolute(args[1])) {
    console.error('Usage: node scripts/render-creative-study.mjs --out NEW_ABSOLUTE_DIRECTORY');
    process.exit(2);
}
const output = path.resolve(args[1]);
const relative = path.relative(root, output);
if (!relative || (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative))) {
    console.error('Creative study outputs must be outside the source checkout.');
    process.exit(2);
}

// Don't rebuild or create anything if an output already exists.
try {
    await fs.lstat(output);
    console.error('Refusing to reuse or overwrite an existing study directory.');
    process.exit(2);
} catch (error) {
    if (error.code !== 'ENOENT') throw error;
}

const build = spawnSync(process.execPath, [path.join(root, 'scripts/build.mjs')], {
    cwd: root, stdio: 'inherit', timeout: 120000
});
if (build.error || build.status !== 0) {
    console.error('Current source compilation failed; no study directory created.');
    process.exit(build.status || 1);
}

const {
    ENGINE, SAMPLE_RATE, assert, canonical, sha256, fromBase64,
    newWorkspace, validateRecipe, createCandidate, verifyWorkspace, decodeWav, analyze,
    creativeStudyRecipes, CREATIVE_STUDY_ID
} = await import('../dist/core/index.js');
const { safePath, writeNew, createProject } = await import('../dist/adapters/node-store.mjs');
await safePath(path.dirname(output));
await safePath(output, false);

let created = false;
try {
    await fs.mkdir(output); // Never create parents, adopt an output or overwrite.
    created = true;
    const options = creativeStudyRecipes();
    assert(options.length === 4, 'STUDY', 'Expected four source-owned creative concepts.');
    let workspace = newWorkspace('Creative material sound study - UNREVIEWED');
    const originalIds = workspace.project.recipes.map(recipe => recipe.id);
    assert(originalIds.join(',') === 'glass-confirm,metal-strike,air-shift,evening-wind',
        'STUDY', 'Original studio preset baseline unexpectedly changed.');
    const identifiers = new Set(originalIds);
    for (const option of options) {
        validateRecipe(option.recipe);
        assert(!identifiers.has(option.recipe.id), 'STUDY', 'Recipe collides with an existing preset.');
        identifiers.add(option.recipe.id);
        workspace.project.recipes.push(option.recipe);
    }
    workspace.project.selectedRecipeId = options[0].recipe.id;
    workspace.project.revision++;

    const reports = [];
    for (const option of options) {
        const result = await createCandidate(workspace, option.recipe.id);
        workspace = result.workspace;
        const decoded = decodeWav(result.render.wav);
        const encoded = analyze(decoded.samples);
        assert(decoded.sampleRateHz === SAMPLE_RATE && decoded.channels === 1,
            'FORMAT', 'Preview must be a 48 kHz mono PCM WAV.');
        assert(!result.render.analysis.silent && result.render.analysis.clippedSamples === 0 &&
            !encoded.silent && encoded.clippedSamples === 0 && encoded.peak < 1,
            'QUALITY', 'Study preview has silence or clipping.');
        assert(result.candidate.review.status === 'unreviewed' &&
            result.candidate.review.listened === false, 'APPROVAL', 'An experimental sound must not be approved.');
        assert(await sha256(result.render.wav) === result.candidate.wavHash, 'INTEGRITY', 'Rendered bytes mismatch.');
        reports.push({
            id: option.recipe.id,
            family: option.recipe.family,
            concept: option.concept,
            hypothesis: option.hypothesis,
            file: option.recipe.id + '.wav',
            recipe_sha256: result.candidate.recipeHash,
            wav_sha256: result.candidate.wavHash,
            frames: decoded.frames,
            channels: decoded.channels,
            sample_rate_hz: decoded.sampleRateHz,
            peak: encoded.peak,
            rms: encoded.rms,
            clipped_samples: encoded.clippedSamples,
            review: 'UNREVIEWED',
            source_material: 'SYNTHETIC_ONLY',
            product_asset_approval: 'NOT_GRANTED'
        });
    }
    // Replay the exact same four production engine candidates before writing.
    await verifyWorkspace(workspace, true);
    await createProject(path.join(output, 'project'), workspace);
    for (const report of reports) {
        const candidate = workspace.project.candidates.find(c =>
            c.recipeId === report.id && c.wavHash === report.wav_sha256);
        assert(candidate, 'INTEGRITY', 'Missing rendered candidate.');
        const bytes = fromBase64(workspace.blobs[candidate.wavHash]);
        assert(await sha256(bytes) === report.wav_sha256, 'INTEGRITY', 'Retained WAV bytes changed.');
        await writeNew(path.join(output, report.file), bytes);
    }
    const portable = new TextEncoder().encode(canonical(workspace) + '\n');
    await writeNew(path.join(output, 'creative-study.soundproject.json'), portable);
    const manifest = {
        schema: 'nw.sound-design.creative-study-preview/v1',
        study_id: CREATIVE_STUDY_ID,
        engine: ENGINE,
        status: 'TECHNICAL_PREVIEW_NOT_LISTENED_OR_APPROVED',
        original_preset_ids: originalIds,
        portable_project: 'creative-study.soundproject.json',
        portable_sha256: await sha256(portable),
        preview_files: reports,
        asset_export: 'NOT_RUN',
        media_consumer_playback: 'NOT_RUN',
        audio_uploaded: false
    };
    await writeNew(path.join(output, 'preview-index.json'),
        new TextEncoder().encode(JSON.stringify(manifest, null, 2) + '\n'));
    console.log(JSON.stringify({
        status: 'TECHNICAL_PREVIEW_4',
        study_id: CREATIVE_STUDY_ID,
        wavs: reports.length,
        directory: output,
        approval: 'NOT_GRANTED'
    }));
} catch (error) {
    if (created) {
        await fs.writeFile(path.join(output, 'failure.json'), JSON.stringify({
            status: 'INCOMPLETE', detail: error instanceof Error ? error.message : String(error),
            previous_files_preserved: true, approval: 'NOT_GRANTED'
        }, null, 2) + '\n', { flag: 'wx' }).catch(() => {});
    }
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
}
