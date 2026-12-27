"""Pure synthetic tests for read-only evidence classification."""
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "triage_native_dialog_evidence.py"
SPEC = importlib.util.spec_from_file_location("nw_sound_evidence_triage", SCRIPT)
app = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(app)


def fragment(label, pid=100):
    title = app.EXPECTED[label][0]
    return {
        "Schema": app.SCHEMA, "DialogPid": pid, "DialogHandle": 999,
        "RootName": title, "ExpectedTitle": title, "Truncated": False,
        "ProviderErrors": 0, "ElementCount": 2,
        "Elements": [
            {"Type": "ControlType.Window", "Framework": "Win32",
             "ClassName": "#32770", "AutomationId": "",
             "Name": title, "ProcessId": pid, "Enabled": True,
             "Offscreen": False, "SupportsValuePattern": False,
             "SupportsInvokePattern": False},
            {"Type": "ControlType.Edit" if label == "open" else "ControlType.Pane",
             "Framework": "DirectUI" if label == "open" else "Win32",
             "ClassName": "UIProperty" if label == "open" else "HWNDView",
             "AutomationId": "Private-File-123.wav",
             "Name": "C:\\\\Private\\\\Secret.wav", "ProcessId": pid,
             "Enabled": True, "Offscreen": False,
             "SupportsValuePattern": label == "open",
             "SupportsInvokePattern": False},
        ],
    }


class NativeDialogTriageTests(unittest.TestCase):
    def test_open_candidate_is_not_authorized_for_input(self):
        result = app.inspect(fragment("open"), "open", 100)
        self.assertEqual(result["value_pattern_nodes"], 1)
        self.assertEqual(result["candidate_count"], 1)
        self.assertEqual(result["visible_enabled_control_candidates"][0]["platform_automation_id"], "[redacted]")
        self.assertNotIn("Secret", json.dumps(result))

    def test_save_win32_only_is_not_causal_explanation(self):
        result = app.inspect(fragment("save"), "save", 100)
        self.assertEqual(result["provider_observation"], "WIN32_ONLY_NO_ACTIONABLE_PATTERNS")
        self.assertEqual(result["invoke_pattern_nodes"], 0)
        # A malformed accessibility provider may return filenames in metadata.
        poisoned = fragment("save")
        poisoned["Elements"][1]["Framework"] = "C:\\\\Private\\\\Framework"
        result = app.inspect(poisoned, "save", 100)
        self.assertNotIn("Private", json.dumps(result))

    def test_foreign_nodes_and_partial_receipts_fail(self):
        mixed = fragment("open")
        mixed["Elements"][1]["ProcessId"] = 200
        with self.assertRaisesRegex(ValueError, "FOREIGN_PROVIDER"):
            app.inspect(mixed, "open", 100)
        incomplete = fragment("save")
        incomplete["Truncated"] = True
        with self.assertRaisesRegex(ValueError, "UNQUALIFIED_SAVE"):
            app.inspect(incomplete, "save", 100)

    def test_end_to_end_synthetic_receipts(self):
        with tempfile.TemporaryDirectory(prefix="sound-uia-triage-") as td:
            root = Path(td)
            for label in ("open", "save"):
                (root / f"{label}-dialog-uia.json").write_text(
                    json.dumps(fragment(label)), encoding="utf-8")
            (root / "dialog-map-result.json").write_text(json.dumps({
                "schema": app.FINAL_SCHEMA,
                "status": "PASS",
                "source_head": app.SOURCE_HEAD,
                "cleanup": "GRACEFUL",
                "cdp_endpoint_closed": True,
                "workspace_unchanged": True,
                "owned_pid": 100,
                "checks": [check for _, check in app.EXPECTED.values()],
            }), encoding="utf-8")
            result = app.triage(root, app.SOURCE_HEAD)
            self.assertEqual(result["status"], "PASS_READ_ONLY_CLASSIFICATION")
            self.assertEqual(result["save_provider_root_cause"], "UNDETERMINED")
            self.assertEqual(result["positive_file_selection"], "NOT_TESTED")
            self.assertNotIn("Private-File", json.dumps(result))

    def test_missing_or_linked_evidence_fails(self):
        with tempfile.TemporaryDirectory(prefix="sound-uia-safe-") as td:
            root = Path(td)
            with self.assertRaisesRegex(ValueError, "MISSING_OR_UNREADABLE"):
                app.read_receipt(root / "missing.json")
            target = root / "target.json"
            target.write_text("{}", encoding="utf-8")
            self.assertEqual(app.read_receipt(target), {})
            link = root / "alias.json"
            try:
                link.symlink_to(target)
            except OSError:
                return
            with self.assertRaisesRegex(ValueError, "LINKED"):
                app.read_receipt(link)


if __name__ == "__main__":
    unittest.main()
