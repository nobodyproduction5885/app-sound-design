// Explicit developer action. Never installs Rust, the CLI, or changes global config.
import {spawnSync} from 'node:child_process';import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url))),args=process.argv.slice(2);
function run(exe,args){const r=spawnSync(exe,args,{cwd:root,stdio:'inherit'});if(r.error){console.error(r.error.message);process.exit(2);}if(r.status!==0)process.exit(r.status||1);}
if(args.length!==1||!['--prepare-lock','--check','--installer'].includes(args[0])){console.error('Use --prepare-lock (explicit Cargo registry restoration), --check or --installer. Read docs/WINDOWS-NATIVE.md first.');process.exit(2);}
if(process.platform!=='win32'){console.error('Windows native qualification must run on Windows.');process.exit(2);}
if(args[0]==='--prepare-lock'){run('cargo',['generate-lockfile','--manifest-path','src-tauri/Cargo.toml']);console.log('Review and retain the actual generated Cargo.lock before proceeding. No native acceptance implied.');}
else{if(!fs.existsSync(path.join(root,'src-tauri/Cargo.lock'))){console.error('BLOCKED: Cargo.lock has not been generated/reviewed in this source delivery. Run an explicitly authorized --prepare-lock step first.');process.exit(2);}run(process.execPath,['scripts/build.mjs']);if(args[0]==='--check')run('cargo',['check','--manifest-path','src-tauri/Cargo.toml','--locked']);else run('cargo',['tauri','build','--bundles','nsis','--','--locked']);}
