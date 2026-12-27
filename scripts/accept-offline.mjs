/** Offline technical acceptance: five UNAPPROVED audition WAVs and project replay. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
if (args.length !== 2 || args[0] !== '--out' || !path.isAbsolute(args[1])) {
  console.error('Supply --out NEW_ABSOLUTE_DIRECTORY outside the checkout.');
  process.exit(2);
}
const out = path.resolve(args[1]);
const rel = path.relative(root, out);
if (!rel || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel))) {
  console.error('Acceptance evidence must live outside this repository.');
  process.exit(2);
}
const sha = b => createHash('sha256').update(b).digest('hex');
function execute(args) {
  const r = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', timeout: 90000, maxBuffer: 2 * 1024 * 1024 });
  if (r.error || r.status !== 0) throw new Error(r.error?.message || r.stderr || r.stdout || 'Command failed with exit ' + r.status);
  return r.stdout;
}
function measure(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (offset) => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  if (bytes.length < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE' || v.getUint32(4, true) !== bytes.length - 8) throw new Error('Invalid RIFF/WAVE header.');
  let fmt, data;
  for (let p = 12; p < bytes.length;) {
    if (p + 8 > bytes.length) throw new Error('Truncated WAV chunk.');
    const name = tag(p), size = v.getUint32(p + 4, true), start = p + 8;
    if (size > bytes.length - start || start + size + (size & 1) > bytes.length) throw new Error('Oversized WAV chunk.');
    if (name === 'fmt ') {
      if (fmt || size !== 16) throw new Error('Unsupported PCM format chunk.');
      fmt = { code: v.getUint16(start, true), channels: v.getUint16(start + 2, true), rate: v.getUint32(start + 4, true), byteRate: v.getUint32(start + 8, true), align: v.getUint16(start + 12, true), bits: v.getUint16(start + 14, true) };
    }
    if (name === 'data') {
      if (data) throw new Error('Duplicate audio data chunk.');
      data = { start, size };
    }
    p = start + size + (size & 1);
  }
  if (!fmt || !data || fmt.code !== 1 || ![1, 2].includes(fmt.channels) || fmt.rate !== 48000 || fmt.bits !== 16 || fmt.align !== 2 * fmt.channels || fmt.byteRate !== fmt.rate * fmt.align || data.size % fmt.align !== 0) throw new Error('Invalid PCM16 format.');
  const frames = data.size / fmt.align;
  if (!frames) throw new Error('Empty WAV.');
  let peak = 0, power = 0, seam = 0, nearby = 0;
  for (let c = 0; c < fmt.channels; c++) {
    const sample = i => v.getInt16(data.start + i * fmt.align + c * 2, true) / 32768;
    seam = Math.max(seam, Math.abs(sample(0) - sample(frames - 1)));
    for (let i = 0; i < frames; i++) {
      const s = sample(i);
      peak = Math.max(peak, Math.abs(s)); power += s * s;
      if (i > 0 && (i < 2048 || i > frames - 2048)) nearby = Math.max(nearby, Math.abs(s - sample(i - 1)));
    }
  }
  const rms = Math.sqrt(power / (frames * fmt.channels));
  if (rms < 0.00001) throw new Error('WAV quantized to silence.');
  return { frames, channels: fmt.channels, sampleRateHz: fmt.rate, bits: fmt.bits, rms, peak, boundaryStep: seam, nearbyMaxStep: nearby };
}
let created = false;
try {
  execute([path.join(root, 'scripts/build.mjs')]);
  const { safePath } = await import('../dist/adapters/node-store.mjs');
  await safePath(path.dirname(out));
  await safePath(out, false);
  await fs.mkdir(out);
  created = true;
  const cli = (...argv) => {
    const value = JSON.parse(execute([path.join(root, 'dist/cli/main.mjs'), ...argv]));
    if (value.ok !== true) throw new Error('CLI refused operation: ' + JSON.stringify(value.error));
    return value.result;
  };
  const project = path.join(out, 'project');
  cli('project', 'init', '--path', project, '--name', 'Offline fixture (not artist approved)');
  const files = [];
  const exportAudition = async (name, id) => {
    const file = path.join(out, name + '.wav');
    cli('candidate', 'write', '--project', project, '--id', id, '--out', file);
    const b = new Uint8Array(await fs.readFile(file));
    const m = measure(b);
    files.push({ name, sha256: sha(b), review: 'UNREVIEWED', ...m });
    return m;
  };
  for (const name of ['glass-confirm', 'metal-strike', 'air-shift', 'evening-wind']) {
    const rendered = cli('render', '--project', project, '--recipe', name).rendered;
    if (rendered.length !== 1) throw new Error('Unexpected candidate count for ' + name);
    const measured = await exportAudition(name, rendered[0].id);
    if (files.at(-1).sha256 !== rendered[0].sha256) throw new Error('WAV SHA-256 mismatch for ' + name);
    if (name === 'evening-wind' && measured.boundaryStep > measured.nearbyMaxStep * 2 + 0.0001) throw new Error('Audible loop discontinuity risk.');
  }
  const source = path.join(root, 'examples/synthetic-source.wav');
  const sourceHash = sha(await fs.readFile(source));
  const imported = cli('source', 'import', '--project', project, '--file', source, '--rights', 'owned', '--note', 'Synthetic fixture only', '--origin', 'synthetic-fixture');
  if (!imported.sources.some(s => s.hash === sourceHash)) throw new Error('Imported bytes not retained.');
  cli('source', 'attach', '--project', project, '--recipe', 'metal-strike', '--hash', sourceHash);
  const hybrid = cli('render', '--project', project, '--recipe', 'metal-strike').rendered[0];
  await exportAudition('metal-strike-with-source', hybrid.id);
  if (files.at(-1).sha256 !== hybrid.sha256) throw new Error('Hybrid WAV digest mismatch.');
  const portable = path.join(out, 'portable.soundproject.json'), copy = path.join(out, 'replayed-project');
  cli('project', 'pack', '--project', project, '--out', portable);
  cli('project', 'import', '--file', portable, '--path', copy);
  const verified = cli('project', 'verify', '--project', copy, '--replay');
  if (verified.verified !== true || verified.replayed !== true || verified.candidates !== 5) throw new Error('Portable replay failed.');
  const report = { schema: 'nw.sound-offline-acceptance/v1', status: 'PASS', scope: 'Independent WAV PCM, CLI source import and exact portable replay ONLY', platform: process.platform, node: process.version, files, fixtureSourceSha256: sourceHash, portableSha256: sha(await fs.readFile(portable)), browser: 'NOT_RUN', nativeWindows: 'NOT_RUN', ownerListening: 'NOT_RUN', mediaConsumerApp: 'NOT_RUN' };
  await fs.writeFile(path.join(out, 'result.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ status: report.status, files: files.length, out }));
} catch (e) {
  if (created) await fs.writeFile(path.join(out, 'failure.json'), JSON.stringify({ status: 'FAIL', detail: String(e), existingFilesPreserved: true }, null, 2) + '\n', { flag: 'wx' }).catch(() => {});
  console.error(e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
}
