"""Independent API acceptance check for restart and FIFO invariants."""

import json
import os
import socket
import sqlite3
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[2]
API_DIR = ROOT / "apps" / "api"
FIXTURE_PATH = ROOT / "docs" / "fixtures" / "demo.json"

EXPECTED_DEC7 = [
    {
        "product_id": 1,
        "quantity": 1,
        "value": 100000,
        "average_unit_cost": 100000,
        "batches": [
            {
                "date": "2026-12-03",
                "quantity": 1,
                "unit_cost": 100000,
                "value": 100000,
            }
        ],
    },
    {
        "product_id": 2,
        "quantity": 3,
        "value": 180000,
        "average_unit_cost": 60000,
        "batches": [
            {
                "date": "2026-12-04",
                "quantity": 3,
                "unit_cost": 60000,
                "value": 180000,
            }
        ],
    },
]


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def request_json(port: int, path: str):
    with urllib.request.urlopen(f"http://127.0.0.1:{port}{path}") as response:
        assert response.status == 200, (path, response.status)
        return json.load(response)


def wait_for_health(process: subprocess.Popen[str], port: int) -> None:
    deadline = time.monotonic() + 15
    last_error: Exception | None = None
    while time.monotonic() < deadline:
        if process.poll() is not None:
            stdout, stderr = process.communicate()
            raise AssertionError(f"API exited early:\n{stdout}\n{stderr}")
        try:
            assert request_json(port, "/api/health") == {"status": "ok"}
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


def strip_batch_ids(items: list[dict]) -> list[dict]:
    result = []
    for item in items:
        assert item["quantity"] > 0
        batches = []
        for batch in item["batches"]:
            assert isinstance(batch["batch_id"], int) and batch["batch_id"] > 0
            batches.append(
                {
                    "date": batch["date"],
                    "quantity": batch["quantity"],
                    "unit_cost": batch["unit_cost"],
                    "value": batch["value"],
                }
            )
        result.append({**item, "batches": batches})
    return result


def table_counts(database_path: Path) -> dict[str, int]:
    with sqlite3.connect(database_path) as connection:
        tables = [
            "products",
            "marketplaces",
            "marketplace_products",
            "purchase_batches",
            "sales",
            "expenses",
            "sale_allocations",
        ]
        return {
            table: connection.execute(f"SELECT count(*) FROM {table}").fetchone()[0]
            for table in tables
        }


def assert_fifo_invariants(database_path: Path) -> None:
    with sqlite3.connect(database_path) as connection:
        for sale_id, quantity, allocated, mismatched_prices in connection.execute(
            """
            SELECT sales.id, sales.quantity,
                   coalesce(sum(sale_allocations.quantity), 0),
                   sum(
                       CASE WHEN sale_allocations.id IS NOT NULL
                            AND sale_allocations.unit_cost != purchase_batches.unit_cost
                       THEN 1 ELSE 0 END
                   )
            FROM sales
            LEFT JOIN sale_allocations
                   ON sale_allocations.sale_id = sales.id
            LEFT JOIN purchase_batches
                   ON purchase_batches.id = sale_allocations.purchase_batch_id
            GROUP BY sales.id
            ORDER BY sales.id
            """
        ):
            assert allocated == quantity, (sale_id, allocated, quantity)
            assert mismatched_prices == 0, sale_id

        for batch_id, remaining in connection.execute(
            """
            SELECT purchase_batches.id,
                   purchase_batches.quantity - coalesce(
                       (SELECT sum(sale_allocations.quantity)
                        FROM sale_allocations
                        WHERE sale_allocations.purchase_batch_id = purchase_batches.id),
                       0
                   )
            FROM purchase_batches
            ORDER BY purchase_batches.id
            """
        ):
            assert remaining >= 0, (batch_id, remaining)

        purchased = {
            product_id: (quantity, value)
            for product_id, quantity, value in connection.execute(
                """
                SELECT product_id, sum(quantity), sum(quantity * unit_cost)
                FROM purchase_batches
                GROUP BY product_id
                """
            )
        }
        allocated = {
            product_id: (quantity, value)
            for product_id, quantity, value in connection.execute(
                """
                SELECT marketplace_products.product_id,
                       coalesce(sum(sale_allocations.quantity), 0),
                       coalesce(
                           sum(sale_allocations.quantity * sale_allocations.unit_cost),
                           0
                       )
                FROM sale_allocations
                JOIN sales ON sales.id = sale_allocations.sale_id
                JOIN marketplace_products
                     ON marketplace_products.id = sales.marketplace_product_id
                GROUP BY marketplace_products.product_id
                """
            )
        }
        remaining = {
            product_id: (quantity, value)
            for product_id, quantity, value in connection.execute(
                """
                SELECT purchase_batches.product_id,
                       sum(
                           purchase_batches.quantity
                           - coalesce(allocated.quantity, 0)
                       ),
                       sum(
                           (
                               purchase_batches.quantity
                               - coalesce(allocated.quantity, 0)
                           ) * purchase_batches.unit_cost
                       )
                FROM purchase_batches
                LEFT JOIN (
                    SELECT purchase_batch_id, sum(quantity) AS quantity
                    FROM sale_allocations
                    GROUP BY purchase_batch_id
                ) AS allocated
                    ON allocated.purchase_batch_id = purchase_batches.id
                GROUP BY purchase_batches.product_id
                """
            )
        }

        for product_id in purchased.keys() | allocated.keys() | remaining.keys():
            bought_quantity, bought_value = purchased.get(product_id, (0, 0))
            sold_quantity, sold_value = allocated.get(product_id, (0, 0))
            left_quantity, left_value = remaining.get(product_id, (0, 0))
            assert bought_quantity == sold_quantity + left_quantity, product_id
            assert bought_value == sold_value + left_value, product_id


