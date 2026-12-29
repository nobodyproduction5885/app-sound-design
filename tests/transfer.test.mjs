import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const program = fileURLToPath(new URL('../scripts/verify-transfer.mjs', import.meta.url));
const head = 'a'.repeat(40);
const hash = data => createHash('sha256').update(data).digest('hex');
function verify(dir, revision = head) {
  return spawnSync(process.execPath, [program, '--kit', dir, '--head', revision],
    { encoding: 'utf8', timeout: 15000 });
}
async function fixture(t, source = 'Nobodyworld/app-sound-design') {
  const dir = await mkdtemp(join(tmpdir(), 'sound-transfer-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const items = [];
  for (const file of ['source.zip', 'history.bundle', 'RESTORE.txt']) {
    const data = Buffer.from('sample ' + file);
    await writeFile(join(dir, file), data);
    items.push({file, bytes: data.length, sha256: hash(data)});
  }
  // Match the historical transfer format expected by the verifier.
  const manifest = JSON.stringify({schema: 'nw.sound-transfer/v1', status: 'CREATED_AND_HASHED',
    source, sourceHead: head, items});
  await writeFile(join(dir, 'transfer-manifest.json'), manifest);
  const sums = items.map(item => item.sha256 + '  ' + item.file);
  sums.push(hash(manifest) + '  transfer-manifest.json');
  await writeFile(join(dir, 'SHA256SUMS.txt'), sums.join('\n') + '\n');
  return dir;
}

test('verified copies do not certify native tools or browser data', async t => {
  const result = verify(await fixture(t));
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.source, 'Nobodyworld/app-sound-design');
  assert.equal(report.checkedFiles, 4);
  assert.equal(report.exactGitSource, 'CHECKSUM_VERIFIED');
  assert.equal(report.nativeTools, 'NOT_COVERED');
  assert.equal(report.unexportedBrowserData, 'NOT_COVERED');
});

test('a different source revision is rejected', async t => {
  const result = verify(await fixture(t), 'b'.repeat(40));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /identity\/status mismatch/);
});

test('a copy with the same length but changed contents fails verification', async t => {
  const dir = await fixture(t);
  await writeFile(join(dir, 'RESTORE.txt'), 'change RESTORE.txt');
  const result = verify(dir);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /changed or truncated/);
});

test('a current kit keeps its declared source and revision', async t => {
  const source = 'nobodyproduction5885/app-sound-design';
  const result = verify(await fixture(t, source));
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).source, source);
  assert.equal(JSON.parse(result.stdout).sourceHead, head);
});

test('an unrelated transfer source is refused even with valid checksums', async t => {
  const result = verify(await fixture(t, 'other/app-sound-design'));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /identity\/status mismatch/);
});
