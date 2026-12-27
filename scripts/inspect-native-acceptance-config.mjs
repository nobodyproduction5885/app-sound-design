// Read-only prediction of Tauri's Windows config overlay and default app-local-data routing.
// This is NOT an observation of an embedded binary or a running Tauri process.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const sourceRoot=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const isRecord=x=>x!==null && typeof x==='object' && !Array.isArray(x);

// JSON Merge Patch RFC 7396, as used by Tauri's --config and platform overlays.
export function jsonMergePatch(target,patch){
  if(!isRecord(patch))return structuredClone(patch);
  const result=isRecord(target)?structuredClone(target):{};
  for(const [key,value] of Object.entries(patch)){
    if(value===null)delete result[key];
    else result[key]=jsonMergePatch(result[key],value);
  }
  return result;
}

function keysExactly(object,keys,message){
  assert.ok(isRecord(object),message);
  assert.deepEqual(Object.keys(object).sort(),[...keys].sort(),message);
}

export function inspectNativeAcceptance({production,overlay,capability,buildSource,rustSource,mainSource,localDataRoot}){
  assert.ok(typeof localDataRoot==='string' && path.win32.isAbsolute(localDataRoot),
    'An absolute Windows local-data root is required');
  assert.equal(production.identifier,'com.nobodyworld.sound-design','Unexpected production identity');
  assert.equal(overlay.identifier,'com.nobodyworld.sound-design.acceptance','Unexpected acceptance identity');
  keysExactly(overlay,['$schema','productName','identifier','bundle','app'],'Review every acceptance overlay field');
  keysExactly(overlay.bundle,['active'],'Only bundle.active may be overlaid');
  keysExactly(overlay.app,['windows'],'Only app.windows may be overlaid');
  assert.equal(overlay.bundle.active,false);
  assert.equal(overlay.productName,'Nobodyworld Sound Design Acceptance');
  assert.equal(overlay.app.windows?.length,1);

  const effective=jsonMergePatch(production,overlay);
  assert.equal(effective.identifier,overlay.identifier);
  assert.notEqual(effective.identifier,production.identifier);
  assert.equal(effective.bundle.active,false);
  assert.equal(effective.build.frontendDist,'../dist');
  assert.equal(effective.build.beforeBuildCommand,'node scripts/build.mjs');
  assert.equal(effective.build.devUrl,'http://127.0.0.1:3179');
  assert.deepEqual(effective.app.security,production.app.security,'Security policy changed');
  assert.deepEqual(effective.app.security.capabilities,['main']);
  assert.ok(typeof effective.app.security.csp==='string' &&
    !effective.app.security.csp.includes("'unsafe-eval'"),'Unsafe CSP');
  assert.equal(effective.app.withGlobalTauri,true);
  assert.ok(!Object.hasOwn(effective,'plugins'),'Unexpected plugins');
  assert.ok(!Object.hasOwn(production.app,'appDirectoriesOverride') &&
    !Object.hasOwn(effective.app,'appDirectoriesOverride'),'Application data path override requires review');
  assert.equal(effective.app.windows.length,1,'Unexpected windows');
  assert.equal(production.app.windows.length,1,'Unexpected production windows');
  assert.equal(effective.app.windows[0].label,'main');
  assert.equal(production.app.windows[0].label,'main');
  assert.equal(effective.app.windows[0].title,'Sound Design — Disposable Acceptance');
  assert.notEqual(effective.app.windows[0].title,production.app.windows[0].title);
  for(const w of [...effective.app.windows,...production.app.windows]){
    assert.ok(!Object.hasOwn(w,'dataDirectory'),'Window dataDirectory override requires review');
  }
  assert.equal(capability.identifier,'main');
  assert.deepEqual(capability.windows,['main']);
  const commands=['load_workspace','save_workspace','import_file','export_file'];
  const allow=commands.map(x=>'allow-'+x.replaceAll('_','-')).sort();
  assert.deepEqual([...capability.permissions].sort(),allow,'IPC grants changed');
  const built=[...buildSource.matchAll(/"([a-z_]+)"/g)].map(x=>x[1]).sort();
  assert.deepEqual(built,[...commands].sort(),'Tauri command manifest changed');
  for(const name of commands){
    assert.match(rustSource,new RegExp('#\\[tauri::command\\]\\s*async fn '+name+'\\s*\\('));
  }
  assert.match(rustSource,/app\.path\(\)\.app_local_data_dir\(\)/,
    'Native workspace must use Tauri app_local_data_dir');
  assert.match(rustSource,/\.run\(tauri::generate_context!\(\)\)/,
    'Unexpected runtime context construction');
  assert.doesNotMatch(rustSource,/config_mut\s*\(/,'Runtime path mutation requires review');
  assert.match(mainSource,/nobodyworld_sound_design::run\(\)/);

  const prodRoot=path.win32.resolve(localDataRoot,production.identifier);
  const testRoot=path.win32.resolve(localDataRoot,effective.identifier);
  const sep='\\';
  assert.ok(prodRoot.toLowerCase()!==testRoot.toLowerCase());
  assert.ok(!testRoot.toLowerCase().startsWith(prodRoot.toLowerCase()+sep),
    'Acceptance data root is nested in production');
  assert.ok(!prodRoot.toLowerCase().startsWith(testRoot.toLowerCase()+sep),
    'Production data root is nested in acceptance');
  return {
    scope:'STATIC_PREDICTION_ONLY',
    rfc7396Merge:'PASS',
    expectedProdIdentifier:production.identifier,
    expectedAcceptanceIdentifier:effective.identifier,
    expectedProductionDataRoot:prodRoot,
    expectedAcceptanceDataRoot:testRoot,
    capabilityCount:capability.permissions.length,
    bundlingDisabled:effective.bundle.active===false,
    actualTauriCliResolvedConfig:'NOT_OBSERVED',
    embeddedBinaryIdentity:'NOT_VERIFIED',
    runtimeAppLocalDataRouting:'NOT_TESTED'
  };
}

export function inspectRepository(root,localDataRoot){
  for(const filename of [
    'tauri.windows.conf.json','tauri.windows.conf.json5','Tauri.windows.toml',
    'tauri.conf.json5','Tauri.toml'
  ]){
    assert.ok(!fs.existsSync(path.join(root,'src-tauri',filename)),
      `Unreviewed Tauri configuration: ${filename}`);
  }
  const read=p=>fs.readFileSync(path.join(root,p),'utf8');
  const json=p=>JSON.parse(read(p));
  return inspectNativeAcceptance({
    production:json('src-tauri/tauri.conf.json'),
    overlay:json('src-tauri/tauri.acceptance.conf.json'),
    capability:json('src-tauri/capabilities/main.json'),
    buildSource:read('src-tauri/build.rs'),
    rustSource:read('src-tauri/src/lib.rs'),
    mainSource:read('src-tauri/src/main.rs'),
    localDataRoot
  });
}

if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    assert.equal(process.platform,'win32','Owner-host Windows only');
    assert.ok(!process.env.TAURI_CONFIG,'Existing TAURI_CONFIG needs separate review');
    const result=inspectRepository(sourceRoot,process.env.LOCALAPPDATA);
    result.productionRootExists=fs.existsSync(result.expectedProductionDataRoot);
    result.acceptanceRootExists=fs.existsSync(result.expectedAcceptanceDataRoot);
    assert.ok(!result.acceptanceRootExists,
      'Acceptance data root already exists: investigate ownership, do not reuse');
    // Avoid publishing absolute owner-local paths even in ordinary console output.
    delete result.expectedProductionDataRoot;
    delete result.expectedAcceptanceDataRoot;
    console.log(JSON.stringify(result));
  }catch(error){
    console.error(`ACCEPTANCE_CONFIG_STATIC_PREFLIGHT=HOLD: ${error.message}`);
    process.exitCode=1;
  }
}
