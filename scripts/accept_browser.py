"""Real local-server browser acceptance. No mocks, policy bypasses or downloads.
Requires an already installed Playwright Python and explicit browser executable.
Use Microsoft Edge on Windows. A failed navigation remains BLOCKED/FAIL.
"""
import argparse, hashlib, json, pathlib, socket, subprocess, sys, time, zipfile
from playwright.sync_api import sync_playwright, expect
ROOT = pathlib.Path(__file__).resolve().parents[1]
p = argparse.ArgumentParser()
p.add_argument('--browser-exe', required=True)
p.add_argument('--out', required=True)
a = p.parse_args()
out = pathlib.Path(a.out)
if not out.is_absolute() or out.exists(): raise SystemExit('Use a NEW absolute evidence directory.')
if not pathlib.Path(a.browser_exe).is_file(): raise SystemExit('Browser executable unavailable; nothing installed.')
if sys.platform == 'win32' and pathlib.Path(a.browser_exe).name.lower() != 'msedge.exe':
    raise SystemExit('Windows browser acceptance requires the installed Microsoft Edge executable (msedge.exe).')
out.mkdir()
with socket.socket() as sock:
    sock.bind(('127.0.0.1', 0)); port = sock.getsockname()[1]
log = (out/'server.log').open('w')
server = subprocess.Popen(['node', str(ROOT/'scripts/serve.mjs'), '--port', str(port)], cwd=ROOT, stdout=log, stderr=log)
steps = []; errors = []; status = 'FAIL'; detail = ''; browser = None; page = None
browser_version = None; server_ready_seconds = None; cleanup = 'NOT_RUN'; responsive_metrics = []

def server_tail():
    log.flush()
    return (out / 'server.log').read_text(encoding='utf-8', errors='replace')[-6000:]

