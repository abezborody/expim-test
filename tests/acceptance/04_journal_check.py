"""Independent API acceptance checks for the journal and sale detail."""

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

ROOT = Path(__file__).resolve().parents[2]
API_DIR = ROOT / "apps" / "api"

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
        "expenses": {"commission": 30000, "logistics": 10000, "advertising": 15000},
    },
    {
        "kind": "sale",
        "date": "2026-12-06",
        "product_id": 1,
        "marketplace": "wb",
        "quantity": 1,
        "unit_price": 150000,
        "expenses": {"commission": 15000, "logistics": 5000, "advertising": 10000},
    },
    {
        "kind": "sale",
        "date": "2026-12-07",
        "product_id": 2,
        "marketplace": "ozon",
        "quantity": 2,
        "unit_price": 120000,
        "expenses": {"commission": 24000, "logistics": 12000, "advertising": 8000},
    },
]

EXPECTED_SALES = {
    "2026-12-05": {
        "revenue": 300000,
        "cost": 180000,
        "expense_total": 55000,
        "profit": 65000,
        "margin_percent": "21.67",
    },
    "2026-12-06": {
        "revenue": 150000,
        "cost": 100000,
        "expense_total": 30000,
        "profit": 20000,
        "margin_percent": "13.33",
    },
    "2026-12-07": {
        "revenue": 240000,
        "cost": 120000,
        "expense_total": 44000,
        "profit": 76000,
        "margin_percent": "31.67",
    },
}

EXPECTED_ALLOCATIONS = {
    "2026-12-05": [
        ("2026-12-01", 1, 80000, 80000),
        ("2026-12-03", 1, 100000, 100000),
    ],
    "2026-12-06": [
        ("2026-12-03", 1, 100000, 100000),
    ],
    "2026-12-07": [
        ("2026-12-04", 2, 60000, 120000),
    ],
}


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def request_json(
    port: int, path: str, params: dict[str, str] | None = None
) -> tuple[int, object]:
    query = f"?{urllib.parse.urlencode(params)}" if params else ""
    url = f"http://127.0.0.1:{port}{path}{query}"
    try:
        with urllib.request.urlopen(url) as response:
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


def run_scenario(name: str, check: Callable[[int], None]) -> None:
    with TemporaryDirectory(prefix=f"expim-qa-04-{name}-") as directory:
        temp_dir = Path(directory).resolve()
        database_path = temp_dir / "journal.sqlite3"
        assert database_path.parent == temp_dir
        assert temp_dir != ROOT and ROOT not in temp_dir.parents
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


def without_ids(operations: list[dict]) -> list[dict]:
    result = []
    for operation in operations:
        assert isinstance(operation["id"], int) and operation["id"] > 0
        result.append({key: value for key, value in operation.items() if key != "id"})
    return result


def find_operation(
    operations: list[dict], kind: str, date: str, product_id: int
) -> dict:
    matches = [
        operation
        for operation in operations
        if operation["kind"] == kind
        and operation["date"] == date
        and operation["product_id"] == product_id
    ]
    assert len(matches) == 1, (kind, date, product_id, matches)
    return matches[0]


def fetch_journal(port: int, params: dict[str, str] | None = None) -> list[dict]:
    status, body = request_json(port, "/api/operations", params)
    assert status == 200, (status, body)
    assert isinstance(body, list)
    return body


def expected_detail(operations: list[dict], sale_date: str) -> dict:
    sale = next(
        operation
        for operation in operations
        if operation["kind"] == "sale" and operation["date"] == sale_date
    )
    metrics = EXPECTED_SALES[sale_date]
    allocations = []
    for batch_date, quantity, unit_cost, value in EXPECTED_ALLOCATIONS[sale_date]:
        batch = find_operation(operations, "purchase", batch_date, sale["product_id"])
        allocations.append(
            {
                "batch_id": batch["id"],
                "date": batch_date,
                "quantity": quantity,
                "unit_cost": unit_cost,
                "value": value,
            }
        )
    return {
        "id": sale["id"],
        "kind": "sale",
        "date": sale["date"],
        "product_id": sale["product_id"],
        "marketplace": sale["marketplace"],
        "quantity": sale["quantity"],
        "unit_price": sale["unit_price"],
        "expenses": sale["expenses"],
        "metrics": {
            "sold_quantity": sale["quantity"],
            "revenue": metrics["revenue"],
            "cost": metrics["cost"],
            "expenses": sale["expenses"],
            "expense_total": metrics["expense_total"],
            "profit": metrics["profit"],
            "margin_percent": metrics["margin_percent"],
        },
        "allocations": allocations,
    }


