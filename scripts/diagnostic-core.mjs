// Test adapter: runs the real audio core for an isolated UI host diagnostic.
import fs from 'node:fs/promises';import {newWorkspace,verifyWorkspace,createCandidate,approveCandidate,exportCandidate} from '../dist/core/index.js';
let input='';for await(const chunk of process.stdin){input+=chunk;if(input.length>100663296)throw new Error('Too large');}const req=JSON.parse(input);let out;
if(req.type==='new')out={workspace:newWorkspace('Diagnostic project')};else {const w=await verifyWorkspace(req.workspace);if(req.type==='render'){const r=await createCandidate(w,req.recipeId,req.seed);out={workspace:r.workspace,candidateId:r.candidate.id};}else if(req.type==='approve')out={workspace:await approveCandidate(w,req.id,req.note,req.listened)};else {const r=await exportCandidate(w,req.id);out={manifest:r.manifest,wav:Array.from(r.wav)};}}
process.stdout.write(JSON.stringify(out));
