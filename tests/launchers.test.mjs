import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
test('checkout CLI rebuilds stale output and refuses a broken source instead of falling back', async () => {
    const copy = await fs.mkdtemp(path.join(os.tmpdir(), 'nw-sound-launcher-'));
    try {
        // The launcher invokes scripts/build.mjs, which uses the checkout's local compiler.
        for (const name of ['src', 'public', 'vendor', 'scripts', 'schemas', 'tsconfig.json', 'package.json', 'nw-sound.mjs', 'node_modules/typescript'])
            await fs.cp(path.join(root, name), path.join(copy, name), { recursive: true });
        const call = () => spawnSync(process.execPath, [path.join(copy, 'nw-sound.mjs'), 'doctor'],
            { cwd: copy, encoding: 'utf8', timeout: 30000 });
        const first = call();
        assert.ifError(first.error);
        assert.equal(first.status, 0, first.stderr);
        assert.equal(JSON.parse(first.stdout).ok, true, 'compiler must not corrupt final JSON stdout');
        await fs.writeFile(path.join(copy, 'dist/cli/main.mjs'), "throw new Error('STALE GENERATED FILE');\n");
        const second = call();
        assert.equal(second.status, 0, second.stderr);
        assert.equal(JSON.parse(second.stdout).ok, true);
        await fs.appendFile(path.join(copy, 'src/core/types.ts'), '\nexport const invalidReviewFixture: boolean = 42;\n');
        const failed = call();
        assert.notEqual(failed.status, 0);
        const result = JSON.parse(failed.stdout);
        assert.equal(result.ok, false);
        assert.equal(result.error.code, 'BUILD');
        assert.match(failed.stderr, /TS2322/);
    } finally {
        await fs.rm(copy, { recursive: true, force: true });
    }
});

test('product Node test entrypoints serialize shared-dist rebuilds', async () => {
    // server.test.mjs and public CLI processes rebuild dist/ from one source.
    // Concurrent test-file processes could import partially written ESM.
    const check = await fs.readFile(path.join(root, 'scripts/check.mjs'), 'utf8');
    const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
    assert.match(check, /\['--test','--test-concurrency=1'/,
        'Source check must serialize test-file processes.');
    assert.match(pkg.scripts.test, /^node --test --test-concurrency=1 /,
        'The public test entrypoint must enforce the same safety boundary.');
});
