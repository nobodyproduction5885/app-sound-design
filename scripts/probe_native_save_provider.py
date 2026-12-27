"""Owned native Save-dialog provider/timing probe; no UI input or file selection."""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import importlib.util
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / "scripts" / "accept_native_webview2.py"
HELPER = ROOT / "scripts" / "Inspect-SaveDialogProvider.ps1"
CONTROL_HELPER = ROOT / "scripts" / "Inspect-NativeDialogControls.ps1"
spec = importlib.util.spec_from_file_location("sound_native_acceptance", BASE)
native = importlib.util.module_from_spec(spec)
spec.loader.exec_module(native)
SAVE_TITLE = native.SAVE_TITLE
SCHEMA = "nw.sound-save-provider-acceptance/v1"
PROBE_SCHEMA = "nw.sound-save-uia-provider-probe/v1"


def validate_probe(data: dict, pid: int) -> dict:
    if (data.get("Schema") != PROBE_SCHEMA
            or data.get("Status") != "PASS_READ_ONLY"
            or data.get("DialogPid") != pid
            or data.get("ExpectedTitle") != SAVE_TITLE
            or data.get("SampleCount") != 3
            or data.get("PrivateNamesAndPaths") != "NOT_COLLECTED"
            or data.get("UiAction") != "NONE"):
        raise RuntimeError("Save provider receipt failed scoped identity validation.")
    snapshots = data.get("Samples")
    if not isinstance(snapshots, list) or len(snapshots) != 3:
        raise RuntimeError("Wrong number of provider samples.")
    samples = []
    previous_elapsed = -1
    for index, item in enumerate(snapshots):
        if (not isinstance(item, dict) or item.get("Sequence") != index
                or type(item.get("ElapsedMs")) is not int
                or item["ElapsedMs"] <= previous_elapsed):
            raise RuntimeError("Save provider sample order/timing invalid.")
        previous_elapsed = item["ElapsedMs"]
        children = item.get("ChildWindows")
        if (not isinstance(children, dict) or
                type(children.get("Nodes")) is not int or children["Nodes"] < 1
                or children.get("Truncated") is not False
                or children.get("ForeignProcessNodes") != 0):
            raise RuntimeError("Save dialog child HWND coverage incomplete/foreign.")
        views = item.get("Views")
        if not isinstance(views, list) or len(views) != 3:
            raise RuntimeError("Save provider view coverage incomplete.")
        by_view = {}
        for expected, view in zip(("Raw", "Control", "Content"), views):
            if (not isinstance(view, dict) or view.get("View") != expected
                    or view.get("Truncated") is not False
                    or view.get("ProviderErrors") != 0
                    or view.get("ForeignProcessNodes") != 0):
                raise RuntimeError("Save UIA view incomplete/foreign.")
            for key in ("Nodes", "ValuePatterns", "InvokePatterns",
                        "Win32", "DirectUI", "Other"):
                if type(view.get(key)) is not int or view[key] < 0:
                    raise RuntimeError("Save UIA view count malformed.")
            if view["Nodes"] < 1 or (
                    view["Win32"] + view["DirectUI"] + view["Other"]
                    != view["Nodes"]):
                raise RuntimeError("Save UIA view framework counts inconsistent.")
            by_view[expected] = {
                "nodes": view["Nodes"],
                "win32": view["Win32"],
                "direct_ui": view["DirectUI"],
                "other": view["Other"],
                "value_patterns": view["ValuePatterns"],
                "invoke_patterns": view["InvokePatterns"],
            }
        samples.append({
            "elapsed_ms": item["ElapsedMs"],
            "child_hwnd_nodes": children["Nodes"],
            "views": by_view,
        })
    return {
        "samples": samples,
        "actionable_patterns_ever_observed": any(
            v["value_patterns"] or v["invoke_patterns"]
            for sample in samples for v in sample["views"].values()
        ),
        "directui_ever_observed": any(
            v["direct_ui"] for sample in samples for v in sample["views"].values()
        ),
        "root_cause": "UNDETERMINED",
    }



