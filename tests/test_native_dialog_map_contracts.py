"""Pure, no-native-side-effect contracts for dialog UIA mapping."""
import ast
import importlib.util
import pathlib
import tempfile
import unittest
from unittest import mock

SCRIPT=pathlib.Path(__file__).resolve().parents[1]/"scripts"/"inspect_native_dialog_controls.py"
SPEC=importlib.util.spec_from_file_location("sound_dialog_map",SCRIPT)
module=importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(module)


class NativeDialogMappingTests(unittest.TestCase):
    def test_expected_dialog_labels(self):
        self.assertEqual(module.DIALOG_CASES,(
            ("open","Open project","Choose a Sound Design source"),
            ("save","Save portable copy",
             "Export to a new file (existing files are not replaced)")
        ))

    def test_accepts_synthetic_complete_receipt(self):
        pid=123
        title="Choose a Sound Design source"
        payload={
            "Schema":"nw.sound-native-dialog-uia/v1",
            "DialogPid":pid,"ExpectedTitle":title,"RootName":title,
            "Truncated":False,"ProviderErrors":0,"ElementCount":1,
            "Elements":[{"ProcessId":pid,"SupportsValuePattern":True,
                         "SupportsInvokePattern":False}]
        }
        result=module.verify_inventory(payload,pid,title)
        self.assertEqual(result["value_pattern_nodes"],1)
        self.assertEqual(result["foreign_provider_nodes"],0)

    def test_rejects_incomplete_and_foreign_root(self):
        pid=123
        title="Choose a Sound Design source"
        payload={
            "Schema":"nw.sound-native-dialog-uia/v1",
            "DialogPid":pid,"ExpectedTitle":title,"RootName":title,
            "Truncated":False,"ProviderErrors":0,"ElementCount":1,
            "Elements":[{"ProcessId":pid}]
        }
        for field,value in (("Truncated",True),("ProviderErrors",1),
                            ("RootName","Other window"),("DialogPid",777)):
            with self.assertRaises(RuntimeError):
                module.verify_inventory({**payload,field:value},pid,title)

    def test_named_existing_path_guard_preserves_reparse_refusal(self):
        with tempfile.TemporaryDirectory(prefix="nw-sound-safe-path-") as tmp:
            root=pathlib.Path(tmp)
            fixture=root/"real-python.exe"
            fixture.write_bytes(b"synthetic fixture only")
            module.require_ordinary_existing(fixture,"FIXTURE_EXECUTABLE",file=True)
            with self.assertRaisesRegex(RuntimeError,r"FIXTURE_EXECUTABLE=MISSING"):
                module.require_ordinary_existing(root/"missing.exe",
                                                 "FIXTURE_EXECUTABLE",file=True)
            with self.assertRaisesRegex(RuntimeError,r"FIXTURE_DIRECTORY=NOT_A_DIRECTORY"):
                module.require_ordinary_existing(fixture,"FIXTURE_DIRECTORY",file=False)
            with mock.patch.object(pathlib.Path,"is_symlink",return_value=True):
                with self.assertRaisesRegex(RuntimeError,r"FIXTURE_EXECUTABLE=REPARSE_POINT"):
                    module.require_ordinary_existing(fixture,
                                                     "FIXTURE_EXECUTABLE",file=True)

    def test_no_manual_or_unreviewed_input_emulation(self):
        source=SCRIPT.read_text(encoding="utf-8")
        # Forbid actual function/method calls, not explanatory docstring text.
        # In particular, the runner documents that SetValue is prohibited.
        parsed=ast.parse(source,filename=str(SCRIPT))
        prohibited={"input","SendInput","SetValue","taskkill"}
        for node in ast.walk(parsed):
            if not isinstance(node,ast.Call):
                continue
            target=node.func
            called=(target.id if isinstance(target,ast.Name)
                    else target.attr if isinstance(target,ast.Attribute)
                    else None)
            self.assertNotIn(called,prohibited)
        self.assertNotIn("Read-Host",source)
        self.assertNotIn("taskkill",source)
        self.assertIn("WEBVIEW2_USER_DATA_FOLDER",source)
        self.assertIn("subprocess.run",source)


if __name__=="__main__":
    unittest.main()
