import http from 'node:http';import fs from 'node:fs/promises';import path from 'node:path';import {fileURLToPath} from 'node:url';import {spawn,spawnSync} from 'node:child_process';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args=process.argv.slice(2);let port=3179,open=false;
for(let i=0;i<args.length;i++){if(args[i]==='--port'){port=Number(args[++i]);if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('Invalid port.');}else if(args[i]==='--open')open=true;else throw new Error('Unknown option: '+args[i]);}
// Launch the current checkout, not a stale generated or original delivery artifact.
const build=spawnSync(process.execPath,[path.join(root,'scripts/build.mjs')],{cwd:root,stdio:['ignore',2,2],timeout:120000});
if(build.error||build.status!==0){console.error(build.error?.message||'Current source compilation failed. Studio not started.');process.exit(1);}
const dir=path.join(root,'dist');
await fs.access(path.join(dir,'index.html'));
const allowed=new Map();async function scan(p){for(const e of await fs.readdir(p,{withFileTypes:true})){const file=path.join(p,e.name);if(e.isSymbolicLink())throw new Error('Linked files are not allowed.');if(e.isDirectory()){if(!['adapters','cli'].includes(e.name))await scan(file);}else if(/\.(js|css|html|svg)$/.test(e.name))allowed.set('/'+path.relative(dir,file).split(path.sep).join('/'),file);}}await scan(dir);
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml'};
const server=http.createServer(async(req,res)=>{try{
 if(![`127.0.0.1:${port}`,`localhost:${port}`].includes(req.headers.host||'')){res.writeHead(403).end('Forbidden host');return;}
 if(!['GET','HEAD'].includes(req.method||'')){res.writeHead(405,{Allow:'GET, HEAD'}).end();return;}
 const u=new URL(req.url||'/',`http://127.0.0.1:${port}`);const requested=u.pathname==='/'?'/index.html':u.pathname;
 if(requested==='/healthz'){res.writeHead(200,{'Content-Type':'application/json'}).end('{"status":"ready","product":"app-sound-design"}');return;}
 const file=allowed.get(requested);if(!file){res.writeHead(404).end('Not found');return;}
 const data=await fs.readFile(file);res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Content-Length':data.length,'X-Content-Type-Options':'nosniff','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; worker-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"});res.end(req.method==='HEAD'?undefined:data);
 }catch{res.writeHead(500).end('Local file read failed');}});
server.on('error',e=>{console.error(e.code==='EADDRINUSE'?'Port occupied. Existing listener was not reused or stopped.':e.message);process.exitCode=1;});
server.listen(port,'127.0.0.1',()=>{const url=`http://127.0.0.1:${port}`;console.log(`Sound Design is ready: ${url}\nKeep this console open. Ctrl+C closes only this server.`);if(open){if(process.platform==='win32')spawn('cmd.exe',['/c','start','', 'msedge',url],{stdio:'ignore',windowsHide:true}).on('error',()=>{});else console.log('Open the printed URL in a browser.');}});
for(const s of ['SIGINT','SIGTERM'])process.on(s,()=>server.close(()=>process.exit(0)));
