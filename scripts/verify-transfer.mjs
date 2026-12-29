/** Read-only SHA-256 audit for a Sound Design kit after copying to a new drive. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
if (args.length !== 4 || args[0] !== '--kit' || args[2] !== '--head' ||
    !path.isAbsolute(args[1]) || !/^[a-f0-9]{40}$/.test(args[3])) {
    console.error('Usage: node scripts/verify-transfer.mjs --kit EXISTING_ABSOLUTE_DIRECTORY --head EXACT_40_HEX');
    process.exit(2);
}
const kit = path.resolve(args[1]), expected = args[3];
function fail(message) { throw new Error(message); }
async function sha(file) {
    const h = createHash('sha256'), handle = await fs.open(file,'r');
    try { for await (const data of handle.createReadStream({ autoClose: false })) h.update(data); }
    finally { await handle.close(); }
    return h.digest('hex');
}
try {
    const root = await fs.lstat(kit);
    if (!root.isDirectory() || root.isSymbolicLink()) fail('Transfer kit must be an ordinary existing directory.');
    const raw = await fs.readFile(path.join(kit,'transfer-manifest.json'),'utf8');
    if (raw.length > 128 * 1024) fail('Invalid oversized transfer manifest.');
    const manifest = JSON.parse(raw);
    if (manifest.schema !== 'nw.sound-transfer/v1' || manifest.status !== 'CREATED_AND_HASHED' ||
        !['Nobodyworld/app-sound-design', 'nobodyproduction5885/app-sound-design'].includes(manifest.source) || manifest.sourceHead !== expected ||
        !Array.isArray(manifest.items) || !manifest.items.length) fail('Manifest identity/status mismatch.');
    const checks = await fs.readFile(path.join(kit, 'SHA256SUMS.txt'),'utf8');
    const expectedLines = new Map();
    for (const line of checks.trim().split(/\r?\n/)) {
        const match = /^([a-f0-9]{64})  (.{1,260})$/.exec(line);
        if (!match || expectedLines.has(match[2])) fail('Malformed or duplicated checksum line.');
        expectedLines.set(match[2], match[1]);
    }
    const manifests = new Set();
    for (const item of manifest.items) {
        if (typeof item.file !== 'string' || !/^(?:(?:projects|assets)\/)?[^\/\\\u0000\r\n]{1,220}$/.test(item.file) ||
            manifests.has(item.file) || !/^[a-f0-9]{64}$/.test(item.sha256) ||
            !Number.isSafeInteger(item.bytes) || item.bytes < 0) fail('Invalid receipt file entry.');
        if (item.file.split('/').some(part => part === '.' || part === '..')) fail('Invalid transfer file relative path.');
        manifests.add(item.file);
        if (expectedLines.get(item.file) !== item.sha256) fail('Manifest and SHA256SUMS disagreement: ' + item.file);
        const file = path.join(kit, ...item.file.split('/'));
        if (item.file.includes('/')) {
            const dir = await fs.lstat(path.dirname(file));
            if (!dir.isDirectory() || dir.isSymbolicLink()) fail('Linked or invalid transfer subdirectory: ' + item.file);
        }
        const meta = await fs.lstat(file);
        if (!meta.isFile() || meta.isSymbolicLink() || meta.size !== item.bytes ||
            (await sha(file)) !== item.sha256) fail('Transferred file missing, changed or truncated: '+item.file);
    }
    const manifestHash = await sha(path.join(kit,'transfer-manifest.json'));
    if (expectedLines.get('transfer-manifest.json') !== manifestHash ||
        expectedLines.size !== manifests.size + 1) fail('Transfer manifest SHA or checksum inventory mismatch.');
    if (![...['source.zip','history.bundle','RESTORE.txt']].every(n=>manifests.has(n))) fail('Required source/history/restore artifacts missing.');
    console.log(JSON.stringify({status:'PASS',source:manifest.source,sourceHead:expected,checkedFiles:expectedLines.size,
        portableWorkspaceFiles:manifest.portableWorkspaceFiles,assets:manifest.additionalAssetFiles,
        exactGitSource:'CHECKSUM_VERIFIED',unexportedBrowserData:'NOT_COVERED',nativeTools:'NOT_COVERED'}));
} catch (error) { console.error(error?.message||String(error)); process.exitCode=1; }
