"""Independent API acceptance checks for sale creation and shortage rollback."""

import json
import os
import socket
import sqlite3
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Barrier
from typing import Any

from reconciliation import assert_reconciliation

ROOT = Path(__file__).resolve().parents[2]
API_DIR = ROOT / "apps" / "api"
FIXTURE_PATH = ROOT / "docs" / "fixtures" / "demo.json"

TABLES = (
    "products",
    "marketplaces",
    "marketplace_products",
    "purchase_batches",
    "sales",
    "expenses",
    "sale_allocations",
)

BASELINE_SUMMARY = {
    "sold_quantity": 5,
    "revenue": 690000,
    "cost": 400000,
    "expenses": {
        "commission": 69000,
        "logistics": 27000,
        "advertising": 33000,
    },
    "expense_total": 129000,
    "profit": 161000,
    "margin_percent": "23.33",
    "expense_percent": "18.70",
    "stock_quantity": 4,
    "stock_value": 280000,
}

BASELINE_INVENTORY = [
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

BASELINE_SALES = {
    "2026-12-05": {
        "cost": 180000,
        "expenses": {"commission": 30000, "logistics": 10000, "advertising": 15000},
        "profit": 65000,
        "margin_percent": "21.67",
    },
    "2026-12-06": {
        "cost": 100000,
        "expenses": {"commission": 15000, "logistics": 5000, "advertising": 10000},
        "profit": 20000,
        "margin_percent": "13.33",
    },
    "2026-12-07": {
        "cost": 120000,
        "expenses": {"commission": 24000, "logistics": 12000, "advertising": 8000},
        "profit": 76000,
        "margin_percent": "31.67",
    },
}


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def request_json(
    port: int,
    path: str,
    *,
    method: str = "GET",
    payload: dict[str, Any] | None = None,
    params: dict[str, str] | None = None,
) -> tuple[int, Any]:
    query = f"?{urllib.parse.urlencode(params)}" if params else ""
    url = f"http://127.0.0.1:{port}{path}{query}"
    data = None
    headers = {}
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/json"
    request = urllib.request.Request(
        url, data=data, headers=headers, method=method
    )
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            body = response.read()
            return response.status, json.loads(body) if body else None
    except urllib.error.HTTPError as error:
        body = error.read()
        return error.code, json.loads(body) if body else None


def wait_for_health(process: subprocess.Popen[str], port: int) -> None:
    deadline = time.monotonic() + 15
    last_error: Exception | None = None
    while time.monotonic() < deadline:
        if process.poll() is not None:
            stdout, stderr = process.communicate()
            raise AssertionError(f"API exited early:\n{stdout}\n{stderr}")
        try:
            status, body = request_json(port, "/api/health")
            if status == 200 and body == {"status": "ok"}:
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


def run_scenario(name: str, check) -> None:
    with TemporaryDirectory(prefix=f"expim-qa-sale-{name}-") as directory:
        temp_dir = Path(directory).resolve()
        database_path = temp_dir / "sale.sqlite3"
        assert database_path.parent == temp_dir
        assert temp_dir != ROOT.resolve()
        assert ROOT.resolve() not in temp_dir.parents
        assert not database_path.exists()
        # Isolation is confirmed before the API process opens the database.
        print(f"[{name}] isolated database: {database_path}")
        port = free_port()
        process = start_api(f"sqlite:///{database_path}", port)
        try:
            wait_for_health(process, port)
            check(port, database_path)
            assert_reconciliation(port, get_body)
            print(f"[{name}] passed")
        finally:
            if process.poll() is None:
                stop_api(process)


def get_body(port: int, path: str, params: dict[str, str] | None = None) -> Any:
    status, body = request_json(port, path, params=params)
    assert status == 200, (path, params, status, body)
    return body


def strip_batch_ids(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    result = []
    for item in items:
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


def assert_demo_baseline(port: int) -> None:
    fixture = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
    assert get_body(port, "/api/products") == fixture["products"]
    assert get_body(port, "/api/analytics/summary") == BASELINE_SUMMARY
    assert (
        get_body(port, "/api/analytics/summary",
                 {"date_from": "2026-12-01", "date_to": "2026-12-07"})
        == BASELINE_SUMMARY
    )
    assert strip_batch_ids(
        get_body(port, "/api/inventory", {"date_to": "2026-12-07"})
    ) == BASELINE_INVENTORY

    operations = get_body(port, "/api/operations")
    assert len(operations) == 6
    assert [operation["kind"] for operation in operations] == [
        "purchase",
        "purchase",
        "purchase",
        "sale",
        "sale",
        "sale",
    ]
    purchase_ids = [
        operation["id"]
        for operation in operations
        if operation["kind"] == "purchase"
    ]
    sale_ids = [
        operation["id"] for operation in operations if operation["kind"] == "sale"
    ]
    assert len(set(purchase_ids)) == len(purchase_ids)
    assert len(set(sale_ids)) == len(sale_ids)
    assert purchase_ids == sorted(purchase_ids)
    assert sale_ids == sorted(sale_ids)
    assert [
        (operation["date"], operation["kind"], operation["product_id"])
        for operation in operations
    ] == [
        ("2026-12-01", "purchase", 1),
        ("2026-12-03", "purchase", 1),
        ("2026-12-04", "purchase", 2),
        ("2026-12-05", "sale", 1),
        ("2026-12-06", "sale", 1),
        ("2026-12-07", "sale", 2),
    ]
    purchases_by_id = {
        operation["id"]: operation
        for operation in operations
        if operation["kind"] == "purchase"
    }
    for sale in (item for item in operations if item["kind"] == "sale"):
        detail = get_body(port, f"/api/sales/{sale['id']}")
        expected = BASELINE_SALES[sale["date"]]
        assert detail["expenses"] == sale["expenses"]
        assert detail["metrics"]["cost"] == expected["cost"]
        assert detail["metrics"]["expenses"] == expected["expenses"]
        assert detail["metrics"]["expense_total"] == sum(
            expected["expenses"].values()
        )
        assert detail["metrics"]["profit"] == expected["profit"]
        assert detail["metrics"]["margin_percent"] == expected["margin_percent"]
        assert sum(line["quantity"] for line in detail["allocations"]) == sale[
            "quantity"
        ]
        assert sum(line["value"] for line in detail["allocations"]) == expected[
            "cost"
        ]
        for line in detail["allocations"]:
            batch = purchases_by_id[line["batch_id"]]
            assert batch["product_id"] == sale["product_id"]
            assert batch["date"] <= sale["date"]
            assert line["unit_cost"] == batch["unit_cost"]
            assert line["value"] == line["quantity"] * line["unit_cost"]


def database_snapshot(database_path: Path) -> dict[str, list[tuple[Any, ...]]]:
    with sqlite3.connect(database_path) as connection:
        return {
            table: [tuple(row) for row in connection.execute(
                f"SELECT * FROM {table} ORDER BY id"
            )]
            for table in TABLES
        }


def views_snapshot(port: int) -> dict[str, Any]:
    operations = get_body(port, "/api/operations")
    return {
        "summary": get_body(port, "/api/analytics/summary"),
        "summary_period": get_body(
            port,
            "/api/analytics/summary",
            {"date_from": "2026-12-01", "date_to": "2026-12-07"},
        ),
        "breakdown_product": get_body(
            port, "/api/analytics/breakdown", {"group_by": "product"}
        ),
        "breakdown_marketplace": get_body(
            port, "/api/analytics/breakdown", {"group_by": "marketplace"}
        ),
        "operations": operations,
        "inventory": get_body(port, "/api/inventory"),
        "inventory_period": get_body(
            port, "/api/inventory", {"date_to": "2026-12-07"}
        ),
        "sales": {
            str(operation["id"]): get_body(
                port, f"/api/sales/{operation['id']}"
            )
            for operation in operations
            if operation["kind"] == "sale"
        },
    }


def capture_state(port: int, database_path: Path) -> dict[str, Any]:
    return {
        "database": database_snapshot(database_path),
        "views": views_snapshot(port),
    }


def assert_fifo_invariants(database_path: Path) -> None:
    with sqlite3.connect(database_path) as connection:
        for sale_id, quantity, allocated in connection.execute(
            """
            SELECT sales.id, sales.quantity,
                   coalesce(sum(sale_allocations.quantity), 0)
            FROM sales
            LEFT JOIN sale_allocations ON sale_allocations.sale_id = sales.id
            GROUP BY sales.id
            ORDER BY sales.id
            """
        ):
            assert allocated == quantity, (sale_id, allocated, quantity)

        for batch_id, quantity, allocated in connection.execute(
            """
            SELECT purchase_batches.id, purchase_batches.quantity,
                   coalesce(
                       (SELECT sum(sale_allocations.quantity)
                        FROM sale_allocations
                        WHERE sale_allocations.purchase_batch_id =
                              purchase_batches.id),
                       0
                   )
            FROM purchase_batches
            ORDER BY purchase_batches.id
            """
        ):
            assert allocated <= quantity, (batch_id, allocated, quantity)

        for product_id, purchased, sold, left in connection.execute(
            """
            SELECT purchases.product_id,
                   purchases.quantity,
                   coalesce(sold.quantity, 0),
                   purchases.quantity - coalesce(sold.quantity, 0)
            FROM (
                SELECT product_id, sum(quantity) AS quantity
                FROM purchase_batches
                GROUP BY product_id
            ) AS purchases
            LEFT JOIN (
                SELECT marketplace_products.product_id,
                       sum(sale_allocations.quantity) AS quantity
                FROM sale_allocations
                JOIN sales ON sales.id = sale_allocations.sale_id
                JOIN marketplace_products
                     ON marketplace_products.id = sales.marketplace_product_id
                GROUP BY marketplace_products.product_id
            ) AS sold ON sold.product_id = purchases.product_id
            """
        ):
            assert left >= 0, product_id
            assert purchased == sold + left, (product_id, purchased, sold, left)


def assert_shortage(
    port: int,
    database_path: Path,
    payload: dict[str, Any],
    expected: dict[str, Any],
) -> None:
    before = capture_state(port, database_path)
    status, body = request_json(
        port, "/api/sales", method="POST", payload=payload
    )
    assert status == 409, (status, body)
    assert body == expected, (body, expected)
    assert capture_state(port, database_path) == before


def check_shortage_new_sale(port: int, database_path: Path) -> None:
    assert_demo_baseline(port)
    assert_shortage(
        port,
        database_path,
        {
            "date": "2026-12-07",
            "product_id": 1,
            "marketplace": "wb",
            "quantity": 3,
            "unit_price": 150000,
            "expenses": {
                "commission": 30000,
                "logistics": 10000,
                "advertising": 15000,
            },
        },
        {
            "detail": (
                "Недостаточно товара Товар А на 07.12. "
                "Доступно 1 шт., запрошено 3 шт."
            ),
            "product_id": 1,
            "date": "2026-12-07",
            "available": 1,
            "requested": 3,
        },
    )


def check_shortage_backdated_sale(port: int, database_path: Path) -> None:
    assert_demo_baseline(port)
    assert_shortage(
        port,
        database_path,
        {
            "date": "2026-12-04",
            "product_id": 1,
            "marketplace": "wb",
            "quantity": 2,
            "unit_price": 150000,
            "expenses": {"advertising": 20000},
        },
        {
            "detail": (
                "Недостаточно товара Товар А на 06.12. "
                "Доступно 0 шт., запрошено 1 шт."
            ),
            "product_id": 1,
            "date": "2026-12-06",
            "available": 0,
            "requested": 1,
        },
    )


def check_concurrent_last_unit(port: int, database_path: Path) -> None:
    assert_demo_baseline(port)
    payload = {
        "date": "2026-12-07",
        "product_id": 1,
        "marketplace": "ozon",
        "quantity": 1,
        "unit_price": 150000,
    }
    barrier = Barrier(2)

    def place_sale() -> tuple[int, Any]:
        barrier.wait(timeout=10)
        return request_json(port, "/api/sales", method="POST", payload=payload)

    with ThreadPoolExecutor(max_workers=2) as executor:
        responses = list(executor.map(lambda _: place_sale(), range(2)))

    assert sorted(status for status, _ in responses) == [201, 409], responses
    winner = next(body for status, body in responses if status == 201)
    conflict = next(body for status, body in responses if status == 409)
    assert conflict == {
        "detail": (
            "Недостаточно товара Товар А на 07.12. "
            "Доступно 0 шт., запрошено 1 шт."
        ),
        "product_id": 1,
        "date": "2026-12-07",
        "available": 0,
        "requested": 1,
    }

    operations = get_body(port, "/api/operations")
    assert len(operations) == 7
    december_seventh = [
        operation for operation in operations if operation["date"] == "2026-12-07"
    ]
    assert [operation["kind"] for operation in december_seventh] == [
        "sale",
        "sale",
    ]
    assert [operation["id"] for operation in december_seventh] == sorted(
        operation["id"] for operation in december_seventh
    )
    new_sales = [
        operation
        for operation in december_seventh
        if operation["kind"] == "sale" and operation["product_id"] == 1
    ]
    assert len(new_sales) == 1
    assert new_sales[0]["id"] == winner["id"]

    assert winner["expenses"] == {
        "commission": 0,
        "logistics": 0,
        "advertising": 0,
    }
    assert winner["metrics"] == {
        "sold_quantity": 1,
        "revenue": 150000,
        "cost": 100000,
        "expenses": {"commission": 0, "logistics": 0, "advertising": 0},
        "expense_total": 0,
        "profit": 50000,
        "margin_percent": "33.33",
    }
    purchase_december_third = next(
        operation
        for operation in operations
        if operation["kind"] == "purchase"
        and operation["date"] == "2026-12-03"
        and operation["product_id"] == 1
    )
    assert winner["allocations"] == [
        {
            "batch_id": purchase_december_third["id"],
            "date": "2026-12-03",
            "quantity": 1,
            "unit_cost": 100000,
            "value": 100000,
        }
    ]
    assert get_body(port, f"/api/sales/{winner['id']}") == winner

    assert strip_batch_ids(
        get_body(port, "/api/inventory", {"date_to": "2026-12-07"})
    ) == [BASELINE_INVENTORY[1]]
    assert get_body(port, "/api/analytics/summary") == {
        "sold_quantity": 6,
        "revenue": 840000,
        "cost": 500000,
        "expenses": {
            "commission": 69000,
            "logistics": 27000,
            "advertising": 33000,
        },
        "expense_total": 129000,
        "profit": 211000,
        "margin_percent": "25.12",
        "expense_percent": "15.36",
        "stock_quantity": 3,
        "stock_value": 180000,
    }
    assert_fifo_invariants(database_path)


def check_successful_sale(port: int, database_path: Path) -> None:
    assert_demo_baseline(port)
    payload = {
        "date": "2026-12-07",
        "product_id": 2,
        "marketplace": "wb",
        "quantity": 1,
        "unit_price": 100000,
        "expenses": {
            "commission": 10000,
            "logistics": 5000,
            "advertising": 2000,
        },
    }
    status, created = request_json(
        port, "/api/sales", method="POST", payload=payload
    )
    assert status == 201, (status, created)
    purchase_december_fourth = next(
        operation
        for operation in get_body(port, "/api/operations")
        if operation["kind"] == "purchase"
        and operation["date"] == "2026-12-04"
        and operation["product_id"] == 2
    )
    assert created == {
        "id": created["id"],
        "kind": "sale",
        "date": "2026-12-07",
        "product_id": 2,
        "marketplace": "wb",
        "quantity": 1,
        "unit_price": 100000,
        "expenses": {
            "commission": 10000,
            "logistics": 5000,
            "advertising": 2000,
        },
        "metrics": {
            "sold_quantity": 1,
            "revenue": 100000,
            "cost": 60000,
            "expenses": {
                "commission": 10000,
                "logistics": 5000,
                "advertising": 2000,
            },
            "expense_total": 17000,
            "profit": 23000,
            "margin_percent": "23.00",
        },
        "allocations": [
            {
                "batch_id": purchase_december_fourth["id"],
                "date": "2026-12-04",
                "quantity": 1,
                "unit_cost": 60000,
                "value": 60000,
            }
        ],
    }
    assert get_body(port, f"/api/sales/{created['id']}") == created

    operations = get_body(port, "/api/operations")
    assert len(operations) == 7
    assert operations[-1]["id"] == created["id"]
    assert operations[-1]["kind"] == "sale"
    assert operations[-1]["date"] == "2026-12-07"
    assert operations[-1]["marketplace"] == "wb"
    assert strip_batch_ids(
        get_body(port, "/api/inventory", {"date_to": "2026-12-07"})
    ) == [
        BASELINE_INVENTORY[0],
        {
            "product_id": 2,
            "quantity": 2,
            "value": 120000,
            "average_unit_cost": 60000,
            "batches": [
                {
                    "date": "2026-12-04",
                    "quantity": 2,
                    "unit_cost": 60000,
                    "value": 120000,
                }
            ],
        },
    ]
    assert get_body(port, "/api/analytics/summary") == {
        "sold_quantity": 6,
        "revenue": 790000,
        "cost": 460000,
        "expenses": {
            "commission": 79000,
            "logistics": 32000,
            "advertising": 35000,
        },
        "expense_total": 146000,
        "profit": 184000,
        "margin_percent": "23.29",
        "expense_percent": "18.48",
        "stock_quantity": 3,
        "stock_value": 220000,
    }
    assert_fifo_invariants(database_path)


def check_empty_catalog_same_day(port: int, database_path: Path) -> None:
    fixture = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
    assert get_body(port, "/api/products") == fixture["products"]

    with sqlite3.connect(database_path) as connection:
        connection.execute("PRAGMA foreign_keys = ON")
        for table in (
            "sale_allocations",
            "expenses",
            "sales",
            "purchase_batches",
        ):
            connection.execute(f"DELETE FROM {table}")
        connection.commit()

    assert get_body(port, "/api/products") == fixture["products"]
    assert get_body(port, "/api/operations") == []
    assert get_body(port, "/api/inventory") == []
    assert get_body(port, "/api/analytics/summary") == {
        "sold_quantity": 0,
        "revenue": 0,
        "cost": 0,
        "expenses": {"commission": 0, "logistics": 0, "advertising": 0},
        "expense_total": 0,
        "profit": 0,
        "margin_percent": None,
        "expense_percent": None,
        "stock_quantity": 0,
        "stock_value": 0,
    }

    purchases = []
    for unit_cost in (10000, 20000):
        status, body = request_json(
            port,
            "/api/purchases",
            method="POST",
            payload={
                "date": "2026-12-08",
                "product_id": 1,
                "quantity": 1,
                "unit_cost": unit_cost,
            },
        )
        assert status == 201, (status, body)
        purchases.append(body)
    assert purchases[0]["id"] < purchases[1]["id"]

    status, sale = request_json(
        port,
        "/api/sales",
        method="POST",
        payload={
            "date": "2026-12-08",
            "product_id": 1,
            "marketplace": "ozon",
            "quantity": 2,
            "unit_price": 0,
        },
    )
    assert status == 201, (status, sale)
    assert sale == {
        "id": sale["id"],
        "kind": "sale",
        "date": "2026-12-08",
        "product_id": 1,
        "marketplace": "ozon",
        "quantity": 2,
        "unit_price": 0,
        "expenses": {"commission": 0, "logistics": 0, "advertising": 0},
        "metrics": {
            "sold_quantity": 2,
            "revenue": 0,
            "cost": 30000,
            "expenses": {"commission": 0, "logistics": 0, "advertising": 0},
            "expense_total": 0,
            "profit": -30000,
            "margin_percent": None,
        },
        "allocations": [
            {
                "batch_id": purchases[0]["id"],
                "date": "2026-12-08",
                "quantity": 1,
                "unit_cost": 10000,
                "value": 10000,
            },
            {
                "batch_id": purchases[1]["id"],
                "date": "2026-12-08",
                "quantity": 1,
                "unit_cost": 20000,
                "value": 20000,
            },
        ],
    }
    assert get_body(port, f"/api/sales/{sale['id']}") == sale

    journal = get_body(
        port,
        "/api/operations",
        {"date_from": "2026-12-08", "date_to": "2026-12-08"},
    )
    assert [(item["kind"], item["id"]) for item in journal] == [
        ("purchase", purchases[0]["id"]),
        ("purchase", purchases[1]["id"]),
        ("sale", sale["id"]),
    ]
    assert get_body(port, "/api/inventory", {"date_to": "2026-12-08"}) == []
    assert get_body(port, "/api/analytics/summary") == {
        "sold_quantity": 2,
        "revenue": 0,
        "cost": 30000,
        "expenses": {"commission": 0, "logistics": 0, "advertising": 0},
        "expense_total": 0,
        "profit": -30000,
        "margin_percent": None,
        "expense_percent": None,
        "stock_quantity": 0,
        "stock_value": 0,
    }
    breakdown = get_body(
        port,
        "/api/analytics/breakdown",
        {"date_from": "2026-12-08", "date_to": "2026-12-08"},
    )
    assert breakdown == [
        {
            "key": 1,
            "name": "Товар А",
            "metrics": {
                "sold_quantity": 2,
                "revenue": 0,
                "cost": 30000,
                "expenses": {
                    "commission": 0,
                    "logistics": 0,
                    "advertising": 0,
                },
                "expense_total": 0,
                "profit": -30000,
                "margin_percent": None,
            },
            "sale_ids": [sale["id"]],
        }
    ]
    assert_fifo_invariants(database_path)


def main() -> None:
    scenarios = [
        ("shortage-new-sale", check_shortage_new_sale),
        ("shortage-backdated-sale", check_shortage_backdated_sale),
        ("concurrent-last-unit", check_concurrent_last_unit),
        ("successful-sale", check_successful_sale),
        ("empty-catalog-same-day", check_empty_catalog_same_day),
    ]
    for name, check in scenarios:
        run_scenario(name, check)
    print("sale isolated API acceptance checks passed")


if __name__ == "__main__":
    main()
