/** Public CLI contract acceptance; separate from the concurrent Node test runner. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const entry=path.join(root,'nw-sound.mjs');
const argumentsProvided=process.argv.slice(2);
const hasOut=argumentsProvided.length===2 && argumentsProvided[0]==='--out' && path.isAbsolute(argumentsProvided[1]);
if(argumentsProvided.length && !hasOut){
  console.error('Use --out NEW_ABSOLUTE_DIRECTORY outside the checkout, or omit --out.');
  process.exit(2);
}
const out=hasOut?path.resolve(argumentsProvided[1]):null;
if(out){
  const relative=path.relative(root,out);
  if(!relative || (relative!=='..' && !relative.startsWith('..'+path.sep) && !path.isAbsolute(relative))){
    console.error('CLI contract evidence must be outside the source checkout.');
    process.exit(2);
  }
}
const checks=[];
function execute(args){
  const proc=spawnSync(process.execPath,[entry,...args],{
    cwd:root,encoding:'utf8',timeout:60000,maxBuffer:2*1024*1024
  });
  if(proc.error || proc.signal)throw new Error('CLI invocation failed: '+(proc.error?.message||proc.signal));
  return proc;
}
function jsonResult(proc){
  const output=proc.stdout.trim();
  assert.ok(output.startsWith('{')&&output.endsWith('}'),'Expected one JSON document on CLI stdout.');
  return JSON.parse(output);
}
let created=false;
try {
  if(out){await fs.mkdir(out);created=true;}
  const doctor=execute(['doctor']);
  assert.equal(doctor.status,0);
  const d=jsonResult(doctor);
  assert.equal(d.ok,true);
  assert.equal(d.result.sampleRateHz,48000);
  assert.equal(d.result.network,'none');
  assert.match(d.result.format,/PCM16/);
  checks.push('public entrypoint doctor: JSON success and exact core format');

  const schema=execute(['schema','--kind','workspace']);
  assert.equal(schema.status,0);
  const s=jsonResult(schema);
  assert.equal(s.ok,true);
  assert.equal(s.result.properties.schema.const,'nw.sound-workspace/v1');
  checks.push('public entrypoint schema: versioned data-only workspace contract');

  const invalid=execute(['doctor','--secret','not-allowed']);
  assert.equal(invalid.status,2);
  const e=jsonResult(invalid);
  assert.equal(e.ok,false);
  assert.equal(e.error.code,'ARGUMENT');
  checks.push('public entrypoint rejects unknown flag with JSON error and exit 2');

  const help=execute(['help']);
  assert.equal(help.status,0);
  assert.match(help.stdout,/Sound Design/);
  assert.match(help.stdout,/project init/);
  assert.ok(!help.stdout.trimStart().startsWith('{'));
  checks.push('public entrypoint help: usable plain-text command catalogue');

  const receipt={
    schema:'nw.sound-cli-contract-acceptance/v1',
    status:'PASS',scope:'Public Node CLI entrypoint contract only',
    entry:'nw-sound.mjs',node:process.version,platform:process.platform,
    checks,sourceHead:'NOT_ATTESTED_BY_THIS_SCRIPT',
    browser:'NOT_RUN',windowsNative:'NOT_RUN',humanListening:'NOT_RUN'
  };
  if(out)await fs.writeFile(path.join(out,'result.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});
  console.log('Public CLI acceptance PASS: '+checks.length+' checks. Browser/native/listening NOT_RUN.');
} catch(error){
  if(created)await fs.writeFile(path.join(out,'failure.json'),JSON.stringify({
    schema:'nw.sound-cli-contract-acceptance/v1',status:'FAIL',
    detail:String(error),checks,existingFilesPreserved:true
  },null,2)+'\n',{flag:'wx'}).catch(()=>{});
  console.error(error instanceof Error?error.stack:String(error));
  process.exitCode=1;
}