def settled_control_summary(doc: dict, pid: int, handle: int) -> dict:
    """Validate the private owned Raw UIA tree; emit only redacted structural data."""
    import re

    if (doc.get("Schema") != "nw.sound-native-dialog-uia/v1"
            or doc.get("DialogPid") != pid
            or doc.get("DialogHandle") != handle
            or doc.get("ExpectedTitle") != SAVE_TITLE
            or doc.get("RootName") != SAVE_TITLE
            or doc.get("Truncated") is not False
            or doc.get("ProviderErrors") != 0):
        raise RuntimeError("Settled Save map identity/completeness invalid.")
    rows = doc.get("Elements")
    if (not isinstance(rows, list) or not 1 <= len(rows) <= 240
            or doc.get("ElementCount") != len(rows)):
        raise RuntimeError("Settled Save map node count invalid.")
    types = {"ControlType.Edit", "ControlType.ComboBox",
             "ControlType.Button", "ControlType.SplitButton"}
    safe_ids = {"FileNameControlHost", "FileNameTextBox",
                "FileNameControl", "FileName", "FileNameCombo",
                "1148", "1", "2", "1001", "System.ItemNameDisplay",
                "System.ItemTypeText"}
    value = invoke = 0
    candidates = []
    for index, row in enumerate(rows):
        if (not isinstance(row, dict)
                or type(row.get("ProcessId")) is not int
                or row["ProcessId"] != pid):
            raise RuntimeError("Foreign or invalid Save UIA node.")
        parent = row.get("ParentIndex")
        depth = row.get("Depth")
        if (type(row.get("Index")) is not int or row["Index"] != index
                or type(parent) is not int or type(depth) is not int
                or (index == 0 and (parent != -1 or depth != 0))
                or (index > 0 and (parent < 0 or parent >= index
                    or depth != rows[parent]["Depth"] + 1))):
            raise RuntimeError("Save UIA ancestry invalid.")
        for flag in ("Enabled", "Offscreen",
                     "SupportsValuePattern", "SupportsInvokePattern"):
            if type(row.get(flag)) is not bool:
                raise RuntimeError("Save UIA control flags invalid.")
        kind = row.get("Type")
        if not isinstance(kind, str) or not re.fullmatch(r"ControlType\.[A-Za-z]+", kind):
            raise RuntimeError("Save UIA control type invalid.")
        value += int(row["SupportsValuePattern"])
        invoke += int(row["SupportsInvokePattern"])
        if kind not in types or not row["Enabled"] or row["Offscreen"]:
            continue
        rid = row.get("AutomationId")
        rid = rid if isinstance(rid, str) and rid in safe_ids else "[redacted]"
        cls = row.get("ClassName")
        cls = (cls if isinstance(cls, str)
               and re.fullmatch(r"[A-Za-z][A-Za-z0-9_.-]{0,63}", cls)
               else "[redacted]")
        ancestry = []
        cursor = parent
        while cursor >= 0:
            ancestry.append(rows[cursor]["Type"])
            cursor = rows[cursor]["ParentIndex"]
            if len(ancestry) > 19:
                raise RuntimeError("Save UIA ancestry too deep.")
        candidates.append({
            "index": index, "parent_index": parent, "depth": depth,
            "type": kind, "class": cls, "automation_id": rid,
            "ancestor_types": ancestry,
            "value_pattern": row["SupportsValuePattern"],
            "invoke_pattern": row["SupportsInvokePattern"],
        })
    if value < 1 or invoke < 1:
        raise RuntimeError("Settled Save control map missing observed patterns.")
    return {
        "nodes": len(rows), "value_patterns": value,
        "invoke_patterns": invoke, "candidate_count": len(candidates),
        "visible_enabled_candidates": candidates,
        "private_raw_receipt": "save-dialog-uia-settled.json",
        "raw_names": "NOT_EMITTED",
        "safe_selection": "NOT_ESTABLISHED",
    }



