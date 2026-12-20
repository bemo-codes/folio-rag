from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

import start_folio as launcher


class LauncherTests(TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name) / "Project with spaces"
        self.root.mkdir()

    def test_reuse_existing_environment(self):
        for name in (".venv", "venv", "RAGenv"):
            exe = self.root / name / "Scripts" / "python.exe"
            exe.parent.mkdir(parents=True)
            exe.touch()
            self.assertEqual(launcher.environment(self.root), exe)

    def test_preserve_config(self):
        target = self.root / ".env"
        target.write_text("CUSTOM=true")
        launcher.configure(self.root)
        self.assertEqual(target.read_text(), "CUSTOM=true")

    def test_first_config(self):
        (self.root / ".env.example").write_text("SECRET_KEY=replace-this-with-a-long-random-secret")
        launcher.configure(self.root)
        value = (self.root / ".env").read_text()
        self.assertNotIn("replace-this", value)
        self.assertGreater(len(value), 60)

    @patch("start_folio.subprocess.run")
    @patch("start_folio.get_json", return_value={"models": [{"name": "llama3.2:1b"}]})
    def test_existing_model_never_downloaded(self, request, run):
        launcher.check_model("http://localhost:11434/", "llama3.2:1b")
        request.assert_called_once_with("http://localhost:11434/api/tags")
        run.assert_not_called()

    @patch("start_folio.subprocess.run")
    @patch("start_folio.get_json", return_value={"models": []})
    def test_missing_model_requires_consent(self, request, run):
        with patch("builtins.input", return_value=""), self.assertRaises(RuntimeError):
            launcher.check_model("http://localhost:11434", "demo")
        run.assert_not_called()
        with patch("builtins.input", return_value="y"):
            launcher.check_model("http://localhost:11434", "demo")
        self.assertEqual(run.call_args.args[0], ["ollama", "pull", "demo"])

    @patch("start_folio.get_json", side_effect=OSError)
    def test_offline(self, request):
        with self.assertRaisesRegex(RuntimeError, "Open Ollama"):
            launcher.check_model("http://localhost:11434", "demo")

    def test_remote_provider(self):
        with self.assertRaisesRegex(RuntimeError, "loopback"):
            launcher.check_model("https://example.org","demo")
