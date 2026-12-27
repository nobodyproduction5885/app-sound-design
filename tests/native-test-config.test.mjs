import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const load=async name=>JSON.parse(await fs.readFile(path.join(root,name),'utf8'));

test('native acceptance config isolates the production app identifier and disables bundles',async()=>{
 const prod=await load('src-tauri/tauri.conf.json');
 const testConfig=await load('src-tauri/tauri.acceptance.conf.json');
 assert.equal(prod.identifier,'com.nobodyworld.sound-design');
 assert.equal(testConfig.identifier,'com.nobodyworld.sound-design.acceptance');
 assert.notEqual(testConfig.identifier,prod.identifier);
 assert.equal(testConfig.bundle.active,false);
 assert.equal(testConfig.productName,'Nobodyworld Sound Design Acceptance');
 assert.deepEqual(testConfig.app.windows.map(x=>x.label),['main']);
});

test('native acceptance overlay does not expand origin grants or alter production config',async()=>{
 const prod=await load('src-tauri/tauri.conf.json');
 const testConfig=await load('src-tauri/tauri.acceptance.conf.json');
 assert.equal(Object.hasOwn(testConfig,'plugins'),false);
 assert.equal(Object.hasOwn(testConfig,'build'),false);
 assert.equal(Object.hasOwn(testConfig.app,'security'),false);
 assert.equal(Object.hasOwn(testConfig,'allowlist'),false);
 assert.deepEqual(prod.app.security.capabilities,['main']);
 assert.ok(!prod.app.security.csp.includes("'unsafe-eval'"));
 assert.equal(prod.bundle.windows.nsis.installMode,'currentUser');
});
