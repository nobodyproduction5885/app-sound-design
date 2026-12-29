import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { encodeWav, sha256 } from '../dist/core/index.js';
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const cli = path.join(root, 'dist/cli/main.mjs');
function call(...args) { const result = spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8', timeout: 20000 }); assert.ok(!result.error, String(result.error)); let data; try {
    data = JSON.parse(result.stdout);
}
catch {
    assert.fail(`Malformed result ${result.stdout}\n${result.stderr}`);
} return { code: result.status, ...data }; }
const ok = (...args) => { const r = call(...args); assert.equal(r.code, 0, JSON.stringify(r)); assert.equal(r.ok, true); return r.result; };
test('CLI complete disk journey, locks, retention and readback', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nw-sound-test-'));
    try {
        const project = path.join(dir, 'project');
        ok('project', 'init', '--path', project, '--name', 'Contract test');
        assert.notEqual(call('project', 'init', '--path', project).code, 0);
        const r = ok('render', '--project', project, '--recipe', 'glass-confirm', '--count', '2');
        assert.equal(r.rendered.length, 2);
        assert.notEqual(r.rendered[0].sha256, r.rendered[1].sha256);
        const id = r.rendered[0].id;
        assert.equal(call('asset', 'approve', '--project', project, '--id', id).code, 3);
        ok('asset', 'approve', '--project', project, '--id', id, '--confirm-listened', '--note', 'Automated contract test, NOT artistic acceptance.');
        const output = path.join(dir, 'export');
        ok('asset', 'export', '--project', project, '--id', id, '--out', output);
        ok('asset', 'verify', '--manifest', path.join(output, 'manifest.json'));
        assert.notEqual(call('asset', 'export', '--project', project, '--id', id, '--out', output).code, 0);
        const packed = path.join(dir, 'copy.soundproject.json');
        ok('project', 'pack', '--project', project, '--out', packed);
        ok('project', 'import', '--file', packed, '--path', path.join(dir, 'copy'));
        ok('project', 'verify', '--project', path.join(dir, 'copy'), '--replay');
        const original = await fs.readFile(path.join(project, 'project.json'));
        await fs.writeFile(path.join(project, '.sound-lock'), '{"token":"unknown-owner"}');
        assert.equal(call('render', '--project', project, '--recipe', 'glass-confirm').code, 3);
        assert.deepEqual(await fs.readFile(path.join(project, 'project.json')), original);
        await fs.unlink(path.join(project, '.sound-lock'));
        const fixture = path.join(dir, 'original.wav'), bytes = encodeWav([Float64Array.from({ length: 48000 }, (_, i) => .08 * Math.sin(i * .12))]);
        await fs.writeFile(fixture, bytes);
        const imported = ok('source', 'import', '--project', project, '--file', fixture, '--rights', 'owned', '--origin', 'synthetic-fixture', '--note', 'Test fixture');
        const hash = imported.sources[0].hash;
        ok('source', 'attach', '--project', project, '--recipe', 'metal-strike', '--hash', hash);
        ok('render', '--project', project, '--recipe', 'metal-strike');
        assert.equal(await sha256(await fs.readFile(fixture)), hash);
        const history = ok('project', 'history', '--project', project).revisions;
        assert.ok(history.length >= 4);
        assert.equal(call('project', 'recover', '--project', project, '--revision', '../bad', '--confirm').code, 2);
        ok('project', 'recover', '--project', project, '--revision', history[0].slice(0, -5), '--confirm');
        ok('project', 'verify', '--project', project);
    }
    finally {
        await fs.rm(dir, { recursive: true, force: true });
    }
});
test('CLI rejects unknown/duplicate flags and relative paths', () => { assert.equal(call('doctor', '--secret', 'x').code, 2); assert.equal(call('render', '--project', 'x', '--project', 'y').code, 2); assert.equal(call('project', 'init', '--path', 'relative').code, 2); });
test('CLI refuses linked directory ancestry and linked WAV input', async (t) => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nw-sound-link-'));
    try {
        const real = path.join(dir, 'real'), alias = path.join(dir, 'alias');
        await fs.mkdir(real);
        // Creating Windows directory symlinks normally needs Developer Mode or elevation.
        // A junction tests the same forbidden reparse ancestry without that privilege.
        const linkType = process.platform === 'win32' ? 'junction' : 'dir';
        try {
            await fs.symlink(real, alias, linkType);
        } catch (error) {
            if (process.platform === 'win32' && process.env.SOUND_REQUIRE_JUNCTION !== '1'
                    && ['EPERM', 'EACCES', 'ENOTSUP'].includes(error?.code)) {
                t.skip('Windows refused NTFS junction fixture creation; linked-path enforcement remains untested on this host.');
                return;
            }
            throw error;
        }
        assert.equal((await fs.lstat(alias)).isSymbolicLink(), true,
            'Test requires an actual symbolic link or Windows junction, not an ordinary directory.');
        const redirectedProject = call('project', 'init', '--path', path.join(alias, 'project'));
        assert.equal(redirectedProject.code, 2, JSON.stringify(redirectedProject));
        assert.equal(redirectedProject.error?.code, 'PATH', 'Reject reparse ancestry as a PATH error.');
        await assert.rejects(fs.lstat(path.join(real, 'project')), { code: 'ENOENT' });

        const ordinaryProject = path.join(dir, 'ordinary-project');
        ok('project', 'init', '--path', ordinaryProject, '--name', 'Linked-path test');
        const savedBefore = await fs.readFile(path.join(ordinaryProject, 'project.json'));
        await fs.writeFile(path.join(real, 'source.wav'), encodeWav([Float64Array.of(0.25)]));
        const redirectedSource = call('source', 'import', '--project', ordinaryProject,
            '--file', path.join(alias, 'source.wav'), '--rights', 'owned', '--note', 'Test fixture');
        assert.equal(redirectedSource.code, 2, JSON.stringify(redirectedSource));
        assert.equal(redirectedSource.error?.code, 'PATH', 'Reject linked source input as a PATH error.');
        assert.deepEqual(await fs.readFile(path.join(ordinaryProject, 'project.json')), savedBefore,
            'Rejected input must not mutate the existing project.');
        t.diagnostic('Linked-path gate exercised with ' + (linkType === 'junction' ? 'Windows NTFS junction' : 'POSIX directory symlink') + '.');
    } finally {
        await fs.rm(dir, { recursive: true, force: true });
    }
});
