"""Synthetic-only privacy and ownership contracts for settled Save lexical triage."""
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "triage_settled_save_controls.py"
SPEC = importlib.util.spec_from_file_location("nw_save_lexical_triage", SCRIPT)
module = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(module)

HEAD = module.EXACT_SOURCE_HEAD


def fixture_row(index, kind, name, aid="", klass="", parent=0, value=False, invoke=False):
    return {
        "Index": index, "ParentIndex": parent, "Depth": 0 if index == 0 else 1,
        "Type": kind, "Name": name, "AutomationId": aid, "ClassName": klass,
        "ProcessId": 99, "Enabled": True, "Offscreen": False,
        "SupportsValuePattern": value, "SupportsInvokePattern": invoke,
    }


def make_raw():
    title = module.native_probe.SAVE_TITLE
    rows = [
        fixture_row(0, "ControlType.Window", title, parent=-1),
        fixture_row(1, "ControlType.Edit", "File name:", "1148", "Edit", value=True),
        fixture_row(2, "ControlType.Button", "Save", "1", "Button", invoke=True),
        fixture_row(3, "ControlType.Edit", "C:\\Private\\Audio.wav",
                    "System.ItemNameDisplay", "UIProperty", value=True),
        fixture_row(4, "ControlType.Edit", "Search", "", "SearchEditBox", value=True),
    ]
    return {
        "Schema": "nw.sound-native-dialog-uia/v1",
        "DialogPid": 99, "DialogHandle": 567,
        "ExpectedTitle": title, "RootName": title,
        "Truncated": False, "ProviderErrors": 0,
        "ElementCount": len(rows), "Elements": rows,
    }


def complete_receipt():
    return {
        "schema": module.RECEIPT_SCHEMA,
        "source_head": HEAD, "status": "PASS", "owned_pid": 99,
        "exe_sha256": module.native_probe.native.SOURCE_EXE_SHA256,
        "cleanup": "GRACEFUL", "cdp_endpoint_closed": True,
        "workspace_unchanged": True, "file_selection": "NOT_TESTED",
        "checks": ["SETTLED_SAVE_CONTROL_TREE_READ_ONLY"],
        "save_probe": {
            "samples": module.native_probe.validate_probe(make_views(), 99)["samples"],
            "settled_controls": {
                "nodes": 5, "candidate_count": 4,
                "safe_selection": "NOT_ESTABLISHED"
            }
        }
    }


def make_views():
    title = module.native_probe.SAVE_TITLE
    return {
        "Schema": module.native_probe.PROBE_SCHEMA,
        "Status": "PASS_READ_ONLY", "DialogPid": 99,
        "DialogHandle": 567,
        "ExpectedTitle": title, "SampleCount": 3,
        "PrivateNamesAndPaths": "NOT_COLLECTED", "UiAction": "NONE",
        "Samples": [
            {
                "Sequence": i, "ElapsedMs": i * 700 + 10,
                "ChildWindows": {"Nodes": 4, "ForeignProcessNodes": 0,
                                 "Truncated": False},
                "Views": [
                    {"View": label, "Nodes": 2, "Win32": 2, "DirectUI": 0,
                     "Other": 0, "ValuePatterns": 0, "InvokePatterns": 0,
                     "ForeignProcessNodes": 0, "Truncated": False,
                     "ProviderErrors": 0}
                    for label in ("Raw", "Control", "Content")
                ],
            }
            for i in range(3)
        ],
    }