def check_baseline(port: int) -> None:
    operations = fetch_journal(port)
    assert len(operations) == len(EXPECTED_OPERATIONS)
    assert without_ids(operations) == EXPECTED_OPERATIONS
    keys = [(operation["kind"], operation["id"]) for operation in operations]
    assert len(set(keys)) == len(keys)
    purchase_ids = {
        operation["id"] for operation in operations if operation["kind"] == "purchase"
    }
    sale_ids = {
        operation["id"] for operation in operations if operation["kind"] == "sale"
    }
    assert purchase_ids & sale_ids, "demo inputs should exercise matching IDs across kinds"

    details: dict[str, dict] = {}
    for sale_date in EXPECTED_SALES:
        expected = expected_detail(operations, sale_date)
        status, detail = request_json(port, f"/api/sales/{expected['id']}")
        assert status == 200, (sale_date, status, detail)
        assert detail == expected, (sale_date, detail, expected)
        assert isinstance(detail, dict)
        details[sale_date] = detail
        assert (
            sum(line["quantity"] for line in detail["allocations"])
            == detail["quantity"]
        )
        assert sum(line["value"] for line in detail["allocations"]) == detail["metrics"]["cost"]
        for line in detail["allocations"]:
            assert line["value"] == line["quantity"] * line["unit_cost"]
            batch = next(
                operation
                for operation in operations
                if operation["kind"] == "purchase" and operation["id"] == line["batch_id"]
            )
            assert batch["date"] == line["date"]
            assert batch["product_id"] == detail["product_id"]

    purchases = [op for op in operations if op["kind"] == "purchase"]
    purchase_by_id = {batch["id"]: batch for batch in purchases}
    allocated_by_batch: dict[int, int] = {}
    allocated_by_product: dict[int, tuple[int, int]] = {}
    for detail in details.values():
        product_id = detail["product_id"]
        quantity, value = allocated_by_product.get(product_id, (0, 0))
        allocated_by_product[product_id] = (
            quantity + detail["quantity"],
            value + detail["metrics"]["cost"],
        )
        for line in detail["allocations"]:
            allocated_by_batch[line["batch_id"]] = (
                allocated_by_batch.get(line["batch_id"], 0) + line["quantity"]
            )

    status, inventory = request_json(
        port, "/api/inventory", {"date_to": "2026-12-07"}
    )
    assert status == 200 and isinstance(inventory, list)
    remaining_by_batch: dict[int, int] = {}
    remaining_by_product: dict[int, tuple[int, int]] = {}
    for item in inventory:
        product_id = item["product_id"]
        assert item["quantity"] > 0
        assert sum(batch["quantity"] for batch in item["batches"]) == item["quantity"]
        assert sum(batch["value"] for batch in item["batches"]) == item["value"]
        quantity, value = remaining_by_product.get(product_id, (0, 0))
        remaining_by_product[product_id] = (
            quantity + item["quantity"],
            value + item["value"],
        )
        for batch in item["batches"]:
            assert batch["quantity"] > 0
            assert batch["value"] == batch["quantity"] * batch["unit_cost"]
            batch_id = batch["batch_id"]
            assert batch_id in purchase_by_id
            remaining_by_batch[batch_id] = (
                remaining_by_batch.get(batch_id, 0) + batch["quantity"]
            )

    for batch_id, batch in purchase_by_id.items():
        allocated = allocated_by_batch.get(batch_id, 0)
        remaining = remaining_by_batch.get(batch_id, 0)
        assert allocated + remaining == batch["quantity"], batch_id
    for product_id in (1, 2):
        purchased_quantity = sum(
            batch["quantity"]
            for batch in purchases
            if batch["product_id"] == product_id
        )
        purchased_value = sum(
            batch["quantity"] * batch["unit_cost"]
            for batch in purchases
            if batch["product_id"] == product_id
        )
        sold_quantity, sold_value = allocated_by_product.get(product_id, (0, 0))
        left_quantity, left_value = remaining_by_product.get(product_id, (0, 0))
        assert purchased_quantity == sold_quantity + left_quantity
        assert purchased_value == sold_value + left_value

    total_purchased = sum(
        batch["quantity"] * batch["unit_cost"] for batch in purchases
    )
    total_allocated = sum(
        detail["metrics"]["cost"] for detail in details.values()
    )
    total_remaining = sum(item["value"] for item in inventory)
    assert (total_purchased, total_allocated, total_remaining) == (
        680000,
        400000,
        280000,
    )


