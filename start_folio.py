"""Bootstrap Folio locally. Run Start-Folio.cmd from Windows Explorer or CMD."""
import importlib.metadata
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import sys
import threading
import time
from urllib.request import ProxyHandler, build_opener
from urllib.parse import urlsplit
import webbrowser

ROOT = Path(__file__).resolve().parent
LOCAL = {"127.0.0.1", "localhost", "::1"}
HTTP = build_opener(ProxyHandler({}))


def environment(root):
    for name in ("RAGenv", "venv", ".venv"):
        candidate = root / name / "Scripts" / "python.exe"
        if candidate.is_file():
            return candidate
    folder = root / "venv"
    if folder.exists():
        raise RuntimeError("venv is missing Scripts/python.exe. Check the existing folder before retrying.")
    if sys.version_info[:2] != (3, 11):
        raise RuntimeError("Use Start-Folio.cmd with Python 3.11 for first-time setup.")
    print("Creating a Python 3.11 environment...", flush=True)
    subprocess.run([sys.executable, "-m", "venv", str(folder)], check=True)
    (folder / ".folio-installing").touch()
    return folder / "Scripts" / "python.exe"


def configure(root):
    target = root / ".env"
    if not target.exists():
        template = (root / ".env.example").read_text(encoding="utf-8")
        with target.open("x", encoding="utf-8") as output:
            output.write(template.replace("replace-this-with-a-long-random-secret", secrets.token_urlsafe(48)))
        print("Created a local .env with a unique secret.")


def get_json(url, timeout=4):
    with HTTP.open(url, timeout=timeout) as response:
        return json.load(response)


def check_model(url, model):
    url = url.rstrip("/")
    if urlsplit(url).hostname not in LOCAL or urlsplit(url).scheme != "http":
        raise RuntimeError("Use a loopback Ollama HTTP address or follow the manual setup for remote providers.")
    try:
        installed = get_json(url + "/api/tags")["models"]
    except (OSError, ValueError, KeyError, TypeError) as error:
        raise RuntimeError("Open Ollama for Windows, check 'ollama list' and retry. Check OLLAMA_BASE_URL.") from error
    names = {item.get("name") for item in installed}
    if model in names or model + ":latest" in names:
        print("Ollama is reachable. Model installed:", model)
        return
    if input(f"{model} is missing. Download it with Ollama now? [y/N] ").strip().lower() not in ("y", "yes"):
        raise RuntimeError("Install the configured model before launching Folio.")
    subprocess.run(["ollama", "pull", model], check=True, env={**os.environ, "OLLAMA_HOST": url})


def open_when_ready(url):
    for _ in range(80):
        try:
            if get_json(url + "/healthz/", timeout=1) == {"status": "ok"}:
                webbrowser.open(url)
                return
        except (OSError, ValueError):
            pass
        time.sleep(0.25)


def main():
    os.chdir(ROOT)
    python = environment(ROOT)
    if Path(sys.executable).absolute() != python:
        return subprocess.call([str(python), str(ROOT / "start_folio.py")])
    marker = python.parent.parent / ".folio-installing"
    if marker.exists():
        print("Installing dependencies. The first download can take several minutes.", flush=True)
        subprocess.run([str(python), "-m", "pip", "install", "-r", "requirements.txt"], check=True)
        marker.unlink()
    print("Python:", python)
    for line in (ROOT / "requirements.txt").read_text().splitlines():
        package = line.split(">")[0].split("[")[0].strip()
        if package and not package.startswith("#"):
            try:
                importlib.metadata.version(package)
            except importlib.metadata.PackageNotFoundError as error:
                raise RuntimeError(f'Missing {package}. Run "{python}" -m pip install -r requirements.txt') from error

    configure(ROOT)
    from dotenv import load_dotenv
    load_dotenv(ROOT / ".env")
    if os.getenv("DATABASE_URL") or os.getenv("DEBUG", "true").lower() != "true":
        raise RuntimeError("This launcher is for local SQLite development only. Use the manual commands for this configuration.")
    if os.getenv("LLM_PROVIDER", "ollama").lower() != "ollama":
        raise RuntimeError("This launcher expects Ollama. Use the manual commands for a hosted provider.")
    os.environ["DJANGO_SETTINGS_MODULE"] = "ragassistant.settings"
    import django
    from django.conf import settings
    from django.core.management import call_command
    django.setup()
    check_model(settings.OLLAMA_BASE_URL, settings.OLLAMA_MODEL)
    with socket.socket() as probe:
        try:
            probe.bind(("127.0.0.1", 8000))
        except OSError as error:
            raise RuntimeError("Port 8000 is busy. Stop any earlier Django server with Ctrl+C before restarting.") from error
    call_command("check")
    call_command("migrate", interactive=False)
    url = "http://127.0.0.1:8000"
    print(f"Opening {url} when ready. Keep this window open. Stop Folio with Ctrl+C.", flush=True)
    threading.Thread(target=open_when_ready, args=(url,), daemon=True).start()
    call_command("runserver", "127.0.0.1:8000", use_reloader=False)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(0)
    except (RuntimeError, OSError, subprocess.CalledProcessError) as error:
        print("Folio setup stopped:", error, file=sys.stderr)
        sys.exit(1)
