"""Start the E2E server with a fresh database path for this run."""

import os
from pathlib import Path
from tempfile import TemporaryDirectory

import uvicorn

if __name__ == "__main__":
    with TemporaryDirectory(prefix="expim-e2e-") as directory:
        os.environ["EXPIM_DATABASE_URL"] = f"sqlite:///{Path(directory) / 'e2e.sqlite3'}"
        uvicorn.run("app.main:app", app_dir=".", host="127.0.0.1", port=18000)
