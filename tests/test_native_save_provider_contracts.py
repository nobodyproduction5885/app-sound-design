"""Synthetic, side-effect-free contracts for an owned Save provider read-only probe."""
import ast
import importlib.util
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "probe_native_save_provider.py"
PS = ROOT / "scripts" / "Inspect-SaveDialogProvider.ps1"
spec = importlib.util.spec_from_file_location("sound_save_provider_probe", SCRIPT)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def view(name, *, nodes=2, win32=2, direct=0, value=0, invoke=0):
    return {
        "View": name, "Nodes": nodes, "Win32": win32, "DirectUI": direct,
        "Other": nodes - win32 - direct,
        "ValuePatterns": value, "InvokePatterns": invoke,
        "Truncated": False, "ProviderErrors": 0, "ForeignProcessNodes": 0,
    }


def payload(pid=123):
    return {
        "Schema": module.PROBE_SCHEMA,
        "Status": "PASS_READ_ONLY",
        "DialogPid": pid, "ExpectedTitle": module.SAVE_TITLE,
        "SampleCount": 3, "PrivateNamesAndPaths": "NOT_COLLECTED",
        "UiAction": "NONE",
        "Samples": [
            {
                "Sequence": i, "ElapsedMs": i * 1000 + 20,
                "ChildWindows": {"Nodes": 4, "Truncated": False,
                                 "ForeignProcessNodes": 0},
                "Views": [view("Raw"), view("Control"), view("Content")],
            }
            for i in range(3)
        ],
    }


class SaveProviderProbeTests(unittest.TestCase):
    def test_exact_save_dialog_only(self):
        self.assertEqual(module.SAVE_TITLE,
                         "Export to a new file (existing files are not replaced)")
        self.assertEqual(module.PROBE_SCHEMA, "nw.sound-save-uia-provider-probe/v1")
        self.assertNotIn("Open project", SCRIPT.read_text(encoding="utf-8"))

    def test_accepts_structural_snapshots_without_claiming_file_selection(self):
        outcome = module.validate_probe(payload(), 123)
        self.assertEqual(len(outcome["samples"]), 3)
        self.assertFalse(outcome["actionable_patterns_ever_observed"])
        self.assertEqual(outcome["root_cause"], "UNDETERMINED")

    def test_distinguishes_late_directui_without_inferring_root_cause(self):
        data = payload()
        data["Samples"][2]["Views"][0] = view(
            "Raw", nodes=3, win32=2, direct=1, value=1)
        outcome = module.validate_probe(data, 123)
        self.assertTrue(outcome["directui_ever_observed"])
        self.assertTrue(outcome["actionable_patterns_ever_observed"])
        self.assertEqual(outcome["root_cause"], "UNDETERMINED")

    def test_rejects_foreign_processes_truncation_and_missing_view(self):
        for field, value in (("ForeignProcessNodes", 1), ("Truncated", True)):
            data = payload()
            data["Samples"][0]["Views"][0][field] = value
            with self.assertRaises(RuntimeError):
                module.validate_probe(data, 123)
        broken = payload()
        broken["Samples"][1]["Views"] = broken["Samples"][1]["Views"][:2]
        with self.assertRaises(RuntimeError):
            module.validate_probe(broken, 123)

    def test_rejects_foreign_hwnd_or_inconsistent_framework_counts(self):
        data = payload()
        data["Samples"][0]["ChildWindows"]["ForeignProcessNodes"] = 1
        with self.assertRaises(RuntimeError):
            module.validate_probe(data, 123)
        data = payload()
        data["Samples"][0]["Views"][0]["Win32"] = 10
        with self.assertRaises(RuntimeError):
            module.validate_probe(data, 123)

    def test_no_unapproved_ui_actions_or_general_process_termination(self):
        script = SCRIPT.read_text(encoding="utf-8")
        ps = PS.read_text(encoding="utf-8")
        parsed = ast.parse(script)
        forbidden = {"input", "SendInput", "SetValue", "taskkill", "PopenShell"}
        for node in ast.walk(parsed):
            if isinstance(node, ast.Call):
                called = (node.func.id if isinstance(node.func, ast.Name)
                          else node.func.attr if isinstance(node.func, ast.Attribute)
                          else None)
                self.assertNotIn(called, forbidden)
        for token in ("Read-Host", "SendKeys", "SetValue(", "keybd_event",
                      "mouse_event", "Stop-Process", "taskkill", "SendInput"):
            self.assertNotIn(token, ps)
        self.assertIn("ControlViewWalker", ps)
        self.assertIn("ContentViewWalker", ps)
        self.assertIn("RawViewWalker", ps)
        self.assertIn("GetWindowThreadProcessId", ps)
        self.assertIn("ExactSpelling=true", ps)
        # PowerShell automatic variables are case-insensitive and read-only.
        # Both helper scopes must use a distinct PID output parameter name.
        self.assertNotRegex(ps, r"(?i)\$(?:pid|host)\b")
        self.assertIn("$ObservedProcessId", ps)


if __name__ == "__main__":
    unittest.main()
