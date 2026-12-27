"""Real Edge two-tab stale-write and portable recovery acceptance.

Uses an owned loopback server, installed Microsoft Edge, disposable Playwright
browser context and temporary workspace. No page.eval, private profiles,
mocked storage, installed native GUI, downloads of tools or global changes.
"""
import argparse
import hashlib
import json
import pathlib
import socket
import subprocess
import sys
import time

from playwright.sync_api import expect, sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("--browser-exe", required=True)
parser.add_argument("--out", required=True)
args = parser.parse_args()
edge = pathlib.Path(args.browser_exe)
out = pathlib.Path(args.out)
if sys.platform != "win32" or edge.name.lower() != "msedge.exe" or not edge.is_file():
    raise SystemExit("Windows acceptance needs the existing Microsoft Edge executable.")
if not out.is_absolute() or out.exists() or out.resolve().is_relative_to(ROOT):
    raise SystemExit("Use a NEW absolute evidence directory outside the repository.")
out.mkdir()
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]

log = (out / "server.log").open("w", encoding="utf-8")
server = subprocess.Popen(
    ["node", str(ROOT / "scripts/serve.mjs"), "--port", str(port)],
    cwd=ROOT, stdout=log, stderr=log
)
status = "FAIL"
checks = []
detail = ""
cleanup = "NOT_RUN"
browser = None
page_a = None
page_b = None
edge_version = None
source_head = "UNKNOWN"
try:
    identity = subprocess.run(
        ["git", "-C", str(ROOT), "rev-parse", "HEAD"],
        capture_output=True, text=True, timeout=15, check=True
    )
    source_head = identity.stdout.strip()
    started = time.monotonic()
    while time.monotonic() - started < 150:
        if server.poll() is not None:
            log.flush()
            raise RuntimeError("Owned server exited during startup: " +
                               (out / "server.log").read_text(encoding="utf-8", errors="replace")[-4000:])
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.2):
                break
        except OSError:
            time.sleep(0.1)
    else:
        raise TimeoutError("Owned server did not bind to loopback within 150 seconds.")

    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=str(edge), headless=True)
        edge_version = browser.version
        context = browser.new_context(viewport={"width": 1440, "height": 960}, accept_downloads=True)
        page_a = context.new_page()
        page_a.set_default_timeout(15000)
        page_a.goto(f"http://127.0.0.1:{port}")
        expect(page_a.get_by_label("Project name")).to_have_value("My sound studio")
        expect(page_a.locator(".statusbar")).to_contain_text("Local revision 0")
        checks.append("disposable origin created initial persisted workspace")

        page_b = context.new_page()
        page_b.set_default_timeout(15000)
        page_b.goto(f"http://127.0.0.1:{port}")
        expect(page_b.get_by_label("Project name")).to_have_value("My sound studio")
        checks.append("second tab loaded same saved workspace revision")

        writer_title = "CAS primary saved writer"
        pending_title = "CAS rejected second writer"
        name_a = page_a.get_by_label("Project name")
        name_a.fill(writer_title)
        name_a.press("Tab")
        expect(page_a.locator(".statusbar")).to_contain_text("Local revision 1", timeout=15000)
        checks.append("first tab committed revision 1")

        name_b = page_b.get_by_label("Project name")
        name_b.fill(pending_title)
        name_b.press("Tab")
        expect(page_b.locator(".message-bar")).to_contain_text("STALE", timeout=15000)
        retry = page_b.get_by_role("button", name="Retry save", exact=True)
        expect(retry).to_be_visible()
        checks.append("stale second-tab save refused and retained for recovery")

        retry.click()
        expect(page_b.locator(".message-bar")).to_contain_text("STALE", timeout=15000)
        expect(retry).to_be_visible()
        checks.append("retry did not bypass stale-digest protection")

        with page_b.expect_download(timeout=30000) as download:
            page_b.get_by_role("button", name="Save portable copy", exact=True).click()
        retained = out / "rejected-writer.soundproject.json"
        download.value.save_as(retained)
        portable = json.loads(retained.read_text(encoding="utf-8"))
        if (portable.get("schema") != "nw.sound-workspace/v1" or
                portable.get("project", {}).get("title") != pending_title or
                portable["project"]["revision"] != 1):
            raise AssertionError("Portable recovery copy does not preserve rejected second write.")
        checks.append("portable copy preserved rejected writer's exact pending workspace")

        page_c = context.new_page()
        page_c.set_default_timeout(15000)
        page_c.goto(f"http://127.0.0.1:{port}")
        expect(page_c.get_by_label("Project name")).to_have_value(writer_title)
        expect(page_c.locator(".statusbar")).to_contain_text("Local revision 1")
        checks.append("new reader confirmed authoritative first writer was not overwritten")

        browser.close()
        browser = None
        status = "PASS"
        detail = "Real two-tab stale CAS, refused retry, pending portable copy and saved-state preservation; storage quota denial and worker cancellation NOT_RUN."
except Exception as error:
    detail = str(error)
    try:
        if page_b:
            page_b.screenshot(path=str(out / "failure-second-tab.png"), full_page=True, timeout=3000)
        elif page_a:
            page_a.screenshot(path=str(out / "failure-first-tab.png"), full_page=True, timeout=3000)
    except Exception:
        pass
finally:
    try:
        if browser is not None:
            browser.close()
    except Exception:
        detail += "; browser cleanup could not be verified"
    if server.poll() is None:
        server.terminate()
        try:
            server.wait(timeout=8)
            cleanup = "graceful"
        except subprocess.TimeoutExpired:
            server.kill()
            server.wait(timeout=8)
            cleanup = "forced-owned-child"
    else:
        cleanup = "already-exited"
    log.close()
    if status == "PASS" and cleanup != "graceful":
        status = "FAIL"
        detail += "; owned server did not close gracefully"
    (out / "cas-result.json").write_text(
        json.dumps({
            "schema": "nw.sound-browser-cas-acceptance/v1",
            "status": status,
            "checks": checks,
            "detail": detail,
            "source_head": source_head,
            "browser_version": edge_version,
            "owned_server_cleanup": cleanup,
            "portable_sha256": hashlib.sha256(
                (out / "rejected-writer.soundproject.json").read_bytes()
            ).hexdigest() if (out / "rejected-writer.soundproject.json").exists() else None,
            "browser_storage_denial": "NOT_RUN",
            "worker_cancellation": "NOT_RUN",
            "native_tauri": "NOT_RUN",
            "human_listening": "NOT_RUN"
        }, indent=2) + "\n", encoding="utf-8"
    )
print(status, detail)
sys.exit(0 if status == "PASS" else 1)
