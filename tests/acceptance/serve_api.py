"""Start the E2E server with a fresh database path for this run."""

import os
from pathlib import Path
from tempfile import TemporaryDirectory

import uvicorn

if __name__ == "__main__":
    with TemporaryDirectory(prefix="expim-e2e-") as directory:
        temp_dir = Path(directory).resolve()
        database_path = temp_dir / "e2e.sqlite3"
        repository_root = Path(__file__).resolve().parents[2]
        assert temp_dir != repository_root
        assert repository_root not in temp_dir.parents
        assert not database_path.exists()
        print(f"E2E isolated database: {database_path}", flush=True)
        os.environ["EXPIM_DATABASE_URL"] = f"sqlite:///{database_path}"
        uvicorn.run("app.main:app", app_dir=".", host="127.0.0.1", port=18000)
