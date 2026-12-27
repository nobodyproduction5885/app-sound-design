"""Pure safety contracts for scoped, read-only settled Save UIA control maps."""
import importlib.util
import json
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "probe_native_save_provider.py"
INSPECTOR = ROOT / "scripts" / "Inspect-NativeDialogControls.ps1"
QUALIFIER = ROOT / "scripts" / "Invoke-SaveProviderQualification.ps1"
SPEC = importlib.util.spec_from_file_location("sound_settled_save_controls", SCRIPT)
module = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(module)


def sample():
    title = module.SAVE_TITLE
    return {
        "Schema": "nw.sound-native-dialog-uia/v1", "DialogPid": 123,
        "DialogHandle": 999, "ExpectedTitle": title, "RootName": title,
        "Truncated": False, "ProviderErrors": 0, "ElementCount": 3,
        "Elements": [
            {"Index": 0, "ParentIndex": -1, "Depth": 0,
             "Type": "ControlType.Window", "ProcessId": 123, "Enabled": True,
             "Offscreen": False, "SupportsValuePattern": False,
             "SupportsInvokePattern": False, "Name": title},
            {"Index": 1, "ParentIndex": 0, "Depth": 1,
             "Type": "ControlType.Edit", "ProcessId": 123, "Enabled": True,
             "Offscreen": False, "SupportsValuePattern": True,
             "SupportsInvokePattern": False, "AutomationId": "Secret-My-File",
             "ClassName": "UIProperty", "Name": "C:\\Private\\Recording.wav"},
            {"Index": 2, "ParentIndex": 0, "Depth": 1,
             "Type": "ControlType.Button", "ProcessId": 123, "Enabled": True,
             "Offscreen": False, "SupportsValuePattern": False,
             "SupportsInvokePattern": True, "AutomationId": "1",
             "ClassName": "Button3d", "Name": "Secret Project Title"},
        ],
    }


class SaveControlTreeContracts(unittest.TestCase):
    def test_structural_candidates_redact_names_and_private_ids(self):
        result = module.settled_control_summary(sample(), 123, 999)
        self.assertEqual(result["nodes"], 3)
        self.assertEqual(result["candidate_count"], 2)
        self.assertEqual(result["visible_enabled_candidates"][0]["parent_index"], 0)
        self.assertEqual(result["visible_enabled_candidates"][0]["automation_id"], "[redacted]")
        self.assertEqual(result["visible_enabled_candidates"][1]["automation_id"], "1")
        self.assertEqual(result["safe_selection"], "NOT_ESTABLISHED")
        self.assertNotIn("Secret", json.dumps(result))
        self.assertNotIn("Recording", json.dumps(result))

    def test_foreign_node_and_wrong_dialog_identity_fail_closed(self):
        data = sample()
        data["Elements"][1]["ProcessId"] = 44
        with self.assertRaisesRegex(RuntimeError, "Foreign"):
            module.settled_control_summary(data, 123, 999)
        data = sample()
        data["RootName"] = "Unexpected"
        with self.assertRaisesRegex(RuntimeError, "identity"):
            module.settled_control_summary(data, 123, 999)
        with self.assertRaisesRegex(RuntimeError, "identity"):
            module.settled_control_summary(sample(), 123, 1000)

    def test_invalid_ancestry_or_cycle_refused(self):
        data = sample()
        data["Elements"][1]["ParentIndex"] = 1
        with self.assertRaisesRegex(RuntimeError, "ancestry"):
            module.settled_control_summary(data, 123, 999)
        data = sample()
        data["Elements"][2]["Depth"] = 2
        with self.assertRaisesRegex(RuntimeError, "ancestry"):
            module.settled_control_summary(data, 123, 999)

    def test_partial_tree_or_missing_patterns_refused(self):
        data = sample()
        data["Truncated"] = True
        with self.assertRaisesRegex(RuntimeError, "completeness"):
            module.settled_control_summary(data, 123, 999)
        data = sample()
        data["Elements"][2]["SupportsInvokePattern"] = False
        with self.assertRaisesRegex(RuntimeError, "missing observed"):
            module.settled_control_summary(data, 123, 999)

    def test_product_helpers_use_read_only_controls_and_optional_gate(self):
        ps = INSPECTOR.read_text(encoding="utf-8")
        runner = SCRIPT.read_text(encoding="utf-8")
        qualifier = QUALIFIER.read_text(encoding="utf-8")
        self.assertIn("ParentIndex", ps)
        self.assertIn("Index=[int]$CurrentIndex", ps)
        self.assertIn('parser.add_argument("--capture-controls", action="store_true")', runner)
        self.assertIn("[switch]$CaptureControls", qualifier)
        self.assertIn("SETTLED_SAVE_CONTROL_TREE_READ_ONLY", runner)
        for text in (ps, qualifier):
            for forbidden in ("Read-Host", "SendInput", "SendKeys", "SetValue(",
                              "taskkill", "Stop-Process"):
                self.assertNotIn(forbidden, text)


if __name__ == "__main__":
    unittest.main()
