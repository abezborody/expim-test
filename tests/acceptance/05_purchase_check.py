"""Independent API acceptance checks for backdated purchase registration."""

import json
import os
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[2]
API_DIR = ROOT / "apps" / "api"

BASELINE_JOURNAL_LENGTH = 6

UPDATED_SALE_DATE = "2026-12-05"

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
    "stock_quantity": 4,
    "stock_value": 280000,
    "expense_percent": "18.70",
}

UPDATED_SUMMARY = {
    "sold_quantity": 5,
    "revenue": 690000,
    "cost": 350000,
    "expenses": {
        "commission": 69000,
        "logistics": 27000,
        "advertising": 33000,
    },
    "expense_total": 129000,
    "profit": 211000,
    "margin_percent": "30.58",
    "stock_quantity": 5,
    "stock_value": 380000,
    "expense_percent": "18.70",
}

UPDATED_SALE_METRICS = {
    "sold_quantity": 2,
    "revenue": 300000,
    "cost": 130000,
    "expenses": {
        "commission": 30000,
        "logistics": 10000,
        "advertising": 15000,
    },
    "expense_total": 55000,
    "profit": 115000,
    "margin_percent": "38.33",
}

EXPECTED_PRODUCT_METRICS = {
    1: {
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
    },
    2: {
        "sold_quantity": 2,
        "revenue": 240000,
        "cost": 120000,
        "expenses": {
            "commission": 24000,
            "logistics": 12000,
            "advertising": 8000,
        },
        "expense_total": 44000,
        "profit": 76000,
        "margin_percent": "31.67",
    },
}

EXPECTED_MARKETPLACE_METRICS = {
    "ozon": {
        "sold_quantity": 4,
        "revenue": 540000,
        "cost": 250000,
        "expenses": {
            "commission": 54000,
            "logistics": 22000,
            "advertising": 23000,
        },
        "expense_total": 99000,
        "profit": 191000,
        "margin_percent": "35.37",
    },
    "wb": {
        "sold_quantity": 1,
        "revenue": 150000,
        "cost": 100000,
        "expenses": {
            "commission": 15000,
            "logistics": 5000,
            "advertising": 10000,
        },
        "expense_total": 30000,
        "profit": 20000,
        "margin_percent": "13.33",
    },
}