# This function has no I/O or UI actions; the only detailed observations were
# taken in already-qualified, exact-PID owned PowerShell inspectors.
def validate_owned_native_controls(provider: dict, raw: dict,
                                   pid: int, hwnd: int) -> dict:
    """Cross-check native HWND/control IDs against exact Save UIA ancestry.

    HWND values and arbitrary control IDs stay only in PRIVATE raw JSON;
    this return value deliberately never exposes them or control names.
    """
    if (provider.get("DialogPid") != pid
            or provider.get("DialogHandle") != hwnd
            or provider.get("CapturedChildControls") is not True
            or raw.get("IncludesNativeInterop") is not True
            or raw.get("DialogPid") != pid
            or raw.get("DialogHandle") != hwnd):
        raise RuntimeError("Owned UIA/native interop identity mismatch.")

    snapshots = provider.get("Samples")
    if not isinstance(snapshots, list) or len(snapshots) != 3:
        raise RuntimeError("Owned native control snapshots incomplete.")

    def handle_key(value: int) -> int:
        # UI Automation reports NativeWindowHandle as a signed 32-bit int;
        # Win32 IntPtr.ToInt64() may report an unsigned/pointer-wide value.
        return value & 0xFFFFFFFF

    native_views = []
    for sample in snapshots:
        child = sample.get("ChildWindows")
        if (not isinstance(child, dict)
                or child.get("Truncated") is not False
                or child.get("ForeignProcessNodes") != 0):
            raise RuntimeError("Owned Win32 child scan was not complete.")
        records = child.get("ControlRecords")
        if (not isinstance(records, list)
                or not 1 <= len(records) <= 220
                or len(records) != child.get("Nodes")):
            raise RuntimeError("Owned Win32 control records incomplete.")
        seen = {}
        for j, r in enumerate(records):
            if not isinstance(r, dict):
                raise RuntimeError("Native control record malformed.")
            native_hwnd, parent_hwnd = r.get("Handle"), r.get("ParentHandle")
            depth, ctrl_id = r.get("Depth"), r.get("ControlId")
            if (type(native_hwnd) is not int or native_hwnd == 0
                    or type(parent_hwnd) is not int
                    or type(depth) is not int or depth < 0 or depth > 18
                    or (ctrl_id is not None and type(ctrl_id) is not int)
                    or type(r.get("Enabled")) is not bool
                    or type(r.get("Visible")) is not bool):
                raise RuntimeError("Native control record identity malformed.")
            if handle_key(native_hwnd) in seen:
                raise RuntimeError("Duplicate owned child HWND.")
            if j == 0:
                if depth != 0 or parent_hwnd != 0 or (
                        handle_key(native_hwnd) != handle_key(hwnd)):
                    raise RuntimeError("Owned dialog HWND root mismatch.")
            elif (handle_key(parent_hwnd) not in seen
                  or seen[handle_key(parent_hwnd)]["Depth"] + 1 != depth):
                raise RuntimeError("Native control HWND parent ancestry invalid.")
            klass = r.get("Class")
            if not isinstance(klass, str) or len(klass) > 64:
                raise RuntimeError("Native control class malformed.")
            seen[handle_key(native_hwnd)] = r
        native_views.append(seen)
    raw_rows = raw.get("Elements")
    if not isinstance(raw_rows, list) or len(raw_rows) < 51:
        raise RuntimeError("Save control map missing expected target indices.")
    # Grounded in PR19's exact owner-observed label/host ancestry. If a
    # subsequent session differs, fail closed: no speculative index reuse.
    targets = {
        3: ("ControlType.Pane", "Button", 0),
        4: ("ControlType.Pane", "Button", 0),
        36: ("ControlType.Text", None, 27),
        37: ("ControlType.Pane", None, 27),
        38: ("ControlType.Text", None, 27),
        39: ("ControlType.Pane", None, 27),
        50: ("ControlType.Pane", "Edit", 37),
    }
    last = native_views[-1]
    checks = []
    for index, (kind, klass, parent) in targets.items():
        row = raw_rows[index]
        if (row.get("Index") != index
                or row.get("ParentIndex") != parent
                or row.get("Type") != kind
                or (klass is not None and row.get("ClassName") != klass)
                or row.get("ProcessId") != pid):
            raise RuntimeError("Save target identity/ancestry changed.")
        native_handle = row.get("NativeWindowHandle")
        focusable = row.get("KeyboardFocusable")
        if type(native_handle) is not int or type(focusable) is not bool:
            raise RuntimeError("Save target native handle metadata missing.")
        matched = (last.get(handle_key(native_handle))
                   if native_handle != 0 else None)
        cls = matched["Class"] if matched else "NOT_MAPPED"
        if cls not in {"#32770", "Edit", "Button", "ComboBox",
                       "ComboBoxEx32", "DirectUIHWND", "Static",
                       "HWNDView", "NOT_MAPPED"}:
            cls = "[other]"
        ctrl_id = matched.get("ControlId") if matched else None
        checks.append({
            "uia_index": index, "type": kind,
            "uia_class": klass if klass is not None else "[redacted]",
            "native_hwnd_present": native_handle != 0,
            "owned_child_hwnd_matched": matched is not None,
            "win32_class": cls,
            "standard_win32_control_id": (
                ctrl_id if ctrl_id in (1, 2, 1148) else "UNVERIFIED"
            ),
            "keyboard_focusable": focusable,
            "win32_enabled": matched.get("Enabled") if matched else None,
            "win32_visible": matched.get("Visible") if matched else None,
        })
    standard_ids = {}
    for r in last.values():
        ctrl_id = r.get("ControlId")
        if ctrl_id in (1, 2, 1148):
            name = str(ctrl_id)
            standard_ids[name] = standard_ids.get(name, 0) + 1
    return {
        "status": "PASS_READ_ONLY_OBSERVATION",
        "win32_child_nodes_per_sample": [len(x) for x in native_views],
        "standard_win32_control_id_counts": standard_ids,
        "target_nodes": checks,
        "private_hwnd_values": "NOT_EMITTED",
        "private_control_names": "NOT_EMITTED",
        "safe_filename_input": "NOT_ESTABLISHED",
        "safe_save_action": "NOT_ESTABLISHED",
        "input_performed": False,
    }


