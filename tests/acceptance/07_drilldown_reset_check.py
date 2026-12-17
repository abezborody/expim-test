"""Independent API acceptance checks for drill-down links and demo reset."""

import json
import os
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any

from reconciliation import assert_reconciliation

ROOT = Path(__file__).resolve().parents[2]
API_DIR = ROOT / "apps" / "api"
FIXTURE_PATH = ROOT / "docs" / "fixtures" / "demo.json"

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

EXPECTED_OPERATIONS = [
    {
        "kind": "purchase",
        "date": "2026-12-01",
        "product_id": 1,
        "quantity": 1,
        "unit_cost": 80000,
    },
    {
        "kind": "purchase",
        "date": "2026-12-03",
        "product_id": 1,
        "quantity": 3,
        "unit_cost": 100000,
    },
    {
        "kind": "purchase",
        "date": "2026-12-04",
        "product_id": 2,
        "quantity": 5,
        "unit_cost": 60000,
    },
    {
        "kind": "sale",
        "date": "2026-12-05",
        "product_id": 1,
        "marketplace": "ozon",
        "quantity": 2,
        "unit_price": 150000,
        "expenses": {
            "commission": 30000,
            "logistics": 10000,
            "advertising": 15000,
        },
    },
    {
        "kind": "sale",
        "date": "2026-12-06",
        "product_id": 1,
        "marketplace": "wb",
        "quantity": 1,
        "unit_price": 150000,
        "expenses": {
            "commission": 15000,
            "logistics": 5000,
            "advertising": 10000,
        },
    },
    {
        "kind": "sale",
        "date": "2026-12-07",
        "product_id": 2,
        "marketplace": "ozon",
        "quantity": 2,
        "unit_price": 120000,
        "expenses": {
            "commission": 24000,
            "logistics": 12000,
            "advertising": 8000,
        },
    },
]

EXPECTED_SALES = {
    "2026-12-05": {
        "revenue": 300000,
        "cost": 180000,
        "expense_total": 55000,
        "profit": 65000,
        "margin_percent": "21.67",
        "allocations": [
            ("2026-12-01", 1, 80000, 80000),
            ("2026-12-03", 1, 100000, 100000),
        ],
    },
    "2026-12-06": {
        "revenue": 150000,
        "cost": 100000,
        "expense_total": 30000,
        "profit": 20000,
        "margin_percent": "13.33",
        "allocations": [
            ("2026-12-03", 1, 100000, 100000),
        ],
    },
    "2026-12-07": {
        "revenue": 240000,
        "cost": 120000,
        "expense_total": 44000,
        "profit": 76000,
        "margin_percent": "31.67",
        "allocations": [
            ("2026-12-04", 2, 60000, 120000),
        ],
    },
}

