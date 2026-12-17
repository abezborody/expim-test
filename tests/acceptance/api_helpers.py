"""Shared isolated FastAPI process helpers for independent acceptance checks."""

from __future__ import annotations

import json
import os
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[2]
API_DIR = ROOT / "apps" / "api"


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def wait_for_health(process: subprocess.Popen[str], port: int) -> None:
    deadline = time.monotonic() + 15
    last_error: Exception | None = None
    while time.monotonic() < deadline:
        if process.poll() is not None:
            stdout, stderr = process.communicate()
            raise AssertionError(f"API exited early:\n{stdout}\n{stderr}")
        try:
            with urllib.request.urlopen(
                f"http://127.0.0.1:{port}/api/health"
            ) as response:
                if (
                    response.status == 200
                    and json.load(response) == {"status": "ok"}
                ):
                    return
        except (OSError, urllib.error.URLError) as error:
            last_error = error
        time.sleep(0.05)
    raise AssertionError(f"API did not become healthy: {last_error}")


def start_api(database_url: str, port: int) -> subprocess.Popen[str]:
    env = os.environ.copy()
    env["EXPIM_DATABASE_URL"] = database_url
    return subprocess.Popen(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "app.main:app",
            "--host",
            "127.0.0.1",
            "--port",
            str(port),
        ],
        cwd=API_DIR,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )


def stop_api(process: subprocess.Popen[str]) -> None:
    process.terminate()
    try:
        process.communicate(timeout=10)
    except subprocess.TimeoutExpired:
        process.kill()
        process.communicate(timeout=10)


@contextmanager
def isolated_api(
    *,
    prefix: str,
    database_name: str,
    label: str,
    seed: Callable[[Path], None] | None = None,
) -> Iterator[tuple[int, Path]]:
    with TemporaryDirectory(prefix=prefix) as directory:
        temp_dir = Path(directory).resolve()
        database_path = temp_dir / database_name
        assert database_path.parent == temp_dir
        assert temp_dir != ROOT.resolve()
        assert ROOT.resolve() not in temp_dir.parents
        assert not database_path.exists()
        if seed is not None:
            seed(database_path)
        print(f"[{label}] isolated database: {database_path}")
        port = free_port()
        process = start_api(f"sqlite:///{database_path}", port)
        try:
            wait_for_health(process, port)
            yield port, database_path
        finally:
            if process.poll() is None:
                stop_api(process)
