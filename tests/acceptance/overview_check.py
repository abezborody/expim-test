"""Independent API acceptance check for the financial overview endpoint."""

import json
import os
import socket
import sqlite3
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
API_DIR = ROOT / "apps" / "api"
FIXTURE_PATH = ROOT / "docs" / "fixtures" / "demo.json"
REPORT_SQL_PATH = API_DIR / "app" / "sql" / "financial_report.sql"

BASELINE = {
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

DAY_03 = {
    "sold_quantity": 0,
    "revenue": 0,
    "cost": 0,
    "expenses": {"commission": 0, "logistics": 0, "advertising": 0},
    "expense_total": 0,
    "profit": 0,
    "margin_percent": None,
    "expense_percent": None,
    "stock_quantity": 4,
    "stock_value": 380000,
}

DAY_04 = {
    "sold_quantity": 0,
    "revenue": 0,
    "cost": 0,
    "expenses": {"commission": 0, "logistics": 0, "advertising": 0},
    "expense_total": 0,
    "profit": 0,
    "margin_percent": None,
    "expense_percent": None,
    "stock_quantity": 9,
    "stock_value": 680000,
}

DAY_05 = {
    "sold_quantity": 2,
    "revenue": 300000,
    "cost": 180000,
    "expenses": {
        "commission": 30000,
        "logistics": 10000,
        "advertising": 15000,
    },
    "expense_total": 55000,
    "profit": 65000,
    "margin_percent": "21.67",
    "expense_percent": "18.33",
    "stock_quantity": 7,
    "stock_value": 500000,
}

DAY_06 = {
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
    "expense_percent": "20.00",
    "stock_quantity": 6,
    "stock_value": 400000,
}

ONLY_FROM_DEC_06 = {
    "sold_quantity": 3,
    "revenue": 390000,
    "cost": 220000,
    "expenses": {
        "commission": 39000,
        "logistics": 17000,
        "advertising": 18000,
    },
    "expense_total": 74000,
    "profit": 96000,
    "margin_percent": "24.62",
    "expense_percent": "18.97",
    "stock_quantity": 4,
    "stock_value": 280000,
}

ONLY_TO_DEC_05 = {
    "sold_quantity": 2,
    "revenue": 300000,
    "cost": 180000,
    "expenses": {
        "commission": 30000,
        "logistics": 10000,
        "advertising": 15000,
    },
    "expense_total": 55000,
    "profit": 65000,
    "margin_percent": "21.67",
    "expense_percent": "18.33",
    "stock_quantity": 7,
    "stock_value": 500000,
}

EMPTY_PERIOD = {
    "sold_quantity": 0,
    "revenue": 0,
    "cost": 0,
    "expenses": {"commission": 0, "logistics": 0, "advertising": 0},
    "expense_total": 0,
    "profit": 0,
    "margin_percent": None,
    "expense_percent": None,
    "stock_quantity": 4,
    "stock_value": 280000,
}

SCENARIOS = [
    (
        "baseline_01_07",
        {"date_from": "2026-12-01", "date_to": "2026-12-07"},
        BASELINE,
        {"full_history": True},
    ),
    ("unbounded", {}, BASELINE, {}),
    (
        "day_03",
        {"date_from": "2026-12-01", "date_to": "2026-12-03"},
        DAY_03,
        {},
    ),
    (
        "day_04",
        {"date_from": "2026-12-01", "date_to": "2026-12-04"},
        DAY_04,
        {},
    ),
    (
        "day_05_row_multiplication",
        {"date_from": "2026-12-05", "date_to": "2026-12-05"},
        DAY_05,
        {"row_multiplication": True},
    ),
    (
        "day_06",
        {"date_from": "2026-12-06", "date_to": "2026-12-06"},
        DAY_06,
        {},
    ),
    (
        "only_from",
        {"date_from": "2026-12-06"},
        ONLY_FROM_DEC_06,
        {},
    ),
    (
        "only_to",
        {"date_to": "2026-12-05"},
        ONLY_TO_DEC_05,
        {},
    ),
    (
        "empty_period",
        {"date_from": "2026-12-08", "date_to": "2026-12-31"},
        EMPTY_PERIOD,
        {},
    ),
]


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def request_json(
    port: int, path: str, expected_status: int = 200
) -> dict[str, Any] | list[Any]:
    url = f"http://127.0.0.1:{port}{path}"
    try:
        with urllib.request.urlopen(url) as response:
            status = response.status
            body = json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        status = error.code
        body = json.loads(error.read().decode("utf-8"))
    assert status == expected_status, (path, status, expected_status, body)
    return body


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


def percent(numerator: int, denominator: int) -> str | None:
    if denominator == 0:
        return None
    value = (
        Decimal(numerator) * Decimal(100) / Decimal(denominator)
    ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    if value == 0:
        value = Decimal("0.00")
    return str(value)


def build_reference(
    fixture: dict[str, Any],
) -> tuple[
    list[dict[str, Any]],
    list[dict[str, Any]],
    dict[int, list[dict[str, Any]]],
]:
    purchases = [
        {
            "id": index,
            "date": date.fromisoformat(item["date"]),
            "product_id": item["product_id"],
            "quantity": item["quantity"],
            "unit_cost": item["unit_cost"],
        }
        for index, item in enumerate(fixture["purchases"], start=1)
    ]
    sales = [
        {
            "id": index,
            "date": date.fromisoformat(item["date"]),
            "product_id": item["product_id"],
            "quantity": item["quantity"],
            "unit_price": item["unit_price"],
            "expenses": item.get("expenses", {}),
        }
        for index, item in enumerate(fixture["sales"], start=1)
    ]
    purchases_by_id = {purchase["id"]: purchase for purchase in purchases}

    allocations: dict[int, list[dict[str, Any]]] = {}
    product_ids = sorted(
        {item["product_id"] for item in purchases}
        | {item["product_id"] for item in sales}
    )
    for product_id in product_ids:
        events: list[tuple[date, int, int, dict[str, Any]]] = []
        for purchase in purchases:
            if purchase["product_id"] == product_id:
                events.append((purchase["date"], 0, purchase["id"], purchase))
        for sale in sales:
            if sale["product_id"] == product_id:
                events.append((sale["date"], 1, sale["id"], sale))
        events.sort(key=lambda event: (event[0], event[1], event[2]))

        queue: list[list[int]] = []
        for _, kind, _, item in events:
            if kind == 0:
                queue.append([item["id"], item["quantity"]])
                continue
            needed = item["quantity"]
            available = sum(quantity for _, quantity in queue)
            assert available >= needed, (product_id, item["id"], available, needed)
            lines: list[dict[str, Any]] = []
            while needed:
                batch_id, quantity = queue[0]
                take = min(needed, quantity)
                lines.append(
                    {
                        "batch_id": batch_id,
                        "quantity": take,
                        "unit_cost": purchases_by_id[batch_id]["unit_cost"],
                    }
                )
                needed -= take
                quantity -= take
                if quantity == 0:
                    queue.pop(0)
                else:
                    queue[0][1] = quantity
            allocations[item["id"]] = lines
    return purchases, sales, allocations


def reference_summary(
    reference: tuple[
        list[dict[str, Any]],
        list[dict[str, Any]],
        dict[int, list[dict[str, Any]]],
    ],
    query: dict[str, str],
) -> dict[str, Any]:
    purchases, sales, allocations = reference
    date_from = (
        date.fromisoformat(query["date_from"]) if query.get("date_from") else None
    )
    date_to = date.fromisoformat(query["date_to"]) if query.get("date_to") else None
    selected = [
        sale
        for sale in sales
        if (date_from is None or sale["date"] >= date_from)
        and (date_to is None or sale["date"] <= date_to)
    ]

    revenue = sum(sale["quantity"] * sale["unit_price"] for sale in selected)
    cost = sum(
        line["quantity"] * line["unit_cost"]
        for sale in selected
        for line in allocations[sale["id"]]
    )
    expenses = {
        category: sum(sale["expenses"].get(category, 0) for sale in selected)
        for category in ("commission", "logistics", "advertising")
    }
    expense_total = sum(expenses.values())
    profit = revenue - cost - expense_total

    stock_quantity = 0
    stock_value = 0
    for purchase in purchases:
        if date_to is not None and purchase["date"] > date_to:
            continue
        allocated = sum(
            line["quantity"]
            for sale in sales
            if date_to is None or sale["date"] <= date_to
            for line in allocations[sale["id"]]
            if line["batch_id"] == purchase["id"]
        )
        remaining = purchase["quantity"] - allocated
        assert remaining >= 0, (purchase["id"], remaining)
        if remaining > 0:
            stock_quantity += remaining
            stock_value += remaining * purchase["unit_cost"]

    return {
        "sold_quantity": sum(sale["quantity"] for sale in selected),
        "revenue": revenue,
        "cost": cost,
        "expenses": expenses,
        "expense_total": expense_total,
        "profit": profit,
        "margin_percent": percent(profit, revenue),
        "expense_percent": percent(expense_total, revenue),
        "stock_quantity": stock_quantity,
        "stock_value": stock_value,
    }


def build_query(query: dict[str, str]) -> str:
    params = [f"{key}={value}" for key, value in query.items()]
    return f"?{'&'.join(params)}" if params else ""


def assert_sql_and_api(
    database_path: Path,
    port: int,
    query: dict[str, str],
    expected: dict[str, Any],
    reference: tuple[
        list[dict[str, Any]],
        list[dict[str, Any]],
        dict[int, list[dict[str, Any]]],
    ],
) -> None:
    body = request_json(port, "/api/analytics/summary" + build_query(query))
    assert body == expected, (query, body, expected)
    assert body == reference_summary(reference, query), query

    statement = REPORT_SQL_PATH.read_text(encoding="utf-8")
    with sqlite3.connect(database_path) as connection:
        connection.row_factory = sqlite3.Row
        row = connection.execute(
            statement,
            {
                "date_from": query.get("date_from"),
                "date_to": query.get("date_to"),
            },
        ).fetchone()
    assert row is not None
    expected_row = {
        "sold_quantity": expected["sold_quantity"],
        "revenue": expected["revenue"],
        "cost": expected["cost"],
        "commission": expected["expenses"]["commission"],
        "logistics": expected["expenses"]["logistics"],
        "advertising": expected["expenses"]["advertising"],
        "expense_total": expected["expense_total"],
        "profit": expected["profit"],
        "stock_quantity": expected["stock_quantity"],
        "stock_value": expected["stock_value"],
    }
    assert dict(row) == expected_row, (query, dict(row), expected_row)

    date_to = query.get("date_to")
    inventory_path = (
        f"/api/inventory?date_to={date_to}" if date_to else "/api/inventory"
    )
    inventory = request_json(port, inventory_path)
    assert isinstance(inventory, list)
    assert sum(item["quantity"] for item in inventory) == expected["stock_quantity"]
    assert sum(item["value"] for item in inventory) == expected["stock_value"]


def assert_full_history_reconciliation(
    port: int, expected: dict[str, Any]
) -> None:
    operations = request_json(port, "/api/operations")
    assert isinstance(operations, list)
    purchases = [item for item in operations if item["kind"] == "purchase"]
    sales = [item for item in operations if item["kind"] == "sale"]
    assert len(purchases) == 3
    assert len(sales) == 3

    purchases_by_id = {item["id"]: item for item in purchases}
    details = []
    for sale in sales:
        detail = request_json(port, f"/api/sales/{sale['id']}")
        assert isinstance(detail, dict)
        assert detail["id"] == sale["id"]
        assert (
            sum(line["quantity"] for line in detail["allocations"])
            == detail["quantity"]
        )
        for line in detail["allocations"]:
            batch = purchases_by_id[line["batch_id"]]
            assert line["unit_cost"] == batch["unit_cost"]
            assert batch["date"] <= detail["date"]
        details.append(detail)

    sold = sum(detail["quantity"] for detail in details)
    revenue = sum(detail["metrics"]["revenue"] for detail in details)
    cost = sum(detail["metrics"]["cost"] for detail in details)
    expenses = {
        category: sum(
            detail["metrics"]["expenses"][category] for detail in details
        )
        for category in ("commission", "logistics", "advertising")
    }
    expense_total = sum(expenses.values())
    profit = sum(detail["metrics"]["profit"] for detail in details)
    assert sold == expected["sold_quantity"]
    assert revenue == expected["revenue"]
    assert cost == expected["cost"]
    assert expenses == expected["expenses"]
    assert expense_total == expected["expense_total"]
    assert profit == expected["profit"]

    inventory = request_json(port, "/api/inventory?date_to=2026-12-07")
    assert isinstance(inventory, list)
    inventory_by_product = {item["product_id"]: item for item in inventory}
    product_ids = {item["product_id"] for item in purchases} | {
        detail["product_id"] for detail in details
    }
    purchased_quantity = sum(item["quantity"] for item in purchases)
    purchased_value = sum(
        item["quantity"] * item["unit_cost"] for item in purchases
    )
    assert purchased_quantity == expected["sold_quantity"] + expected[
        "stock_quantity"
    ]
    assert purchased_value == expected["cost"] + expected["stock_value"]
    for product_id in product_ids:
        product_purchases = [
            item for item in purchases if item["product_id"] == product_id
        ]
        product_sales = [
            detail for detail in details if detail["product_id"] == product_id
        ]
        remaining = inventory_by_product.get(product_id)
        remaining_quantity = remaining["quantity"] if remaining else 0
        remaining_value = remaining["value"] if remaining else 0
        assert sum(item["quantity"] for item in product_purchases) == sum(
            detail["quantity"] for detail in product_sales
        ) + remaining_quantity
        assert sum(
            item["quantity"] * item["unit_cost"] for item in product_purchases
        ) == sum(detail["metrics"]["cost"] for detail in product_sales) + (
            remaining_value
        )


def assert_row_multiplication(port: int, expected: dict[str, Any]) -> None:
    operations = request_json(
        port, "/api/operations?date_from=2026-12-05&date_to=2026-12-05"
    )
    assert isinstance(operations, list)
    sales = [item for item in operations if item["kind"] == "sale"]
    assert len(sales) == 1
    detail = request_json(port, f"/api/sales/{sales[0]['id']}")
    assert isinstance(detail, dict)
    assert [
        (line["date"], line["quantity"], line["unit_cost"], line["value"])
        for line in detail["allocations"]
    ] == [
        ("2026-12-01", 1, 80000, 80000),
        ("2026-12-03", 1, 100000, 100000),
    ]
    assert detail["expenses"] == expected["expenses"]
    for key in (
        "sold_quantity",
        "revenue",
        "cost",
        "expenses",
        "expense_total",
        "profit",
        "margin_percent",
    ):
        assert detail["metrics"][key] == expected[key], key


def run_scenario(
    name: str,
    query: dict[str, str],
    expected: dict[str, Any],
    checks: dict[str, bool],
    reference: tuple[
        list[dict[str, Any]],
        list[dict[str, Any]],
        dict[int, list[dict[str, Any]]],
    ],
) -> None:
    with TemporaryDirectory(prefix=f"expim-qa-overview-{name}-") as directory:
        temp_dir = Path(directory).resolve()
        database_path = temp_dir / "overview.sqlite3"
        assert database_path.parent == temp_dir
        assert ROOT.resolve() not in database_path.parents
        assert not database_path.exists()
        print(f"[{name}] isolated database: {database_path}")

        port = free_port()
        process = start_api(f"sqlite:///{database_path}", port)
        try:
            wait_for_health(process, port)
            assert_sql_and_api(database_path, port, query, expected, reference)
            if checks.get("full_history"):
                assert_full_history_reconciliation(port, expected)
            if checks.get("row_multiplication"):
                assert_row_multiplication(port, expected)
            print(f"[{name}] passed")
        finally:
            if process.poll() is None:
                stop_api(process)


def run_reverse_scenario(reference: tuple[Any, ...]) -> None:
    with TemporaryDirectory(prefix="expim-qa-overview-reverse-") as directory:
        temp_dir = Path(directory).resolve()
        database_path = temp_dir / "overview.sqlite3"
        assert database_path.parent == temp_dir
        assert ROOT.resolve() not in database_path.parents
        assert not database_path.exists()
        print(f"[reverse_period] isolated database: {database_path}")

        port = free_port()
        process = start_api(f"sqlite:///{database_path}", port)
        try:
            wait_for_health(process, port)
            body = request_json(
                port,
                "/api/analytics/summary?date_from=2026-12-07&date_to=2026-12-01",
                expected_status=422,
            )
            assert isinstance(body, dict)
            detail = body.get("detail")
            assert isinstance(detail, list) and detail
            for item in detail:
                assert isinstance(item, dict)
                assert {"loc", "msg", "type"} <= item.keys()
                assert isinstance(item["loc"], list)
                assert isinstance(item["msg"], str) and item["msg"]
                assert isinstance(item["type"], str) and item["type"]
            baseline = request_json(
                port,
                "/api/analytics/summary?date_from=2026-12-01&date_to=2026-12-07",
            )
            assert baseline == reference_summary(
                reference,
                {"date_from": "2026-12-01", "date_to": "2026-12-07"},
            )
            print("[reverse_period] passed")
        finally:
            if process.poll() is None:
                stop_api(process)


def main() -> None:
    fixture = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
    reference = build_reference(fixture)
    for name, query, expected, checks in SCENARIOS:
        run_scenario(name, query, expected, checks, reference)
    run_reverse_scenario(reference)
    print("overview summary acceptance checks passed")


if __name__ == "__main__":
    main()
