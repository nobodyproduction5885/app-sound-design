import {spawnSync} from 'node:child_process';import path from 'node:path';import {fileURLToPath} from 'node:url';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
// Some Node test files spawn rebuilds targeting the same dist/ tree. Serialize
// test-file processes so they cannot import partially rewritten ESM modules.
// External builds remain outside this check's process ownership.
for(const args of [['scripts/build.mjs'],['scripts/audit-source.mjs'],['--test','--test-concurrency=1','--experimental-test-coverage','--test-coverage-exclude=**/vendor/**','--test-coverage-exclude=**/tests/**','tests/core.test.mjs','tests/cli.test.mjs','tests/server.test.mjs','tests/review-regressions.test.mjs','tests/launchers.test.mjs','tests/offline-acceptance.test.mjs','tests/cross-runtime-analysis.test.mjs','tests/transfer.test.mjs','tests/native-test-config.test.mjs','tests/native-acceptance-boundary.test.mjs','tests/creative-studies.test.mjs']]){const r=spawnSync(process.execPath,args,{cwd:root,stdio:'inherit',timeout:240000});if(r.error){console.error(r.error.message);process.exit(2);}if(r.status!==0)process.exit(r.status||1);}
const contract=spawnSync(process.execPath,['scripts/accept-cli.mjs'],{cwd:root,stdio:'inherit',timeout:120000});if(contract.error){console.error(contract.error.message);process.exit(2);}if(contract.status!==0)process.exit(contract.status||1);
console.log('Public CLI contract acceptance passed.');
console.log('Source and automated tests passed. This is NOT browser, Windows native, listening or game acceptance.');