EXPECTED_INVENTORY = [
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

EXPECTED_GROUP_SALES = {
    "product": {
        "Товар А": ["2026-12-05", "2026-12-06"],
        "Товар Б": ["2026-12-07"],
    },
    "marketplace": {
        "Ozon": ["2026-12-05", "2026-12-07"],
        "Wildberries": ["2026-12-06"],
    },
}


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def request_json(
    port: int,
    path: str,
    method: str = "GET",
    payload: dict[str, Any] | None = None,
) -> tuple[int, Any]:
    data = None
    headers = {}
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/json"
    request = urllib.request.Request(
        f"http://127.0.0.1:{port}{path}",
        data=data,
        headers=headers,
        method=method,
    )
    try:
        with urllib.request.urlopen(request) as response:
            body = response.read()
            return (
                response.status,
                json.loads(body.decode("utf-8")) if body else None,
            )
    except urllib.error.HTTPError as error:
        body = error.read()
        return error.code, json.loads(body.decode("utf-8")) if body else None


def reset_demo(port: int) -> None:
    request = urllib.request.Request(
        f"http://127.0.0.1:{port}/api/demo/reset", method="POST"
    )
    with urllib.request.urlopen(request) as response:
        assert response.status == 204, response.status
        assert response.read() == b"", "reset must return an empty body"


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


def run_scenario(name: str, check: Callable[[int], None]) -> None:
    with TemporaryDirectory(prefix=f"expim-qa-07-{name}-") as directory:
        temp_dir = Path(directory).resolve()
        database_path = temp_dir / "reset.sqlite3"
        assert database_path.parent == temp_dir
        assert ROOT.resolve() not in database_path.parents
        assert not database_path.exists()
        # Isolation is confirmed before the API process opens the database.
        print(f"{name}: isolated database {database_path}")
        port = free_port()
        process = start_api(f"sqlite:///{database_path}", port)
        try:
            wait_for_health(process, port)
            check(port)
        finally:
            if process.poll() is None:
                stop_api(process)


def fetch_json(port: int, path: str) -> Any:
    status, body = request_json(port, path)
    assert status == 200, (path, status, body)
    return body


def fetch_journal(port: int) -> list[dict[str, Any]]:
    body = fetch_json(port, "/api/operations")
    assert isinstance(body, list)
    return body


def without_ids(operations: list[dict[str, Any]]) -> list[dict[str, Any]]:
    result = []
    for operation in operations:
        assert isinstance(operation["id"], int) and operation["id"] > 0
        result.append(
            {key: value for key, value in operation.items() if key != "id"}
        )
    return result


def inventory_without_batch_ids(port: int) -> list[dict[str, Any]]:
    body = fetch_json(port, "/api/inventory?date_to=2026-12-07")
    assert isinstance(body, list)
    result = []
    for item in body:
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


def sale_ids_by_date(operations: list[dict[str, Any]]) -> dict[str, int]:
    return {
        operation["date"]: operation["id"]
        for operation in operations
        if operation["kind"] == "sale"
    }


def assert_group_links(
    port: int,
    operations: list[dict[str, Any]],
    group_by: str,
    expected: dict[str, list[str]],
) -> None:
    groups = fetch_json(port, f"/api/analytics/breakdown?group_by={group_by}")
    assert isinstance(groups, list)
    assert {group["name"] for group in groups} == set(expected)
    sale_ids = sale_ids_by_date(operations)
    for group in groups:
        assert group["sale_ids"] == [
            sale_ids[date] for date in expected[group["name"]]
        ], (group_by, group)


def assert_sale_detail(
    port: int,
    operations: list[dict[str, Any]],
    sale_date: str,
) -> None:
    sale = next(
        operation
        for operation in operations
        if operation["kind"] == "sale" and operation["date"] == sale_date
    )
    status, detail = request_json(port, f"/api/sales/{sale['id']}")
    assert status == 200, (sale_date, status, detail)
    expected = EXPECTED_SALES[sale_date]
    assert detail["id"] == sale["id"]
    assert detail["kind"] == "sale"
    assert detail["date"] == sale_date
    assert detail["product_id"] == sale["product_id"]
    assert detail["marketplace"] == sale["marketplace"]
    assert detail["quantity"] == sale["quantity"]
    assert detail["unit_price"] == sale["unit_price"]
    assert detail["expenses"] == sale["expenses"]
    assert detail["metrics"] == {
        "sold_quantity": sale["quantity"],
        "revenue": expected["revenue"],
        "cost": expected["cost"],
        "expenses": sale["expenses"],
        "expense_total": expected["expense_total"],
        "profit": expected["profit"],
        "margin_percent": expected["margin_percent"],
    }
    assert [
        (
            line["date"],
            line["quantity"],
            line["unit_cost"],
            line["value"],
        )
        for line in detail["allocations"]
    ] == expected["allocations"]


def snapshot(port: int) -> dict[str, Any]:
    operations = fetch_journal(port)
    sale_ids = sale_ids_by_date(operations)
    details = {}
    for sale_date in sorted(sale_ids):
        status, detail = request_json(port, f"/api/sales/{sale_ids[sale_date]}")
        assert status == 200, (sale_date, status, detail)
        details[sale_ids[sale_date]] = detail
    return {
        "summary": fetch_json(
            port,
            "/api/analytics/summary?date_from=2026-12-01&date_to=2026-12-07",
        ),
        "operations": operations,
        "products": fetch_json(port, "/api/products"),
        "inventory": inventory_without_batch_ids(port),
        "by_product": fetch_json(
            port, "/api/analytics/breakdown?group_by=product"
        ),
        "by_marketplace": fetch_json(
            port, "/api/analytics/breakdown?group_by=marketplace"
        ),
        "details": details,
    }


def assert_baseline(port: int) -> None:
    fixture = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
    summary = fetch_json(
        port,
        "/api/analytics/summary?date_from=2026-12-01&date_to=2026-12-07",
    )
    assert summary == BASELINE_SUMMARY, summary
    operations = fetch_journal(port)
    assert without_ids(operations) == EXPECTED_OPERATIONS
    assert len(operations) == 6
    purchase_ids = {
        operation["id"]
        for operation in operations
        if operation["kind"] == "purchase"
    }
    sale_ids = sale_ids_by_date(operations)
    assert purchase_ids & set(sale_ids.values()), (
        "demo inputs must exercise matching purchase and sale IDs"
    )
    assert set(sale_ids) == set(EXPECTED_SALES)
    for sale_date in EXPECTED_SALES:
        assert_sale_detail(port, operations, sale_date)
    assert_group_links(
        port, operations, "product", EXPECTED_GROUP_SALES["product"]
    )
    assert_group_links(
        port, operations, "marketplace", EXPECTED_GROUP_SALES["marketplace"]
    )
    assert fetch_json(port, "/api/products") == fixture["products"]
    assert inventory_without_batch_ids(port) == EXPECTED_INVENTORY


def check_links(port: int) -> None:
    assert_baseline(port)
    assert_reconciliation(port, fetch_json)


def check_backdated_purchase_and_reset(port: int) -> None:
    baseline_snapshot = snapshot(port)
    assert baseline_snapshot["summary"] == BASELINE_SUMMARY

    status, purchase = request_json(
        port,
        "/api/purchases",
        method="POST",
        payload={
            "date": "2026-11-30",
            "product_id": 1,
            "quantity": 1,
            "unit_cost": 50000,
        },
    )
    assert status == 201, (status, purchase)
    assert purchase["kind"] == "purchase"
    operations = fetch_journal(port)
    sale_05_id = sale_ids_by_date(operations)["2026-12-05"]
    status, detail_05 = request_json(port, f"/api/sales/{sale_05_id}")
    assert status == 200
    assert [
        (
            line["date"],
            line["quantity"],
            line["unit_cost"],
            line["value"],
        )
        for line in detail_05["allocations"]
    ] == [
        ("2026-11-30", 1, 50000, 50000),
        ("2026-12-01", 1, 80000, 80000),
    ]
    assert detail_05["metrics"]["cost"] == 130000
    assert detail_05["metrics"]["profit"] == 115000
    assert detail_05["metrics"]["margin_percent"] == "38.33"
    assert fetch_json(port, "/api/analytics/summary") == {
        **BASELINE_SUMMARY,
        "cost": 350000,
        "profit": 211000,
        "margin_percent": "30.58",
        "stock_quantity": 5,
        "stock_value": 380000,
    }

    changed_period = fetch_json(
        port,
        "/api/analytics/summary?date_from=2026-12-02&date_to=2026-12-06",
    )
    assert changed_period == {
        "sold_quantity": 3,
        "revenue": 450000,
        "cost": 230000,
        "expenses": {
            "commission": 45000,
            "logistics": 15000,
            "advertising": 25000,
        },
        "expense_total": 85000,
        "profit": 135000,
        "margin_percent": "30.00",
        "expense_percent": "18.89",
        "stock_quantity": 7,
        "stock_value": 500000,
    }

    assert_reconciliation(port, fetch_json)
    reset_demo(port)
    assert_reconciliation(port, fetch_json)
    assert snapshot(port) == baseline_snapshot

    status, created_sale = request_json(
        port,
        "/api/sales",
        method="POST",
        payload={
            "date": "2026-12-08",
            "product_id": 2,
            "marketplace": "wb",
            "quantity": 1,
            "unit_price": 50000,
            "expenses": {"commission": 0, "logistics": 0, "advertising": 0},
        },
    )
    assert status == 201, (status, created_sale)
    baseline_sale_ids = set(sale_ids_by_date(baseline_snapshot["operations"]).values())
    assert created_sale["id"] > max(baseline_sale_ids)
    assert created_sale["metrics"]["profit"] == -10000
    assert created_sale["metrics"]["margin_percent"] == "-20.00"
    operations_with_sale = fetch_journal(port)
    assert len(operations_with_sale) == 7
    assert_group_links(
        port,
        operations_with_sale,
        "marketplace",
        {
            "Ozon": ["2026-12-05", "2026-12-07"],
            "Wildberries": ["2026-12-06", "2026-12-08"],
        },
    )

    assert_reconciliation(port, fetch_json)
    reset_demo(port)
    assert_reconciliation(port, fetch_json)
    assert snapshot(port) == baseline_snapshot


def main() -> None:
    scenarios = [
        ("links", check_links),
        ("backdated-purchase-reset", check_backdated_purchase_and_reset),
    ]
    for name, check in scenarios:
        run_scenario(name, check)
    print("drill-down links and demo reset isolated API checks passed")


if __name__ == "__main__":
    main()
