import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const result=spawnSync(process.execPath,[path.join(root,'node_modules/typescript/lib/tsc.js'),'--project',path.join(root,'tsconfig.json'),'--pretty','false'],{cwd:root,stdio:'inherit'});
if(result.status!==0)process.exit(result.status||1);
async function copyMjs(dir){for(const d of await fs.readdir(dir,{withFileTypes:true})){const p=path.join(dir,d.name);if(d.isDirectory())await copyMjs(p);else if(d.name.endsWith('.mjs')){const to=path.join(root,'dist',path.relative(path.join(root,'src'),p));await fs.mkdir(path.dirname(to),{recursive:true});await fs.copyFile(p,to);}}}
await copyMjs(path.join(root,'src'));await fs.cp(path.join(root,'public'),path.join(root,'dist'),{recursive:true});await fs.mkdir(path.join(root,'dist/vendor'),{recursive:true});await fs.copyFile(path.join(root,'vendor/react/runtime.js'),path.join(root,'dist/vendor/react-runtime.js'));
console.log('Built real TypeScript sources, CLI, worker and React studio → dist');
