import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';
import { once } from 'node:events';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
// serve.mjs rebuilds the exact current source before it listens. That child build
// has its own 120-second bound; a 10-second readiness poll is not a valid gate on Windows.
const STARTUP_MS = 150_000;
const SHUTDOWN_MS = 10_000;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function launch(port) {
    const child = spawn(process.execPath, ['scripts/serve.mjs', '--port', String(port)], {
        cwd: root, stdio: ['ignore', 'pipe', 'pipe'],
    });
    const state = { child, stdout: '', stderr: '', error: null, closed: false, code: null, signal: null };
    child.stdout.on('data', data => { state.stdout = (state.stdout + data.toString()).slice(-16_384); });
    child.stderr.on('data', data => { state.stderr = (state.stderr + data.toString()).slice(-16_384); });
    child.on('error', error => { state.error = error; });
    child.on('close', (code, signal) => {
        state.closed = true;
        state.code = code;
        state.signal = signal;
    });
    return state;
}

function details(state) {
    return `exit=${state.code}, signal=${state.signal}, error=${state.error?.message || 'none'}\nstdout:\n${state.stdout}\nstderr:\n${state.stderr}`;
}
async function waitFor(state, predicate, label, rejectEarlyExit = false) {
    const deadline = Date.now() + STARTUP_MS;
    while (Date.now() < deadline) {
        if (predicate(state)) return;
        if (state.error) throw new Error(`${label}: failed to launch child. ${details(state)}`);
        if (rejectEarlyExit && state.closed) throw new Error(`${label}: child exited before ready. ${details(state)}`);
        await sleep(50);
    }
    throw new Error(`${label}: timed out after ${STARTUP_MS}ms. ${details(state)}`);
}
async function stopOwned(state) {
    if (!state) return;
    if (!state.closed) state.child.kill('SIGTERM');
    const deadline = Date.now() + SHUTDOWN_MS;
    while (!state.closed && Date.now() < deadline) await sleep(50);
    assert.ok(state.closed, `Owned test process did not close within ${SHUTDOWN_MS}ms; inspect it before further runs. ${details(state)}`);
}

test('local studio server exposes only built public files and refuses occupied ports', { timeout: 320_000 }, async t => {
    const reserve = net.createServer();
    reserve.listen(0, '127.0.0.1');
    await once(reserve, 'listening');
    const port = reserve.address().port;
    await new Promise(resolve => reserve.close(resolve));

    const started = Date.now();
    const primary = launch(port);
    let second;
    try {
        await waitFor(primary, state => state.stdout.includes('ready:'), 'Primary studio readiness', true);
        t.diagnostic(`Owned studio server became ready after ${Date.now() - started}ms.`);
        const base = `http://127.0.0.1:${port}`;
        assert.equal((await fetch(base + '/', { signal: AbortSignal.timeout(15_000) })).status, 200);
        assert.equal((await fetch(base + '/healthz', { signal: AbortSignal.timeout(15_000) })).status, 200);
        assert.equal((await fetch(base + '/cli/main.mjs', { signal: AbortSignal.timeout(15_000) })).status, 404);
        assert.equal((await fetch(base + '/../package.json', { signal: AbortSignal.timeout(15_000) })).status, 404);
        assert.equal((await fetch(base + '/', { method: 'POST', signal: AbortSignal.timeout(15_000) })).status, 405);
        assert.equal(await new Promise((resolve, reject) => {
            const req = http.get(base + '/', { headers: { Host: 'untrusted.invalid' }, timeout: 15_000 }, res => {
                res.resume(); resolve(res.statusCode);
            });
            req.on('timeout', () => req.destroy(new Error('HTTP host-refusal probe timed out.')));
            req.on('error', reject);
        }), 403);

        second = launch(port);
        await waitFor(second, state => state.closed, 'Occupied-port refusal');
        assert.equal(second.code, 1, `Second studio instance must fail instead of adopting an existing listener. ${details(second)}`);
        assert.match(second.stderr, /Port occupied/, `Missing explicit occupied-port diagnosis. ${details(second)}`);
        assert.equal((await fetch(base + '/healthz', { signal: AbortSignal.timeout(15_000) })).status, 200);
    } finally {
        await stopOwned(second);
        await stopOwned(primary);
    }
});
