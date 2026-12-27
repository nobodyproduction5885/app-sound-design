/** Node-only filesystem adapter. Domain rules remain in the shared TypeScript core. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { constants } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { LIMITS, SoundError, assert, parseJson, canonical, sha256, fromBase64, toBase64, hashId, validateProject, verifyWorkspace } from '../core/index.js';
export async function safePath(input, existing = true) {
    assert(typeof input === 'string' && path.isAbsolute(input), 'PATH', 'An explicit absolute path is required.');
    const target = path.resolve(input), root = path.parse(target).root;
    let current = root;
    for (const part of target.slice(root.length).split(path.sep).filter(Boolean)) {
        current = path.join(current, part);
        let stat;
        try {
            stat = await fs.lstat(current);
        }
        catch (e) {
            if (e.code === 'ENOENT' && !existing)
                break;
            throw e;
        }
        assert(!stat.isSymbolicLink(), 'PATH', 'Symbolic links and junctions are not accepted.');
    }
    if (existing)
        await fs.lstat(target);
    return target;
}
export async function boundedRead(file, max = LIMITS.jsonBytes) {
    await safePath(file);
    const h = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    try {
        const stat = await h.stat();
        assert(stat.isFile() && stat.size <= max, 'LIMIT', 'Input is not a bounded ordinary file.');
        const out = new Uint8Array(stat.size + 1);
        let read = 0;
        while (read < out.length) {
            const r = await h.read(out, read, out.length - read, read);
            if (!r.bytesRead)
                break;
            read += r.bytesRead;
        }
        const after = await h.stat();
        assert(read === stat.size && after.size === stat.size && after.mtimeMs === stat.mtimeMs, 'CHANGED', 'Input changed while reading.');
        return out.subarray(0, read);
    }
    finally {
        await h.close();
    }
}
export async function readJson(file) { return parseJson(new TextDecoder('utf-8', { fatal: true }).decode(await boundedRead(file))); }
export async function writeNew(file, bytes) {
    await safePath(path.dirname(file));
    await safePath(file, false);
    const temp = path.join(path.dirname(file), `.sound-partial-${randomUUID()}`);
    const h = await fs.open(temp, 'wx', 0o600);
    try {
        await h.writeFile(bytes);
        await h.sync();
    }
    catch (e) {
        await h.close();
        throw e;
    }
    await h.close();
    try {
        await fs.link(temp, file);
    }
    catch (e) {
        throw new SoundError(e.code === 'EEXIST' ? 'EXISTS' : 'IO', `Output was not replaced: ${e.code || e.message}. Partial bytes are retained at ${temp}`);
    }
    await fs.unlink(temp);
}
export async function loadProject(directory, replay = false) {
    const root = await safePath(directory);
    const projectBytes = await boundedRead(path.join(root, 'project.json'));
    const project = validateProject(parseJson(new TextDecoder('utf-8', { fatal: true }).decode(projectBytes)));
    const hashes = new Set([...project.sources.map(s => s.hash), ...project.candidates.map(c => c.wavHash)]);
    const blobs = {};
    let total = 0;
    for (const hash of hashes) {
        assert(hashId(hash), 'SCHEMA', 'Unsafe blob name.');
        const b = await boundedRead(path.join(root, 'blobs', `${hash}.wav`), LIMITS.sourceBytes);
        total += b.length;
        assert(total <= LIMITS.totalBytes, 'LIMIT', 'Too much project audio.');
        blobs[hash] = toBase64(b);
    }
    const workspace = await verifyWorkspace({ schema: 'nw.sound-workspace/v1', project, blobs }, replay);
    return { workspace, digest: await sha256(projectBytes) };
}
export async function withProjectLock(directory, operation) {
    const root = await safePath(directory), lock = path.join(root, '.sound-lock');
    let handle;
    try {
        handle = await fs.open(lock, 'wx', 0o600);
    }
    catch (e) {
        if (e.code === 'EEXIST')
            throw new SoundError('BUSY', 'Project is locked. Verify its actual owner has stopped before using the documented recovery procedure.');
        throw e;
    }
    const token = randomUUID();
    try {
        await handle.writeFile(JSON.stringify({ token, pid: process.pid, startedAt: new Date().toISOString() }));
        await handle.sync();
        return await operation();
    }
    finally {
        await handle.close();
        const record = await readJson(lock);
        if (record.token === token)
            await fs.unlink(lock);
    }
}
export async function saveProject(directory, workspace, expectedDigest) {
    await verifyWorkspace(workspace);
    const root = await safePath(directory), file = path.join(root, 'project.json');
    const current = await boundedRead(file);
    assert(await sha256(current) === expectedDigest, 'STALE', 'Project changed during this operation. Nothing was committed.');
    for (const [hash, base64] of Object.entries(workspace.blobs)) {
        const target = path.join(root, 'blobs', `${hash}.wav`), bytes = fromBase64(base64);
        try {
            const existing = await boundedRead(target, LIMITS.sourceBytes);
            assert(await sha256(existing) === hash, 'INTEGRITY', 'Existing project blob differs.');
        }
        catch (e) {
            if (e.code === 'ENOENT')
                await writeNew(target, bytes);
            else
                throw e;
        }
    }
    const prior = path.join(root, 'revisions', `${expectedDigest}.json`);
    try {
        const archived = await boundedRead(prior);
        assert(await sha256(archived) === expectedDigest, 'INTEGRITY', 'Archived revision differs.');
    }
    catch (e) {
        if (e.code === 'ENOENT')
            await writeNew(prior, current);
        else
            throw e;
    }
    const next = new TextEncoder().encode(canonical(workspace.project) + '\n');
    const temp = path.join(root, `.project-next-${randomUUID()}`);
    await writeNew(temp, next);
    // A single writer is held by the caller. Last committed project is retained in revisions.
    assert(await sha256(await boundedRead(file)) === expectedDigest, 'STALE', 'Project changed before commit.');
    await fs.rename(temp, file);
    return { revision: workspace.project.revision, digest: await sha256(next) };
}
export async function createProject(directory, workspace) {
    await verifyWorkspace(workspace);
    const dest = await safePath(directory, false);
    await safePath(path.dirname(dest));
    await fs.mkdir(dest); // No recursive creation or adoption of an existing directory.
    await fs.mkdir(path.join(dest, 'blobs'));
    await fs.mkdir(path.join(dest, 'revisions'));
    for (const [hash, b64] of Object.entries(workspace.blobs))
        await writeNew(path.join(dest, 'blobs', `${hash}.wav`), fromBase64(b64));
    await writeNew(path.join(dest, 'project.json'), new TextEncoder().encode(canonical(workspace.project) + '\n'));
    return dest;
}
export async function exportDirectory(directory, manifest, wav) {
    const dest = await safePath(directory, false);
    await safePath(path.dirname(dest));
    await fs.mkdir(dest);
    await writeNew(path.join(dest, manifest.file), wav);
    await writeNew(path.join(dest, 'manifest.json'), new TextEncoder().encode(JSON.stringify(manifest, null, 2) + '\n'));
    return dest;
}