def check_day_03(port: int) -> None:
    operations = fetch_journal(
        port, {"date_from": "2026-12-03", "date_to": "2026-12-03"}
    )
    assert without_ids(operations) == [EXPECTED_OPERATIONS[1]]
    assert all(operation["kind"] == "purchase" for operation in operations)


def check_day_04(port: int) -> None:
    operations = fetch_journal(
        port, {"date_from": "2026-12-04", "date_to": "2026-12-04"}
    )
    assert without_ids(operations) == [EXPECTED_OPERATIONS[2]]
    assert all(operation["kind"] == "purchase" for operation in operations)


def check_day_06(port: int) -> None:
    all_operations = fetch_journal(port)
    operations = fetch_journal(
        port, {"date_from": "2026-12-06", "date_to": "2026-12-06"}
    )
    expected = expected_detail(all_operations, "2026-12-06")
    assert len(operations) == 1
    assert operations[0]["kind"] == "sale"
    assert operations[0]["id"] == expected["id"]
    assert without_ids(operations) == [
        {
            key: expected[key]
            for key in (
                "kind",
                "date",
                "product_id",
                "marketplace",
                "quantity",
                "unit_price",
                "expenses",
            )
        }
    ]
    status, detail = request_json(port, f"/api/sales/{operations[0]['id']}")
    assert status == 200
    assert detail == expected
    assert len(detail["allocations"]) == 1
    assert detail["allocations"][0]["date"] == "2026-12-03"
    assert detail["allocations"][0]["quantity"] == 1
    assert detail["allocations"][0]["unit_cost"] == 100000


def check_errors_and_empty(port: int) -> None:
    all_operations = fetch_journal(port)
    max_sale_id = max(
        operation["id"]
        for operation in all_operations
        if operation["kind"] == "sale"
    )
    status, body = request_json(port, f"/api/sales/{max_sale_id + 1000}")
    assert status == 404
    assert isinstance(body, dict)
    assert set(body) == {"detail"} and isinstance(body["detail"], str) and body["detail"]

    for bad_id in ("0", "not-a-number"):
        status, body = request_json(port, f"/api/sales/{bad_id}")
        assert status == 422, (bad_id, status, body)
        detail = body["detail"]
        assert isinstance(detail, list) and detail
        assert detail[0]["loc"] == ["path", "id"]
        assert {"loc", "msg", "type"} <= detail[0].keys()

    status, body = request_json(
        port,
        "/api/operations",
        {"date_from": "2026-12-07", "date_to": "2026-12-01"},
    )
    assert status == 422
    detail = body["detail"]
    assert isinstance(detail, list) and detail
    assert {"loc", "msg", "type"} <= detail[0].keys()

    status, body = request_json(
        port, "/api/operations", {"date_from": "not-a-date"}
    )
    assert status == 422
    detail = body["detail"]
    assert isinstance(detail, list) and detail
    assert detail[0]["loc"] == ["query", "date_from"]

    status, body = request_json(
        port,
        "/api/operations",
        {"date_from": "2026-11-01", "date_to": "2026-11-30"},
    )
    assert status == 200
    assert body == []


def main() -> None:
    scenarios = [
        ("baseline", check_baseline),
        ("day-03", check_day_03),
        ("day-04", check_day_04),
        ("day-06", check_day_06),
        ("errors-empty", check_errors_and_empty),
    ]
    for name, check in scenarios:
        run_scenario(name, check)
    print("journal and sale detail isolated API checks passed")


if __name__ == "__main__":
    main()
