"""Synthetic-only safety contracts for read-only, owned Save HWND/ID bridging."""
from __future__ import annotations

import copy
import importlib.util
import json
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "probe_native_save_provider.py"
SPEC = importlib.util.spec_from_file_location("sound_save_win32_bridge", SCRIPT)
module = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(module)


def sample_raw():
    rows = [
        {"Index": index, "ParentIndex": 0, "Depth": 1,
         "Type": "ControlType.Pane", "ClassName": "Element",
         "ProcessId": 123, "NativeWindowHandle": 0,
         "KeyboardFocusable": False}
        for index in range(51)
    ]
    rows[0].update(ParentIndex=-1, Depth=0, Type="ControlType.Window",
                   NativeWindowHandle=500, ClassName="#32770")
    known = {
        3: ("ControlType.Pane", "Button", 0),
        4: ("ControlType.Pane", "Button", 0),
        36: ("ControlType.Text", "Element", 27),
        37: ("ControlType.Pane", "Element", 27),
        38: ("ControlType.Text", "Element", 27),
        39: ("ControlType.Pane", "Element", 27),
        50: ("ControlType.Pane", "Edit", 37),
    }
    for idx, (kind, cls, parent) in known.items():
        rows[idx].update(Type=kind, ClassName=cls, ParentIndex=parent)
    rows[3]["NativeWindowHandle"] = 501
    rows[3]["KeyboardFocusable"] = True
    rows[50]["NativeWindowHandle"] = 502
    rows[50]["KeyboardFocusable"] = True
    return {
        "DialogPid": 123, "DialogHandle": 500,
        "IncludesNativeInterop": True, "Elements": rows,
    }


def owned_controls():
    return [
        {"Handle": 500, "ParentHandle": 0, "Depth": 0,
         "ControlId": None, "Class": "#32770",
         "Enabled": True, "Visible": True},
        {"Handle": 501, "ParentHandle": 500, "Depth": 1,
         "ControlId": 1, "Class": "Button",
         "Enabled": True, "Visible": True},
        {"Handle": 502, "ParentHandle": 500, "Depth": 1,
         "ControlId": 1148, "Class": "Edit",
         "Enabled": True, "Visible": True},
    ]


def sample_provider():
    return {
        "DialogPid": 123, "DialogHandle": 500,
        "CapturedChildControls": True,
        "Samples": [
            {"ChildWindows": {
                "Nodes": 3, "Truncated": False,
                "ForeignProcessNodes": 0,
                "ControlRecords": owned_controls(),
            }}
            for _ in range(3)
        ],
    }


class NativeSaveWindowBridgeTests(unittest.TestCase):
    def test_matches_only_owned_standard_id_controls_without_authorizing_input(self):
        result = module.validate_owned_native_controls(
            sample_provider(), sample_raw(), 123, 500)
        self.assertEqual(result["status"], "PASS_READ_ONLY_OBSERVATION")
        self.assertEqual(result["win32_child_nodes_per_sample"], [3, 3, 3])
        self.assertEqual(len(result["target_nodes"]), 7)
        self.assertEqual(result["standard_win32_control_id_counts"], {
            "1": 1, "1148": 1
        })
        control = next(r for r in result["target_nodes"] if r["uia_index"] == 50)
        self.assertEqual(control["win32_class"], "Edit")
        self.assertEqual(control["standard_win32_control_id"], 1148)
        self.assertFalse(result["input_performed"])
        self.assertEqual(result["safe_filename_input"], "NOT_ESTABLISHED")
        self.assertEqual(result["safe_save_action"], "NOT_ESTABLISHED")
        self.assertNotIn('"Handle":', json.dumps(result))
        self.assertNotIn('"ParentHandle":', json.dumps(result))

    def test_wrong_pid_hwnd_or_missing_opt_in_fail_closed(self):
        provider = sample_provider()
        for variant in (
            {**provider, "DialogPid": 999},
            {**provider, "DialogHandle": 999},
            {**provider, "CapturedChildControls": False},
        ):
            with self.assertRaisesRegex(RuntimeError, "identity"):
                module.validate_owned_native_controls(variant, sample_raw(), 123, 500)
        raw = sample_raw()
        raw["IncludesNativeInterop"] = False
        with self.assertRaisesRegex(RuntimeError, "identity"):
            module.validate_owned_native_controls(provider, raw, 123, 500)

    def test_foreign_truncated_or_duplicate_native_windows_fail_closed(self):
        for change in ("foreign", "truncated", "duplicate"):
            provider = sample_provider()
            item = provider["Samples"][0]["ChildWindows"]
            if change == "foreign":
                item["ForeignProcessNodes"] = 1
            elif change == "truncated":
                item["Truncated"] = True
            else:
                item["ControlRecords"][2]["Handle"] = 501
            with self.assertRaises(RuntimeError):
                module.validate_owned_native_controls(provider, sample_raw(), 123, 500)

    def test_bad_native_hwnd_parent_ancestry_and_missing_records_fail_closed(self):
        provider = sample_provider()
        provider["Samples"][0]["ChildWindows"]["ControlRecords"][2]["ParentHandle"] = 987
        with self.assertRaisesRegex(RuntimeError, "parent ancestry"):
            module.validate_owned_native_controls(provider, sample_raw(), 123, 500)
        provider = sample_provider()
        provider["Samples"][1]["ChildWindows"]["ControlRecords"].pop()
        with self.assertRaisesRegex(RuntimeError, "incomplete"):
            module.validate_owned_native_controls(provider, sample_raw(), 123, 500)

    def test_known_uia_index_mismatch_and_missing_native_metadata_refuse(self):
        raw = sample_raw()
        raw["Elements"][50]["ParentIndex"] = 27
        with self.assertRaisesRegex(RuntimeError, "identity/ancestry"):
            module.validate_owned_native_controls(sample_provider(), raw, 123, 500)
        raw = sample_raw()
        del raw["Elements"][3]["NativeWindowHandle"]
        with self.assertRaisesRegex(RuntimeError, "metadata"):
            module.validate_owned_native_controls(sample_provider(), raw, 123, 500)

    def test_procedure_and_inspectors_remain_read_only_and_opt_in(self):
        source = SCRIPT.read_text(encoding="utf-8")
        uia = (ROOT / "scripts" / "Inspect-NativeDialogControls.ps1").read_text("utf-8")
        win32 = (ROOT / "scripts" / "Inspect-SaveDialogProvider.ps1").read_text("utf-8")
        qualifier = (ROOT / "scripts" / "Invoke-SaveProviderQualification.ps1").read_text("utf-8")
        self.assertIn("--inspect-owned-hwnd-ids", source)
        self.assertIn("INSPECT_OWNED_HWND_REQUIRES_CAPTURE_CONTROLS", source)
        self.assertIn("[switch]$IncludeNativeInterop", uia)
        self.assertIn("[switch]$CaptureChildControls", win32)
        self.assertIn("GetDlgCtrlID", win32)
        self.assertIn("GetWindowThreadProcessId", win32)
        self.assertIn("[switch]$InspectOwnedHwndIds", qualifier)
        self.assertIn("OWNED_SAVE_HWND_BRIDGE_HOLD", qualifier)
        for text in (source, uia, win32, qualifier):
            for forbidden in ("Read-Host", "SendInput", "SendKeys",
                              "SetValue(", "BM_CLICK", "WM_SETTEXT",
                              "taskkill", "Stop-Process"):
                self.assertNotIn(forbidden, text)


if __name__ == "__main__":
    unittest.main()
