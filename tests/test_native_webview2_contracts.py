"""Pure source-contract tests for the native WebView2 acceptance runner.

No Playwright, native app, browser, dialog, profile or data access.
"""
import importlib.util
import pathlib
import unittest

SCRIPT = pathlib.Path(__file__).resolve().parents[1] / "scripts" / "accept_native_webview2.py"
SPEC = importlib.util.spec_from_file_location("nw_native_webview2_acceptance", SCRIPT)
module = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(module)


class NativeWebView2ContractTests(unittest.TestCase):
    def test_tauri_local_origins_only(self):
        self.assertTrue(module.trusted_page_url("http://tauri.localhost/"))
        self.assertTrue(module.trusted_page_url("tauri://localhost/index.html"))
        self.assertFalse(module.trusted_page_url("https://example.org/"))
        self.assertFalse(module.trusted_page_url("http://127.0.0.1:3179/"))
        self.assertFalse(module.trusted_page_url("https://tauri.localhost.evil.org/"))
        self.assertFalse(module.trusted_page_url("edge://newtab/"))

    def test_dialog_titles_only_from_native_bridge(self):
        self.assertEqual(module.OPEN_TITLE, "Choose a Sound Design source")
        self.assertEqual(module.SAVE_TITLE,
                         "Export to a new file (existing files are not replaced)")
        with self.assertRaises(ValueError):
            module.cancel_owned_file_dialog(12, "Open")

    def test_no_default_live_acceptance_mode(self):
        self.assertEqual(module.ALLOWED_MODES, ("discover", "cancel"))
        self.assertEqual(module.SOURCE_EXE_SHA256,
                         "E1D3E7B89FFFF4323584DF09168EDCBC5D5EA685BD2D1C2CF4BB09AD2D5B7531")

    def test_no_human_attestation_or_global_debug_mutation(self):
        source = SCRIPT.read_text(encoding="utf-8")
        self.assertNotIn("input(", source)
        self.assertNotIn("Read-Host", source)
        self.assertNotIn("reg add", source)
        self.assertNotIn("taskkill", source)
        self.assertNotIn("process.kill", source)
        self.assertIn("WEBVIEW2_USER_DATA_FOLDER", source)
        self.assertIn("--remote-debugging-address=127.0.0.1", source)


if __name__ == "__main__":
    unittest.main()