def owned_save_handle(pid: int, limit: float = 18) -> int:
    end = time.monotonic() + limit
    while time.monotonic() < end:
        found = [(h, title, klass) for h, title, klass in native.native_windows(pid)
                 if title == SAVE_TITLE and klass == "#32770"]
        if len(found) > 1:
            raise RuntimeError("More than one exact owned Save dialog.")
        if len(found) == 1:
            return int(found[0][0])
        time.sleep(0.12)
    raise TimeoutError("Exact owned Save dialog unavailable.")


def inspect_and_cancel(pid: int, pwsh: Path, out: Path,
                       capture_controls: bool = False,
                       inspect_owned_hwnd_ids: bool = False) -> dict:
    handle = owned_save_handle(pid)
    report = out / "save-provider-snapshots.json"
    failure = None
    result = None
    try:
        command = [str(pwsh), "-NoLogo", "-NoProfile", "-NonInteractive",
                   "-File", str(HELPER), "-DialogPid", str(pid),
                   "-DialogHandle", str(handle), "-ExpectedTitle", SAVE_TITLE,
                   "-OutputPath", str(report)]
        if inspect_owned_hwnd_ids:
            command.append("-CaptureChildControls")
        proc = subprocess.run(command, cwd=ROOT, stdin=subprocess.DEVNULL,
                              capture_output=True, text=True, timeout=110)
        if proc.returncode:
            raise RuntimeError(
                "Save provider helper exit nonzero: " + proc.stderr[-500:]
            )
        data = json.loads(report.read_text(encoding="utf-8-sig"))
        result = validate_probe(data, pid)
        if capture_controls:
            detailed = out / "save-dialog-uia-settled.json"
            control_command = [
                str(pwsh), "-NoLogo", "-NoProfile", "-NonInteractive",
                "-File", str(CONTROL_HELPER), "-DialogPid", str(pid),
                "-DialogHandle", str(handle), "-ExpectedTitle", SAVE_TITLE,
                "-OutputPath", str(detailed),
            ]
            if inspect_owned_hwnd_ids:
                control_command.append("-IncludeNativeInterop")
            control_run = subprocess.run(
                control_command, cwd=ROOT, stdin=subprocess.DEVNULL,
                capture_output=True, text=True, timeout=35)
            if control_run.returncode:
                raise RuntimeError("Owned settled Save controls inspector failed.")
            raw = json.loads(detailed.read_text(encoding="utf-8-sig"))
            result["settled_controls"] = settled_control_summary(
                raw, pid, handle)
            if inspect_owned_hwnd_ids:
                result["owned_native_controls"] = validate_owned_native_controls(
                    data, raw, pid, handle)

    except Exception as exc:
        failure = exc
    # Even when inspection failed, close ONLY the uniquely identified app dialog.
    close = native.cancel_owned_file_dialog(pid, SAVE_TITLE, deadline_seconds=12)
    if close != "PASS_POSTED_WM_CLOSE":
        raise RuntimeError("Owned Save cancellation could not be verified.")
    if failure is not None:
        raise failure
    return result


