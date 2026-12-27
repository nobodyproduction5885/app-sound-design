#!/usr/bin/env node
import {spawnSync} from 'node:child_process';import path from 'node:path';import {fileURLToPath,pathToFileURL} from 'node:url';
const root=path.dirname(fileURLToPath(import.meta.url));
// Rebuild from this checkout with its included compiler. Never execute stale dist/prebuilt.
// Compiler diagnostics go to stderr so the CLI's stdout remains one final JSON object.
const build=spawnSync(process.execPath,[path.join(root,'scripts/build.mjs')],{cwd:root,stdio:['ignore',2,2],timeout:120000});
if(build.error||build.status!==0){console.log(JSON.stringify({ok:false,error:{code:'BUILD',message:build.error?.message||'Current source compilation failed; no product command ran.'}}));process.exit(5);}
const base='dist';
try{const {main}=await import(pathToFileURL(path.join(root,base,'cli/main.mjs')).href);const result=await main(process.argv.slice(2));console.log(result.help??JSON.stringify({ok:true,result}));}
catch(error){const code=error.code||'INTERNAL';console.error('Sound Design: '+error.message);console.log(JSON.stringify({ok:false,error:{code,message:error.message}}));process.exitCode=code==='CANCELLED'?130:['INTEGRITY','STALE','REPLAY_MISMATCH'].includes(code)?4:['APPROVAL','QUALITY','RIGHTS','LISTENING_REQUIRED','BUSY'].includes(code)?3:['SCHEMA','LIMIT','ARGUMENT','FORMAT','PATH','JSON','WAV_FORMAT','WAV_HEADER','WAV_DATA','WAV_CHUNK','WAV_SIZE','NOT_FOUND'].includes(code)?2:5;}
