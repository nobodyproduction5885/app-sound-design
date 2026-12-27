#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { ENGINE, LIMITS, SoundError, assert, parseJson, canonical, newWorkspace, verifyWorkspace, validateProject, validateRecipe, updateRecipe, addSource, attachSource, setSourceRights, approveCandidate, rejectCandidate, removeCandidate, exportCandidate, verifyAsset, fromBase64, sha256, decodeWav, analyze, errorResult } from '../core/index.js';
import { safePath, boundedRead, readJson, writeNew, loadProject, withProjectLock, saveProject, createProject, exportDirectory } from '../adapters/node-store.mjs';
const HELP = `Sound Design 0.1.0-alpha.1 — local, finite sound production\n
  doctor
  schema --kind recipe|project|asset|workspace
  project init --path ABS --name NAME
  project import --file ABS.soundproject.json --path NEW_ABS
  project pack --project ABS --out NEW_ABS.soundproject.json
  project verify --project ABS [--replay]
  project history --project ABS
  project recover --project ABS --revision SHA256 --confirm
  recipe list --project ABS
  recipe write --project ABS --id ID --out NEW_ABS.json
  recipe validate --file ABS.json
  recipe apply --project ABS --file ABS.json
  source import --project ABS --file ABS.wav --rights owned|licensed|unknown [--note TEXT] [--origin recording|synthetic-fixture]
  source attach --project ABS --recipe ID --hash SHA256
  source rights --project ABS --hash SHA256 --rights STATUS --note TEXT
  render --project ABS --recipe ID [--seed UINT32] [--count 1..8] [--progress]
  candidate list --project ABS
  candidate write --project ABS --id ID --out NEW_ABS.wav
  candidate reject|remove --project ABS --id ID [--note TEXT]
  asset approve --project ABS --id ID --confirm-listened [--note TEXT]
  asset export --project ABS --id ID --out NEW_ABS_DIRECTORY
  asset verify --manifest ABS/manifest.json
  wav inspect --file ABS.wav\n
All paths must be absolute. Files are not overwritten. Exit: 0 success, 2 invalid/input,
3 unmet gate, 4 integrity/stale, 5 I/O/unknown, 130 cancelled. Stdout is final JSON;
optional progress goes to stderr. No sound is automatically approved or played.`;
function parseArgs(args) {
    const positional = [], flags = Object.create(null);
    const booleans = new Set(['replay', 'confirm-listened', 'confirm', 'progress']);
    for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (a.startsWith('--')) {
            const key = a.slice(2);
            assert(key && !Object.hasOwn(flags, key), 'ARGUMENT', 'Duplicate or empty option.');
            if (booleans.has(key))
                flags[key] = true;
            else {
                const v = args[++i];
                assert(v !== undefined && !v.startsWith('--'), 'ARGUMENT', `Missing value for --${key}.`);
                flags[key] = v;
            }
        }
        else
            positional.push(a);
    }
    return { positional, flags };
}
function requireFlag(flags, name) { assert(typeof flags[name] === 'string' && flags[name].length, 'ARGUMENT', `--${name} is required.`); return flags[name]; }
function allowed(flags, names) { assert(Object.keys(flags).every(x => names.includes(x)), 'ARGUMENT', 'Unknown option for this command.'); }
async function renderWorker(workspace, recipeId, seed, progress) {
    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL('../workers/node.mjs', import.meta.url), { workerData: { workspace, recipeId, seed } });
        let finished = false, cancelled = false;
        const timer = setTimeout(() => { cancelled = true; worker.terminate(); reject(new SoundError('LIMIT', 'Render exceeded the 120-second wall-clock budget.')); }, 120000);
        const interrupt = () => { cancelled = true; worker.postMessage('cancel'); };
        process.once('SIGINT', interrupt);
        const cleanup = () => { clearTimeout(timer); process.removeListener('SIGINT', interrupt); };
        worker.on('message', m => {
            if (m.type === 'progress') {
                if (progress)
                    process.stderr.write(JSON.stringify({ progress: m.value }) + '\n');
            }
            else if (m.type === 'complete') {
                finished = true;
                cleanup();
                resolve(m);
            }
            else if (m.type === 'error') {
                finished = true;
                cleanup();
                reject(new SoundError(m.error.code, m.error.message));
            }
        });
        worker.on('error', e => { cleanup(); reject(e); });
        worker.on('exit', code => { cleanup(); if (!finished)
            reject(new SoundError(cancelled ? 'CANCELLED' : 'WORKER', `Render worker exited (${code}). No new project revision was committed.`)); });
    });
}
export async function main(argv) {
    if (!argv.length || ['help', '--help', '-h'].includes(argv[0]))
        return { help: HELP };
    const { positional, flags } = parseArgs(argv);
    let [group, action] = positional;
    assert(positional.length <= (group === 'render' || group === 'doctor' || group === 'schema' ? 1 : 2), 'ARGUMENT', 'Unexpected positional arguments.');
    if (group === 'doctor') {
        allowed(flags, []);
        return { engine: ENGINE, node: process.version, platform: process.platform, webcrypto: !!globalThis.crypto?.subtle, network: 'none', sampleRateHz: 48000, format: 'PCM16 mono/stereo', limits: LIMITS, windowsNative: process.platform === 'win32' ? 'requires separate installed acceptance' : 'NOT_RUN — non-Windows host' };
    }
    if (group === 'schema') {
        allowed(flags, ['kind']);
        const kind = requireFlag(flags, 'kind');
        assert(['recipe', 'project', 'asset', 'workspace'].includes(kind), 'ARGUMENT', 'Unknown schema.');
        return readJson(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../schemas', `${kind}.schema.json`));
    }
    if (group === 'wav' && action === 'inspect') {
        allowed(flags, ['file']);
        const bytes = await boundedRead(requireFlag(flags, 'file'), LIMITS.sourceBytes);
        return { sha256: await sha256(bytes), ...analyze(decodeWav(bytes).samples) };
    }
    if (group === 'recipe' && action === 'validate') {
        allowed(flags, ['file']);
        return { recipe: validateRecipe(await readJson(requireFlag(flags, 'file'))) };
    }
    if (group === 'asset' && action === 'verify') {
        allowed(flags, ['manifest']);
        const file = requireFlag(flags, 'manifest'), manifest = await readJson(file);
        assert(typeof manifest.file === 'string' && /^[a-z0-9][a-z0-9-]{0,100}\.wav$/.test(manifest.file), 'PATH', 'Unsafe manifest filename.');
        const wav = await boundedRead(path.join(path.dirname(file), manifest.file), LIMITS.sourceBytes);
        return { verified: await verifyAsset(manifest, wav), scope: 'File/metadata consistency, not signature, rights or artistic authenticity.' };
    }
    if (group === 'project' && (action === 'init' || action === 'import')) {
        allowed(flags, action === 'init' ? ['path', 'name'] : ['path', 'file']);
        const w = action === 'init' ? newWorkspace(flags.name || 'Sound project') : await verifyWorkspace(await readJson(requireFlag(flags, 'file')));
        return { project: await createProject(requireFlag(flags, 'path'), w), revision: w.project.revision };
    }
    const directory = requireFlag(flags, 'project');
    await safePath(directory);
    const readCommands = new Set(['project:verify', 'project:pack', 'project:history', 'recipe:list', 'recipe:write', 'candidate:list', 'candidate:write']);
    const command = group === 'render' ? 'render' : `${group}:${action}`;
    if (readCommands.has(command)) {
        const rules = { 'project:verify': ['project', 'replay'], 'project:pack': ['project', 'out'], 'project:history': ['project'], 'recipe:list': ['project'], 'recipe:write': ['project', 'id', 'out'], 'candidate:list': ['project'], 'candidate:write': ['project', 'id', 'out'], 'asset:export': ['project', 'id', 'out'] };
        allowed(flags, rules[command]);
        if (command === 'project:history') {
            const root = await safePath(path.join(directory, 'revisions'));
            return { revisions: (await fs.readdir(root)).filter(x => /^[a-f0-9]{64}\.json$/.test(x)).sort() };
        }
        const { workspace: w, digest } = await loadProject(directory, !!flags.replay);
        if (command === 'project:verify')
            return { verified: true, revision: w.project.revision, digest, sources: w.project.sources.length, candidates: w.project.candidates.length, replayed: !!flags.replay };
        if (command === 'project:pack') {
            await writeNew(requireFlag(flags, 'out'), new TextEncoder().encode(canonical(w) + '\n'));
            return { file: flags.out };
        }
        if (command === 'recipe:list')
            return { recipes: w.project.recipes };
        if (command === 'recipe:write') {
            const recipe = w.project.recipes.find(r => r.id === requireFlag(flags, 'id'));
            assert(recipe, 'NOT_FOUND', 'Recipe not found.');
            await writeNew(requireFlag(flags, 'out'), new TextEncoder().encode(JSON.stringify(recipe, null, 2) + '\n'));
            return { file: flags.out };
        }
        if (command === 'candidate:list')
            return { candidates: w.project.candidates.map(c => ({ id: c.id, name: c.name, recipeId: c.recipeId, seed: c.recipe.seed, review: c.review.status, sha256: c.wavHash, analysis: c.analysis })) };
        if (command === 'candidate:write') {
            const c = w.project.candidates.find(c => c.id === requireFlag(flags, 'id'));
            assert(c, 'NOT_FOUND', 'Candidate not found.');
            await writeNew(requireFlag(flags, 'out'), fromBase64(w.blobs[c.wavHash]));
            return { file: flags.out, review: c.review.status, scope: 'Audition copy, not approved delivery.' };
        }
    }
    return withProjectLock(directory, async () => {
        if (command === 'asset:export') {
            allowed(flags, ['project', 'id', 'out']);
            const { workspace } = await loadProject(directory);
            const { manifest, wav } = await exportCandidate(workspace, requireFlag(flags, 'id'));
            return { directory: await exportDirectory(requireFlag(flags, 'out'), manifest, wav), sha256: manifest.sha256 };
        }
        if (command === 'project:recover') {
            allowed(flags, ['project', 'revision', 'confirm']);
            assert(flags.confirm, 'ARGUMENT', 'Recovery requires --confirm.');
            const revision = requireFlag(flags, 'revision');
            assert(/^[a-f0-9]{64}$/.test(revision), 'PATH', 'Invalid revision digest.');
            const old = await boundedRead(path.join(directory, 'revisions', revision + '.json'));
            assert(await sha256(old) === revision, 'INTEGRITY', 'Revision digest mismatch.');
            const project = validateProject(parseJson(new TextDecoder('utf-8', { fatal: true }).decode(old)));
            const blobs = {};
            for (const hash of new Set([...project.sources.map(s => s.hash), ...project.candidates.map(c => c.wavHash)]))
                blobs[hash] = Buffer.from(await boundedRead(path.join(directory, 'blobs', hash + '.wav'))).toString('base64');
            const w = await verifyWorkspace({ schema: 'nw.sound-workspace/v1', project, blobs });
            const current = await boundedRead(path.join(directory, 'project.json'));
            w.project.revision++;
            return saveProject(directory, w, await sha256(current));
        }
        const { workspace: w, digest } = await loadProject(directory);
        let next = w, extra = {};
        if (command === 'recipe:apply') {
            allowed(flags, ['project', 'file']);
            next = updateRecipe(w, validateRecipe(await readJson(requireFlag(flags, 'file'))));
        }
        else if (command === 'source:import') {
            allowed(flags, ['project', 'file', 'rights', 'note', 'origin']);
            const file = requireFlag(flags, 'file');
            next = await addSource(w, await boundedRead(file, LIMITS.sourceBytes), path.basename(file), { status: requireFlag(flags, 'rights'), note: flags.note || '' }, flags.origin || 'recording');
            extra = { sources: next.project.sources };
        }
        else if (command === 'source:attach') {
            allowed(flags, ['project', 'recipe', 'hash']);
            next = attachSource(w, requireFlag(flags, 'recipe'), requireFlag(flags, 'hash'));
        }
        else if (command === 'source:rights') {
            allowed(flags, ['project', 'hash', 'rights', 'note']);
            next = setSourceRights(w, requireFlag(flags, 'hash'), { status: requireFlag(flags, 'rights'), note: flags.note || '' });
        }
        else if (command === 'render') {
            allowed(flags, ['project', 'recipe', 'seed', 'count', 'progress']);
            const recipeId = requireFlag(flags, 'recipe');
            const count = Number(flags.count || 1);
            assert(Number.isSafeInteger(count) && count >= 1 && count <= LIMITS.batch, 'LIMIT', 'Render count must be 1 to 8.');
            const base = w.project.recipes.find(r => r.id === recipeId);
            assert(base, 'NOT_FOUND', 'Recipe not found.');
            const start = flags.seed ?? base.seed;
            assert(/^(0|[1-9]\d{0,9})$/.test(start) && Number(start) + count - 1 <= 4294967295, 'ARGUMENT', 'Invalid or overflowing seed.');
            const rendered = [];
            for (let i = 0; i < count; i++) {
                const result = await renderWorker(next, recipeId, String(Number(start) + i), !!flags.progress);
                next = result.workspace;
                rendered.push({ id: result.candidate.id, sha256: result.candidate.wavHash, seed: result.candidate.recipe.seed, analysis: result.candidate.analysis });
            }
            extra = { rendered };
        }
        else if (command === 'asset:approve') {
            allowed(flags, ['project', 'id', 'confirm-listened', 'note']);
            next = await approveCandidate(w, requireFlag(flags, 'id'), flags.note || '', !!flags['confirm-listened']);
        }
        else if (command === 'candidate:reject') {
            allowed(flags, ['project', 'id', 'note']);
            next = rejectCandidate(w, requireFlag(flags, 'id'), flags.note || '');
        }
        else if (command === 'candidate:remove') {
            allowed(flags, ['project', 'id']);
            next = removeCandidate(w, requireFlag(flags, 'id'));
        }
        else
            throw new SoundError('ARGUMENT', 'Unknown command. Run nw-sound help.');
        return { ...await saveProject(directory, next, digest), ...extra };
    });
}
const direct = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (direct) {
    try {
        const result = await main(process.argv.slice(2));
        if (result.help)
            process.stdout.write(result.help + '\n');
        else
            process.stdout.write(JSON.stringify({ ok: true, result }) + '\n');
    }
    catch (error) {
        const detail = errorResult(error);
        process.stderr.write('Sound Design: ' + detail.message + '\n');
        process.stdout.write(JSON.stringify({ ok: false, error: detail }) + '\n');
        process.exitCode = detail.code === 'CANCELLED' ? 130 : ['INTEGRITY', 'STALE', 'REPLAY_MISMATCH'].includes(detail.code) ? 4 : ['APPROVAL', 'QUALITY', 'RIGHTS', 'LISTENING_REQUIRED', 'BUSY'].includes(detail.code) ? 3 : ['SCHEMA', 'LIMIT', 'ARGUMENT', 'FORMAT', 'PATH', 'JSON', 'WAV_FORMAT', 'WAV_HEADER', 'WAV_DATA', 'WAV_CHUNK', 'WAV_SIZE', 'NOT_FOUND'].includes(detail.code) ? 2 : 5;
    }
}
