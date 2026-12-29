import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { inspectRepository, jsonMergePatch } from '../scripts/inspect-native-acceptance-config.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

test('the acceptance overlay predicts separate storage and makes no runtime claim', () => {
  const info = inspectRepository(root, 'C:\\Example\\Local');
  assert.equal(info.scope, 'STATIC_PREDICTION_ONLY');
  assert.equal(info.expectedProductionDataRoot, 'C:\\Example\\Local\\com.nobodyworld.sound-design');
  assert.equal(info.expectedAcceptanceDataRoot, 'C:\\Example\\Local\\com.nobodyworld.sound-design.acceptance');
  assert.equal(info.bundlingDisabled, true);
  assert.equal(info.runtimeAppLocalDataRouting, 'NOT_TESTED');
  assert.equal(info.embeddedBinaryIdentity, 'NOT_VERIFIED');
});

test('a relative directory cannot identify the target storage root', () => {
  assert.throws(() => inspectRepository(root, 'relative'), /absolute Windows local-data root/);
});

test('window arrays are replaced and merge changes neither input', () => {
  const base = { app: { windows: ['one', 'two'], enabled: true }, temporary: true };
  const patch = { app: { windows: ['sample'] }, temporary: null };
  const merged = jsonMergePatch(base, patch);
  assert.deepEqual(merged, { app: { windows: ['sample'], enabled: true } });
  merged.app.windows.push('second');
  assert.deepEqual(base.app.windows, ['one', 'two']);
  assert.equal(base.temporary, true);
  assert.deepEqual(patch.app.windows, ['sample']);
});