try:
    # The server compiles the current source BEFORE binding its loopback port.
    # Allow its explicit 120-second build budget plus bounded initialization time.
    started = time.monotonic()
    while time.monotonic() - started < 150:
        if server.poll() is not None:
            raise RuntimeError(f'Owned server exited before readiness (exit {server.returncode}). Server log: {server_tail()}')
        try:
            with socket.create_connection(('127.0.0.1', port), timeout=.2):
                server_ready_seconds = round(time.monotonic() - started, 3)
                break
        except OSError:
            time.sleep(.1)
    else:
        raise TimeoutError(f'Owned studio server did not listen within 150 seconds. Server log: {server_tail()}')
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=a.browser_exe, headless=True)
        browser_version = browser.version
        context = browser.new_context(viewport={'width':1440,'height':1000}, accept_downloads=True)
        page = context.new_page(); page.set_default_timeout(15000)
        page.on('pageerror', lambda error: errors.append(str(error)))
        try:
            page.goto(f'http://127.0.0.1:{port}')
            page.get_by_role('button', name='Render sound', exact=True).wait_for(); steps.append('real React studio started; persistence verified after reload')
            page.get_by_role('button', name='Render sound', exact=True).click()
            expect(page.locator('.message-bar')).to_contain_text('Candidate saved', timeout=90000)
            expect(page.locator('.candidate')).to_have_count(1); steps.append('real browser worker rendered PCM')
            page.get_by_role('button', name='Play candidate', exact=True).click()
            # Read the actual input through Playwright's DOM accessor; JavaScript
            # eval is prohibited by the production studio's strict script-src CSP.
            playhead = page.get_by_label('Playback position', exact=True)
            deadline = time.monotonic() + 10
            last_position = playhead.input_value()
            while time.monotonic() < deadline:
                last_position = playhead.input_value()
                if float(last_position) > 0: break
                time.sleep(.1)
            else:
                raise AssertionError(f'Audio playback did not advance within 10s (position={last_position!r}); browser errors: {errors}')
            page.get_by_role('button', name='Stop playback', exact=True).click(); steps.append('audio element advanced, not human listening')
            page.get_by_label('I listened to this exact candidate', exact=False).check()
            page.get_by_label('Listening notes').fill('Automated acceptance fixture; NOT owner artistic approval.')
            page.get_by_role('button', name='Approve this take', exact=True).click()
            expect(page.locator('.message-bar')).to_contain_text('Approval saved', timeout=90000)
            with page.expect_download() as dl:
                page.get_by_role('button', name='Export WAV + manifest', exact=True).click()
            downloaded = out/'sound-asset.zip'; dl.value.save_as(downloaded)
            with zipfile.ZipFile(downloaded) as z:
                assert z.testzip() is None
                names=z.namelist(); manifest=json.loads(z.read(next(n for n in names if n.endswith('.json'))))
                assert hashlib.sha256(z.read(manifest['file'])).hexdigest()==manifest['sha256']
            steps.append('actual asset download and independent ZIP/hash inspection')
            page.get_by_role('button', name='Four variations', exact=True).click()
            expect(page.locator('.message-bar')).to_contain_text('Four variations saved', timeout=90000)
            expect(page.locator('.candidate')).to_have_count(5); steps.append('four material variations')
            page.reload(); page.get_by_role('button', name='Render sound', exact=True).wait_for()
            expect(page.locator('.candidate')).to_have_count(5); steps.append('IndexedDB restart persistence')
            page.get_by_label('Import source WAV', exact=True).set_input_files(ROOT/'examples/synthetic-source.wav')
            page.get_by_role('dialog').wait_for()
            page.get_by_label('Source origin', exact=True).select_option('synthetic-fixture')
            page.get_by_label('Source rights', exact=True).select_option('owned')
            page.get_by_label('Recording / license note', exact=True).fill('Explicitly synthetic test source; not a field recording.')
            page.get_by_role('button', name='Import source', exact=True).click()
            page.get_by_role('button', name='Add to recipe', exact=True).click()
            expect(page.locator('.message-bar')).to_contain_text('Recorded source added', timeout=90000)
            steps.append('real file import and source-layer attachment')
            page.get_by_role('button', name='Render sound', exact=True).click()
            expect(page.locator('.message-bar')).to_contain_text('Candidate saved', timeout=90000)
            with page.expect_download() as dl:
                page.get_by_role('button', name='Save portable copy', exact=True).click()
            dl.value.save_as(out/'workspace.soundproject.json')
            target=out/'node-import'
            for args in [['project','import','--file',str(out/'workspace.soundproject.json'),'--path',str(target)],['project','verify','--project',str(target),'--replay']]:
                r=subprocess.run(['node',str(ROOT/'nw-sound.mjs'),*args],cwd=ROOT,capture_output=True,text=True,timeout=90)
                if r.returncode: raise RuntimeError(r.stdout+r.stderr)
            steps.append('browser project replays with exact WAV hashes in Node CLI')
            page.screenshot(path=str(out/'studio.png'),full_page=True)
            # CDP layout metrics inspect browser scroll extents without injecting
            # a JavaScript expression into the CSP-protected application document.
            cdp = context.new_cdp_session(page)
            for width in [750,390]:
                page.set_viewport_size({'width':width,'height':950})
                metrics = cdp.send('Page.getLayoutMetrics')
                content_width = metrics['cssContentSize']['width']
                viewport_width = metrics['cssLayoutViewport']['clientWidth']
                responsive_metrics.append({'requested':width,'viewport':viewport_width,'content':content_width})
                if content_width > viewport_width + 1:
                    raise AssertionError(f'Horizontal overflow at {width}px: content={content_width}, viewport={viewport_width}')
                page.screenshot(path=str(out / f'studio-{width}.png'), full_page=True)
            cdp.detach()
            steps.append('responsive layout at 750 and 390 pixels')
            assert not errors, errors
            status='PASS';detail='Real local browser workflow; native Tauri and human listening remain separate.'
            browser.close();browser=None
        except Exception:
            # Capture the failing DOM before sync_playwright closes the page.
            try: page.screenshot(path=str(out/'failure-studio.png'), full_page=True, timeout=5000)
            except Exception: pass
            raise
except Exception as e:
    detail=str(e)
    if 'ERR_BLOCKED_BY_ADMINISTRATOR' in detail: status='BLOCKED'
finally:
    # sync_playwright() already closed its browser transport on exceptional exit.
    # Do not call browser.close() again after the Playwright event loop is closed.
    if server.poll() is None:
        server.terminate()  # Only the child process started by this acceptance run.
        try:
            server.wait(timeout=8)
            cleanup = 'graceful'
        except subprocess.TimeoutExpired:
            server.kill(); server.wait(timeout=8)
            cleanup = 'forced-owned-child'
            detail += '; owned server needed forced cleanup'
    else:
        cleanup = 'already-exited'
    log.close()
    (out/'browser-result.json').write_text(json.dumps({
        'status':status,'checks':steps,'detail':detail,'page_errors':errors,
        'browser_exe':a.browser_exe,'browser_version':browser_version,
        'server_ready_seconds':server_ready_seconds,'owned_server_cleanup':cleanup,
        'responsive_metrics':responsive_metrics,
        'native_tauri':'NOT_RUN','human_listening':'NOT_RUN'
    },indent=2))
print(status, detail)
sys.exit(0 if status=='PASS' else 2 if status=='BLOCKED' else 1)