EXPECTED_INVENTORY_DEC_07 = [
    {
        "product_id": 1,
        "quantity": 2,
        "value": 200000,
        "average_unit_cost": 100000,
        "batches": [
            {
                "date": "2026-12-03",
                "quantity": 2,
                "unit_cost": 100000,
                "value": 200000,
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


def request_json(
    port: int,
    path: str,
    *,
    method: str = "GET",
    payload: dict | None = None,
) -> tuple[int, object]:
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    headers = {"Content-Type": "application/json"} if data is not None else {}
    request = urllib.request.Request(
        f"http://127.0.0.1:{port}{path}",
        data=data,
        headers=headers,
        method=method,
    )
    try:
        with urllib.request.urlopen(request) as response:
            body = response.read()
            return response.status, json.loads(body) if body else None
    except urllib.error.HTTPError as error:
        body = error.read()
        return error.code, json.loads(body) if body else None


def get_ok(port: int, path: str) -> object:
    status, body = request_json(port, path)
    assert status == 200, (path, status, body)
    return body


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


class ApiProcess:
    def __init__(self, database_path: Path):
        self.database_path = database_path
        self.port = 0
        self.process: subprocess.Popen[str] | None = None

    def start(self) -> None:
        self.port = free_port()
        self.process = start_api(f"sqlite:///{self.database_path}", self.port)
        wait_for_health(self.process, self.port)

    def stop(self) -> None:
        if self.process is not None and self.process.poll() is None:
            stop_api(self.process)
        self.process = None

    def restart(self) -> None:
        self.stop()
        self.start()


def run_scenario(name: str, check) -> None:
    with TemporaryDirectory(prefix=f"expim-qa-05-{name}-") as directory:
        temp_dir = Path(directory).resolve()
        database_path = temp_dir / "purchase.sqlite3"
        assert database_path.parent == temp_dir
        assert temp_dir != ROOT and ROOT not in temp_dir.parents
        assert not database_path.exists()
        # Isolation is confirmed before the API process opens the database.
        print(f"[{name}] isolated database: {database_path}")
        server = ApiProcess(database_path)
        server.start()
        try:
            check(server)
            print(f"[{name}] passed")
        finally:
            server.stop()


def fetch_journal(port: int, query: str = "") -> list[dict]:
    body = get_ok(port, f"/api/operations{query}")
    assert isinstance(body, list)
    return body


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


def strip_batch_ids(items: list[dict]) -> list[dict]:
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
        result.append(
            {
                "product_id": item["product_id"],
                "quantity": item["quantity"],
                "value": item["value"],
                "average_unit_cost": item["average_unit_cost"],
                "batches": batches,
            }
        )
    return result


def assert_reconciliation(port: int) -> None:
    operations = fetch_journal(port)
    purchases = {
        operation["id"]: operation
        for operation in operations
        if operation["kind"] == "purchase"
    }
    sales = [operation for operation in operations if operation["kind"] == "sale"]
    allocated_by_batch: dict[int, int] = {}
    details = []
    for sale in sales:
        detail = get_ok(port, f"/api/sales/{sale['id']}")
        assert isinstance(detail, dict)
        assert detail["id"] == sale["id"]
        assert (
            sum(line["quantity"] for line in detail["allocations"])
            == detail["quantity"]
        )
        for line in detail["allocations"]:
            batch = purchases[line["batch_id"]]
            assert batch["product_id"] == detail["product_id"]
            assert line["date"] == batch["date"]
            assert line["unit_cost"] == batch["unit_cost"]
            assert line["value"] == line["quantity"] * line["unit_cost"]
            assert batch["date"] <= detail["date"]
            allocated_by_batch[batch["id"]] = (
                allocated_by_batch.get(batch["id"], 0) + line["quantity"]
            )
        details.append(detail)

    for batch_id, batch in purchases.items():
        assert allocated_by_batch.get(batch_id, 0) <= batch["quantity"], batch_id

    inventory = get_ok(port, "/api/inventory")
    assert isinstance(inventory, list)
    item_by_product = {item["product_id"]: item for item in inventory}
    remaining_by_batch: dict[int, int] = {}
    for item in inventory:
        assert item["quantity"] > 0
        assert sum(batch["quantity"] for batch in item["batches"]) == item["quantity"]
        assert sum(batch["value"] for batch in item["batches"]) == item["value"]
        for batch in item["batches"]:
            assert batch["quantity"] > 0
            assert batch["value"] == batch["quantity"] * batch["unit_cost"]
            remaining_by_batch[batch["batch_id"]] = (
                remaining_by_batch.get(batch["batch_id"], 0) + batch["quantity"]
            )

    for batch_id, batch in purchases.items():
        assert (
            allocated_by_batch.get(batch_id, 0)
            + remaining_by_batch.get(batch_id, 0)
            == batch["quantity"]
        ), batch_id

    product_ids = {purchase["product_id"] for purchase in purchases.values()} | {
        detail["product_id"] for detail in details
    }
    for product_id in product_ids:
        product_purchases = [
            purchase
            for purchase in purchases.values()
            if purchase["product_id"] == product_id
        ]
        product_details = [
            detail for detail in details if detail["product_id"] == product_id
        ]
        remaining = item_by_product.get(product_id)
        remaining_quantity = remaining["quantity"] if remaining else 0
        remaining_value = remaining["value"] if remaining else 0
        assert sum(
            purchase["quantity"] for purchase in product_purchases
        ) == sum(detail["quantity"] for detail in product_details) + remaining_quantity
        assert sum(
            purchase["quantity"] * purchase["unit_cost"]
            for purchase in product_purchases
        ) == sum(
            detail["metrics"]["cost"] for detail in product_details
        ) + remaining_value


def assert_breakdown(port: int, group_by: str, expected: dict) -> None:
    groups = get_ok(
        port,
        "/api/analytics/breakdown"
        f"?date_from=2026-12-01&date_to=2026-12-07&group_by={group_by}",
    )
    assert isinstance(groups, list)
    by_key = {group["key"]: group for group in groups}
    assert set(by_key) == set(expected), (group_by, by_key.keys())
    for key, metrics in expected.items():
        assert by_key[key]["metrics"] == metrics, (group_by, key, by_key[key])


def check_recalculation(server: ApiProcess) -> None:
    port = server.port
    baseline_journal = fetch_journal(port)
    assert len(baseline_journal) == BASELINE_JOURNAL_LENGTH
    baseline_sale = find_operation(baseline_journal, "sale", UPDATED_SALE_DATE, 1)
    baseline_batch = find_operation(
        baseline_journal, "purchase", "2026-12-01", 1
    )
    before = get_ok(port, f"/api/sales/{baseline_sale['id']}")
    assert isinstance(before, dict)
    assert [
        (
            line["date"],
            line["quantity"],
            line["unit_cost"],
            line["value"],
        )
        for line in before["allocations"]
    ] == [
        ("2026-12-01", 1, 80000, 80000),
        ("2026-12-03", 1, 100000, 100000),
    ]
    assert before["metrics"]["cost"] == 180000
    assert before["metrics"]["profit"] == 65000
    assert before["metrics"]["margin_percent"] == "21.67"
    assert (
        get_ok(
            port,
            "/api/analytics/summary?date_from=2026-12-01&date_to=2026-12-07",
        )
        == BASELINE_SUMMARY
    )

    status, created = request_json(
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
    assert status == 201, (status, created)
    assert isinstance(created, dict)
    assert isinstance(created["id"], int) and created["id"] > 0
    assert created["kind"] == "purchase"
    assert created["date"] == "2026-11-30"
    assert created["product_id"] == 1
    assert created["quantity"] == 1
    assert created["unit_cost"] == 50000

    operations = fetch_journal(port)
    assert len(operations) == BASELINE_JOURNAL_LENGTH + 1
    new_purchases = [
        operation
        for operation in operations
        if operation["kind"] == "purchase"
        and operation["date"] == "2026-11-30"
    ]
    assert new_purchases == [created]
    assert operations[0] == created

    december = fetch_journal(
        port, "?date_from=2026-12-01&date_to=2026-12-07"
    )
    assert december == baseline_journal
    assert new_purchases[0] not in december
    november_30 = fetch_journal(
        port, "?date_from=2026-11-30&date_to=2026-11-30"
    )
    assert november_30 == [created]

    after = get_ok(port, f"/api/sales/{baseline_sale['id']}")
    assert isinstance(after, dict)
    assert after["id"] == baseline_sale["id"]
    assert after["allocations"] == [
        {
            "batch_id": created["id"],
            "date": "2026-11-30",
            "quantity": 1,
            "unit_cost": 50000,
            "value": 50000,
        },
        {
            "batch_id": baseline_batch["id"],
            "date": "2026-12-01",
            "quantity": 1,
            "unit_cost": 80000,
            "value": 80000,
        },
    ]
    assert after["metrics"] == UPDATED_SALE_METRICS
    assert (
        get_ok(
            port,
            "/api/analytics/summary?date_from=2026-12-01&date_to=2026-12-07",
        )
        == UPDATED_SUMMARY
    )

    assert_breakdown(port, "product", EXPECTED_PRODUCT_METRICS)
    assert_breakdown(port, "marketplace", EXPECTED_MARKETPLACE_METRICS)

    inventory = get_ok(port, "/api/inventory?date_to=2026-12-07")
    assert isinstance(inventory, list)
    assert strip_batch_ids(inventory) == EXPECTED_INVENTORY_DEC_07
    assert_reconciliation(port)

    server.restart()
    port = server.port
    operations_after_restart = fetch_journal(port)
    assert operations_after_restart == operations
    assert operations_after_restart.count(created) == 1
    assert (
        fetch_journal(port, "?date_from=2026-12-01&date_to=2026-12-07")
        == baseline_journal
    )
    assert (
        fetch_journal(port, "?date_from=2026-11-30&date_to=2026-11-30")
        == [created]
    )
    assert get_ok(port, f"/api/sales/{baseline_sale['id']}") == after
    assert (
        get_ok(
            port,
            "/api/analytics/summary?date_from=2026-12-01&date_to=2026-12-07",
        )
        == UPDATED_SUMMARY
    )
    inventory_after_restart = get_ok(port, "/api/inventory?date_to=2026-12-07")
    assert isinstance(inventory_after_restart, list)
    assert strip_batch_ids(inventory_after_restart) == EXPECTED_INVENTORY_DEC_07


def check_kopecks(server: ApiProcess) -> None:
    port = server.port
    status, created = request_json(
        port,
        "/api/purchases",
        method="POST",
        payload={
            "date": "2026-12-08",
            "product_id": 2,
            "quantity": 2,
            "unit_cost": 1205,
        },
    )
    assert status == 201, (status, created)
    assert isinstance(created, dict)
    assert created["unit_cost"] == 1205
    assert created["quantity"] == 2
    assert created["product_id"] == 2
    assert created["date"] == "2026-12-08"

    operations = fetch_journal(port)
    matches = [
        operation
        for operation in operations
        if operation["kind"] == "purchase"
        and operation["date"] == "2026-12-08"
    ]
    assert matches == [created]

    inventory = get_ok(port, "/api/inventory?date_to=2026-12-08")
    assert isinstance(inventory, list)
    by_product = {item["product_id"]: item for item in inventory}
    product_b = by_product[2]
    assert product_b["quantity"] == 5
    assert product_b["value"] == 182410
    assert product_b["average_unit_cost"] == 36482
    assert [
        (batch["date"], batch["quantity"], batch["unit_cost"], batch["value"])
        for batch in product_b["batches"]
    ] == [
        ("2026-12-04", 3, 60000, 180000),
        ("2026-12-08", 2, 1205, 2410),
    ]
    assert product_b["batches"][1]["batch_id"] == created["id"]

    sale = find_operation(fetch_journal(port), "sale", "2026-12-07", 2)
    detail = get_ok(port, f"/api/sales/{sale['id']}")
    assert isinstance(detail, dict)
    assert detail["metrics"]["cost"] == 120000
    assert detail["metrics"]["profit"] == 76000
    assert (
        get_ok(
            port,
            "/api/analytics/summary?date_from=2026-12-01&date_to=2026-12-07",
        )
        == BASELINE_SUMMARY
    )
    assert_reconciliation(port)


def assert_422(body: object, field: str) -> None:
    assert isinstance(body, dict), body
    detail = body.get("detail")
    assert isinstance(detail, list) and detail, body
    assert detail[0]["loc"] == ["body", field], detail
    assert {"loc", "msg", "type"} <= detail[0].keys(), detail


def check_validation(server: ApiProcess) -> None:
    port = server.port
    baseline_journal = fetch_journal(port)

    invalid_payloads = [
        (
            {
                "date": "2026-12-02",
                "product_id": 1,
                "quantity": 0,
                "unit_cost": 50000,
            },
            "quantity",
        ),
        (
            {
                "date": "2026-12-02",
                "product_id": 1,
                "quantity": -1,
                "unit_cost": 50000,
            },
            "quantity",
        ),
        (
            {
                "date": "2026-12-02",
                "product_id": 1,
                "quantity": 1,
                "unit_cost": -1,
            },
            "unit_cost",
        ),
        (
            {
                "date": "not-a-date",
                "product_id": 1,
                "quantity": 1,
                "unit_cost": 50000,
            },
            "date",
        ),
        (
            {
                "date": "2026-12-02",
                "product_id": 1,
                "quantity": 1,
            },
            "unit_cost",
        ),
    ]
    for payload, field in invalid_payloads:
        status, body = request_json(
            port, "/api/purchases", method="POST", payload=payload
        )
        assert status == 422, (payload, status, body)
        assert_422(body, field)

    status, body = request_json(
        port,
        "/api/purchases",
        method="POST",
        payload={
            "date": "2026-12-02",
            "product_id": 999,
            "quantity": 1,
            "unit_cost": 50000,
        },
    )
    assert status == 404, (status, body)
    assert isinstance(body, dict)
    assert set(body) == {"detail"}
    assert isinstance(body["detail"], str) and body["detail"]

    assert fetch_journal(port) == baseline_journal
    assert (
        get_ok(
            port,
            "/api/analytics/summary?date_from=2026-12-01&date_to=2026-12-07",
        )
        == BASELINE_SUMMARY
    )
    assert_reconciliation(port)


def main() -> None:
    scenarios = [
        ("recalculation", check_recalculation),
        ("kopecks", check_kopecks),
        ("validation", check_validation),
    ]
    for name, check in scenarios:
        run_scenario(name, check)
    print("backdated purchase isolated API checks passed")


if __name__ == "__main__":
    main()
