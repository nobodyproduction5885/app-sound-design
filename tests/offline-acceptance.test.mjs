import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const runner = path.join(root, 'scripts/accept-offline.mjs');
function refused(out) {
  const p = spawnSync(process.execPath, [runner, '--out', out], { cwd: root, encoding: 'utf8', timeout: 10000 });
  assert.equal(p.status, 2, p.stderr);
}
test('offline acceptance refuses relative evidence destinations without running the app', () => {
  refused('relative-evidence');
});
test('offline acceptance refuses to create evidence inside the source checkout', () => {
  refused(path.join(root, 'acceptance-should-never-appear'));
});