class SaveLexicalEvidenceTests(unittest.TestCase):
    def test_identifies_narrow_standard_labels_without_authorizing_input(self):
        result = module.classify_controls(make_raw()["Elements"])
        self.assertEqual(result["filename_field_status"], "ONE_UNVERIFIED_CANDIDATE")
        self.assertEqual(result["save_button_status"], "ONE_UNVERIFIED_CANDIDATE")
        self.assertFalse(result["selection_authorized"])
        self.assertNotIn("Private", json.dumps(result))
        self.assertNotIn("Audio.wav", json.dumps(result))

    def test_known_filename_control_id_is_not_discarded_as_metadata(self):
        data = make_raw()
        data["Elements"][1]["ClassName"] = "UIProperty"
        result = module.classify_controls(data["Elements"])
        self.assertEqual(result["filename_field_status"],
                         "ONE_UNVERIFIED_CANDIDATE")
        self.assertTrue(any(x["index"] == 1
                            for x in result["recognized_controls"]))

    def test_metadata_and_search_are_excluded(self):
        report = module.classify_controls(make_raw()["Elements"])
        self.assertEqual(report["excluded_search_box_nodes"], 1)
        self.assertEqual(report["excluded_file_list_metadata_edits"], 1)
        self.assertTrue(all(x["index"] not in (3, 4)
                            for x in report["recognized_controls"]))

    def test_unrecognized_private_names_are_not_reflected(self):
        data = make_raw()
        data["Elements"][1]["Name"] = "C:\\Personal\\TopSecret.wav"
        data["Elements"][1]["AutomationId"] = "custom-private-path"
        report = module.classify_controls(data["Elements"])
        self.assertEqual(report["filename_field_status"], "NOT_IDENTIFIED")
        self.assertNotIn("TopSecret", json.dumps(report))

    def test_duplicate_std_file_fields_are_ambiguous(self):
        data = make_raw()
        extra = fixture_row(5, "ControlType.Edit", "File name:",
                            "FileNameTextBox", "Edit", value=True)
        data["Elements"].append(extra)
        report = module.classify_controls(data["Elements"])
        self.assertEqual(report["filename_field_status"], "MULTIPLE_UNVERIFIED")

    def test_complete_receipts_are_scoped_and_read_only(self):
        with tempfile.TemporaryDirectory(prefix="nw-save-lexical-test-") as temp:
            root = Path(temp)
            for name, obj in (
                ("save-provider-result.json", complete_receipt()),
                ("save-provider-snapshots.json", make_views()),
                ("save-dialog-uia-settled.json", make_raw()),
            ):
                (root / name).write_text(json.dumps(obj), encoding="utf8")
            result = module.classify_evidence(root, HEAD)
            self.assertEqual(result["status"], "PASS_READ_ONLY_CLASSIFICATION")
            self.assertEqual(result["uia_nodes"], 5)
            self.assertFalse(result["native_launched"])
            self.assertEqual(result["safe_file_selection"], "NOT_ESTABLISHED")
            self.assertNotIn("Private", json.dumps(result))
            bad = complete_receipt()
            bad["workspace_unchanged"] = False
            (root / "save-provider-result.json").write_text(json.dumps(bad))
            with self.assertRaisesRegex(ValueError, "NOT_QUALIFIED"):
                module.classify_evidence(root, HEAD)

    def test_snapshot_handle_mismatch_and_malformed_map_fail_closed(self):
        with tempfile.TemporaryDirectory(prefix="nw-save-crossreceipt-") as temp:
            root = Path(temp)
            documents = {
                "save-provider-result.json": complete_receipt(),
                "save-provider-snapshots.json": make_views(),
                "save-dialog-uia-settled.json": make_raw(),
            }
            documents["save-provider-snapshots.json"]["DialogHandle"] = 1234
            for name, doc in documents.items():
                (root / name).write_text(json.dumps(doc), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "HANDLE_MISMATCH"):
                module.classify_evidence(root, HEAD)
            documents["save-provider-snapshots.json"]["DialogHandle"] = 567
            documents["save-provider-result.json"]["save_probe"]["settled_controls"] = []
            for name, doc in documents.items():
                (root / name).write_text(json.dumps(doc), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "RECEIPT_MISMATCH"):
                module.classify_evidence(root, HEAD)

    def test_rejects_missing_evidence_and_unreviewed_source_head(self):
        with tempfile.TemporaryDirectory(prefix="nw-save-evidence-") as temp:
            root = Path(temp)
            with self.assertRaisesRegex(ValueError, "MISSING_OR_UNREADABLE"):
                module.read_json(root / "missing.json")
            with self.assertRaisesRegex(ValueError, "UNEXPECTED_SOURCE_HEAD"):
                module.classify_evidence(root, "0" * 40)


if __name__ == "__main__":
    unittest.main()