def ordinary_exe(path: Path, label: str) -> None:
    if not path.is_absolute() or not path.is_file() or path.is_symlink():
        raise RuntimeError(label + "_MISSING_OR_LINKED")
    if getattr(path.lstat(), "st_file_attributes", 0) & 0x400:
        raise RuntimeError(label + "_REPARSE_POINT")
    native.safe_owned_path(path)


def run(args: argparse.Namespace) -> int:
    exe, pwsh, out = Path(args.exe), Path(args.pwsh), Path(args.out)
    ordinary_exe(exe, "ACCEPTANCE_EXE")
    ordinary_exe(pwsh, "PWSH")
    if (pwsh.name.lower() != "pwsh.exe" or not HELPER.is_file()
            or (args.capture_controls and not CONTROL_HELPER.is_file())):
        raise RuntimeError("UNEXPECTED_PROBE_TOOL_IDENTITY")
    if args.inspect_owned_hwnd_ids and not args.capture_controls:
        raise RuntimeError("INSPECT_OWNED_HWND_REQUIRES_CAPTURE_CONTROLS")
    workspace = native.startup_preflight(exe, out, args.source_head)
    out.mkdir()
    baseline = native.file_sha256(workspace)
    port = native.available_port()
    checks, details, failure = [], None, ""
    child = browser = playwright = log = None
    owned_pid = None
    cleanup = "NOT_STARTED"
    outcome = "FAIL"
    started = time.monotonic()
    try:
        from playwright.sync_api import expect, sync_playwright
        env = dict(os.environ)
        env["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = (
            f"--remote-debugging-address=127.0.0.1 --remote-debugging-port={port}"
        )
        env["WEBVIEW2_USER_DATA_FOLDER"] = str(out / "owned-webview2-profile")
        log = (out / "native-process.log").open("wb")
        child = subprocess.Popen([str(exe)], cwd=exe.parent, env=env,
                                 stdin=subprocess.DEVNULL, stdout=log,
                                 stderr=subprocess.STDOUT)
        owned_pid = child.pid
        endpoint = native.endpoint_ready(port, child, seconds=40)
        playwright = sync_playwright().start()
        browser = playwright.chromium.connect_over_cdp(endpoint, timeout=20000)
        page = native.choose_app_page(browser)
        page.set_default_timeout(15000)
        expect(page.get_by_role("button", name="Save portable copy", exact=True)).to_be_visible()
        checks.append("REAL_OWNED_WEBVIEW2_SAVE_BUTTON_DISCOVERED")
        with ThreadPoolExecutor(max_workers=1) as executor:
            future = executor.submit(
                inspect_and_cancel, owned_pid, pwsh, out,
                args.capture_controls, args.inspect_owned_hwnd_ids
            )
            page.get_by_role("button", name="Save portable copy", exact=True).click()
            details = future.result(timeout=180)
        expect(page.locator(".message-bar")).to_contain_text(
            "Portable export cancelled", timeout=15000
        )
        checks.append("SAVE_PROVIDER_THREE_BOUNDED_SNAPSHOTS_PASS")
        if args.capture_controls:
            checks.append("SETTLED_SAVE_CONTROL_TREE_READ_ONLY")
        if args.inspect_owned_hwnd_ids:
            checks.append("OWNED_SAVE_HWND_IDS_READ_ONLY")
        checks.append("REAL_SAVE_DIALOG_CANCELLED")
        outcome = "PASS"
    except Exception as exc:
        failure = f"{type(exc).__name__}: {exc}"
    finally:
        if child is not None:
            if child.poll() is None:
                try:
                    h, name, klass = native.find_main_window(owned_pid)
                    native.post_close_owned(h, owned_pid, name, klass)
                    child.wait(timeout=15)
                    cleanup = "GRACEFUL" if child.returncode == 0 else "EXIT_NONZERO"
                except Exception as exc:
                    cleanup = "MANUAL_CLOSE_REQUIRED"
                    failure += f"; owned close: {exc}"
            else:
                cleanup = "ALREADY_EXITED" if child.returncode == 0 else "EXIT_NONZERO"
        if log is not None:
            log.close()
        if browser is not None:
            try:
                browser.close()
            except Exception:
                pass
        if playwright is not None:
            try:
                playwright.stop()
            except Exception:
                pass
        workspace_unchanged = native.file_sha256(workspace) == baseline
        if not workspace_unchanged:
            outcome = "FAIL"
            failure += "; acceptance workspace modified"
        if (workspace.parent / ".workspace-lock").exists():
            outcome = "FAIL"
            failure += "; workspace lock remains"
        if cleanup != "GRACEFUL":
            outcome = "FAIL"
        cdp_closed = False
        for _ in range(35):
            try:
                with socket.create_connection(("127.0.0.1", port), timeout=.2):
                    time.sleep(.2)
            except OSError:
                cdp_closed = True
                break
        if not cdp_closed:
            outcome = "FAIL"
            failure += "; owned CDP endpoint remains listening"
        receipt = {
            "schema": SCHEMA, "status": outcome,
            "source_head": args.source_head,
            "exe_sha256": native.SOURCE_EXE_SHA256,
            "native_binary_source": native.EXPECTED_NATIVE_SOURCE,
            "owned_pid": owned_pid, "cleanup": cleanup,
            "cdp_endpoint_closed": cdp_closed,
            "workspace_unchanged": workspace_unchanged,
            "checks": checks, "save_probe": details,
            "save_provider_root_cause": "UNDETERMINED",
            "file_selection": "NOT_TESTED", "ipc_denials": "NOT_TESTED",
            "nsis": "NOT_RUN", "failure": failure,
            "elapsed_seconds": round(time.monotonic() - started, 2),
        }
        (out / "save-provider-result.json").write_text(
            json.dumps(receipt, indent=2) + "\n", encoding="utf-8"
        )
        print("SAVE_PROVIDER_PROBE=" + outcome)
        print("OWNED_NATIVE_CLOSE=" + cleanup)
        print("CDP_ENDPOINT_CLOSED=" + str(cdp_closed).upper())
        print("WORKSPACE_UNCHANGED=" + str(workspace_unchanged).upper())
        if details is not None:
            print("SAVE_DIRECTUI_OBSERVED=" +
                  str(details["directui_ever_observed"]).upper())
            print("SAVE_ACTIONABLE_PATTERNS=" +
                  str(details["actionable_patterns_ever_observed"]).upper())
        if details is not None and "settled_controls" in details:
            print("SAVE_CONTROL_CANDIDATES=" + str(details["settled_controls"]["candidate_count"]))
        if details is not None and "owned_native_controls" in details:
            interop = details["owned_native_controls"]
            print("OWNED_HWND_CONTROLS=PASS_READ_ONLY")
            print("OWNED_HWND_TARGETS=" + str(len(interop["target_nodes"])))
        print("EVIDENCE=" + str(out))
        if outcome != "PASS":
            print("FAILURE=" + failure[:450], file=sys.stderr)
    return 0 if outcome == "PASS" else 1


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-head", required=True)
    parser.add_argument("--exe", required=True)
    parser.add_argument("--pwsh", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--capture-controls", action="store_true")
    parser.add_argument("--inspect-owned-hwnd-ids", action="store_true")
    args = parser.parse_args()
    try:
        return run(args)
    except Exception as exc:
        print("SAVE_PROVIDER_PREFLIGHT=HOLD: " + str(exc)[:300], file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