def main() -> None:
    with TemporaryDirectory(prefix="expim-qa-restart-") as directory:
        temp_dir = Path(directory).resolve()
        database_path = temp_dir / "restart.sqlite3"
        assert not database_path.exists()
        assert database_path.parent == temp_dir
        assert temp_dir != ROOT
        # Isolation is confirmed before any direct database write below.
        print(f"isolated database: {database_path}")

        database_url = f"sqlite:///{database_path}"
        port = free_port()
        process = start_api(database_url, port)
        try:
            wait_for_health(process, port)
            fixture = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
            assert request_json(port, "/api/products") == fixture["products"]
            initial_inventory = request_json(
                port, "/api/inventory?date_to=2026-12-07"
            )
            assert strip_batch_ids(initial_inventory) == EXPECTED_DEC7
            assert_fifo_invariants(database_path)
            baseline_counts = table_counts(database_path)
            assert baseline_counts == {
                "products": 2,
                "marketplaces": 2,
                "marketplace_products": 4,
                "purchase_batches": 3,
                "sales": 3,
                "expenses": 9,
                "sale_allocations": 4,
            }
            stop_api(process)
            process = start_api(database_url, port)
            wait_for_health(process, port)
            assert request_json(port, "/api/products") == fixture["products"]
            assert (
                strip_batch_ids(request_json(port, "/api/inventory"))
                == EXPECTED_DEC7
            )
            assert table_counts(database_path) == baseline_counts
            stop_api(process)

            with sqlite3.connect(database_path) as connection:
                connection.execute(
                    """
                    INSERT INTO purchase_batches
                        (product_id, date, quantity, unit_cost)
                    VALUES (1, '2026-12-08', 1, 12345)
                    """
                )
            assert_fifo_invariants(database_path)

            process = start_api(database_url, port)
            wait_for_health(process, port)
            assert request_json(port, "/api/products") == fixture["products"]
            assert (
                strip_batch_ids(request_json(port, "/api/inventory?date_to=2026-12-07"))
                == EXPECTED_DEC7
            )
            inventory_dec8 = strip_batch_ids(
                request_json(port, "/api/inventory?date_to=2026-12-08")
            )
            assert inventory_dec8 == [
                {
                    "product_id": 1,
                    "quantity": 2,
                    "value": 112345,
                    "average_unit_cost": 56173,
                    "batches": [
                        {
                            "date": "2026-12-03",
                            "quantity": 1,
                            "unit_cost": 100000,
                            "value": 100000,
                        },
                        {
                            "date": "2026-12-08",
                            "quantity": 1,
                            "unit_cost": 12345,
                            "value": 12345,
                        },
                    ],
                },
                EXPECTED_DEC7[1],
            ]
            expected_counts = dict(baseline_counts)
            expected_counts["purchase_batches"] = 4
            assert table_counts(database_path) == expected_counts
            assert_fifo_invariants(database_path)
            print("restart and FIFO invariants passed")
        finally:
            if process.poll() is None:
                stop_api(process)


if __name__ == "__main__":
    main()
