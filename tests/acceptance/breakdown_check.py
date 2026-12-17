"""Independent API checks for the product/marketplace breakdown endpoint."""

from __future__ import annotations

import json
import os
import re
import socket
import sqlite3
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
API_DIR = ROOT / "apps" / "api"

EXPENSE_CATEGORIES = ("commission", "logistics", "advertising")
MARKETPLACE_NAMES = {"ozon": "Ozon", "wb": "Wildberries"}

BASELINE_PRODUCTS = [
    {
        "key": 1,
        "name": "Товар А",
        "metrics": {
            "sold_quantity": 3,
            "revenue": 450000,
            "cost": 280000,
            "expenses": {
                "commission": 45000,
                "logistics": 15000,
                "advertising": 25000,
            },
            "expense_total": 85000,
            "profit": 85000,
            "margin_percent": "18.89",
        },
    },
    {
        "key": 2,
        "name": "Товар Б",
        "metrics": {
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
    },
]

BASELINE_MARKETPLACES = [
    {
        "key": "ozon",
        "name": "Ozon",
        "metrics": {
            "sold_quantity": 4,
            "revenue": 540000,
            "cost": 300000,
            "expenses": {
                "commission": 54000,
                "logistics": 22000,
                "advertising": 23000,
            },
            "expense_total": 99000,
            "profit": 141000,
            "margin_percent": "26.11",
        },
    },
    {
        "key": "wb",
        "name": MARKETPLACE_NAMES["wb"],
        "metrics": {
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
    },
]

DAY_06_PRODUCT = {
    "key": 1,
    "name": "Товар А",
    "metrics": {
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

EDGE_PRODUCTS = [
    {
        "key": 1,
        "name": "Товар А",
        "metrics": {
            "sold_quantity": 1,
            "revenue": 20000,
            "cost": 10000,
            "expenses": {"commission": 0, "logistics": 0, "advertising": 0},
            "expense_total": 0,
            "profit": 10000,
            "margin_percent": "50.00",
        },
        "sale_ids": [1],
    },
    {
        "key": 2,
        "name": "Товар Б",
        "metrics": {
            "sold_quantity": 1,
            "revenue": 10000,
            "cost": 20000,
            "expenses": {"commission": 0, "logistics": 0, "advertising": 0},
            "expense_total": 0,
            "profit": -10000,
            "margin_percent": "-100.00",
        },
        "sale_ids": [2],
    },
    {
        "key": 3,
        "name": "Товар В",
        "metrics": {
            "sold_quantity": 1,
            "revenue": 0,
            "cost": 10000,
            "expenses": {"commission": 0, "logistics": 0, "advertising": 1000},
            "expense_total": 1000,
            "profit": -11000,
            "margin_percent": None,
        },
        "sale_ids": [3],
    },
]

EDGE_MARKETPLACES = [
    {
        "key": "ozon",
        "name": "Ozon",
        "metrics": {
            "sold_quantity": 3,
            "revenue": 30000,
            "cost": 40000,
            "expenses": {"commission": 0, "logistics": 0, "advertising": 1000},
            "expense_total": 1000,
            "profit": -11000,
            "margin_percent": "-36.67",
        },
        "sale_ids": [1, 2, 3],
    }
]

EDGE_SUMMARY = {
    "sold_quantity": 3,
    "revenue": 30000,
    "cost": 40000,
    "expenses": {"commission": 0, "logistics": 0, "advertising": 1000},
    "expense_total": 1000,
    "profit": -11000,
    "margin_percent": "-36.67",
    "expense_percent": "3.33",
    "stock_quantity": 0,
    "stock_value": 0,
}


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def request_json(
    port: int,
    path: str,
    params: dict[str, str] | None = None,
    expected_status: int = 200,
) -> Any:
    query = f"?{urllib.parse.urlencode(params)}" if params else ""
    url = f"http://127.0.0.1:{port}{path}{query}"
    try:
        with urllib.request.urlopen(url) as response:
            status = response.status
            body = json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        status = error.code
        body = json.loads(error.read().decode("utf-8"))
    assert status == expected_status, (
        path,
        params,
        status,
        expected_status,
        body,
    )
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


def seed_edge_cases(database_path: Path) -> None:
    """Create a disposable SQLite database with loss and zero-revenue sales."""
    connection = sqlite3.connect(database_path)
    try:
        connection.executescript(
            """
            PRAGMA foreign_keys = ON;
            CREATE TABLE products (
                id INTEGER NOT NULL PRIMARY KEY,
                sku VARCHAR NOT NULL UNIQUE,
                name VARCHAR NOT NULL
            );
            CREATE TABLE marketplaces (
                id INTEGER NOT NULL PRIMARY KEY,
                code VARCHAR NOT NULL UNIQUE,
                name VARCHAR NOT NULL
            );
            CREATE TABLE marketplace_products (
                id INTEGER NOT NULL PRIMARY KEY,
                product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
                marketplace_id INTEGER NOT NULL REFERENCES marketplaces(id) ON DELETE CASCADE,
                external_sku VARCHAR NOT NULL,
                UNIQUE (marketplace_id, external_sku),
                UNIQUE (product_id, marketplace_id)
            );
            CREATE TABLE purchase_batches (
                id INTEGER NOT NULL PRIMARY KEY,
                product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
                date DATE NOT NULL,
                quantity INTEGER NOT NULL CHECK (quantity > 0),
                unit_cost BIGINT NOT NULL CHECK (unit_cost >= 0)
            );
            CREATE INDEX ix_purchase_batches_product_history
                ON purchase_batches (product_id, date, id);
            CREATE TABLE sales (
                id INTEGER NOT NULL PRIMARY KEY,
                marketplace_product_id INTEGER NOT NULL
                    REFERENCES marketplace_products(id) ON DELETE RESTRICT,
                date DATE NOT NULL,
                quantity INTEGER NOT NULL CHECK (quantity > 0),
                unit_price BIGINT NOT NULL CHECK (unit_price >= 0)
            );
            CREATE INDEX ix_sales_marketplace_history
                ON sales (marketplace_product_id, date, id);
            CREATE TABLE expenses (
                id INTEGER NOT NULL PRIMARY KEY,
                sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
                category VARCHAR NOT NULL
                    CHECK (category IN ('commission', 'logistics', 'advertising')),
                amount BIGINT NOT NULL CHECK (amount >= 0),
                UNIQUE (sale_id, category)
            );
            CREATE TABLE sale_allocations (
                id INTEGER NOT NULL PRIMARY KEY,
                sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
                purchase_batch_id INTEGER NOT NULL
                    REFERENCES purchase_batches(id) ON DELETE RESTRICT,
                quantity INTEGER NOT NULL CHECK (quantity > 0),
                unit_cost BIGINT NOT NULL CHECK (unit_cost >= 0),
                UNIQUE (sale_id, purchase_batch_id)
            );
            CREATE INDEX ix_sale_allocations_purchase_batch
                ON sale_allocations (purchase_batch_id);
            """
        )
        connection.executemany(
            "INSERT INTO products (id, sku, name) VALUES (?, ?, ?)",
            [
                (1, "PRODUCT-A", "Товар А"),
                (2, "PRODUCT-B", "Товар Б"),
                (3, "PRODUCT-C", "Товар В"),
            ],
        )
        connection.executemany(
            "INSERT INTO marketplaces (id, code, name) VALUES (?, ?, ?)",
            [(1, "ozon", "Ozon"), (2, "wb", "Wildberries")],
        )
        connection.executemany(
            "INSERT INTO marketplace_products "
            "(id, product_id, marketplace_id, external_sku) VALUES (?, ?, ?, ?)",
            [
                (1, 1, 1, "OZ-A"),
                (2, 2, 1, "OZ-B"),
                (3, 3, 1, "OZ-C"),
            ],
        )
        connection.executemany(
            "INSERT INTO purchase_batches "
            "(id, product_id, date, quantity, unit_cost) VALUES (?, ?, ?, ?, ?)",
            [
                (1, 1, "2026-12-01", 1, 10000),
                (2, 2, "2026-12-01", 1, 20000),
                (3, 3, "2026-12-01", 1, 10000),
            ],
        )
        connection.executemany(
            "INSERT INTO sales "
            "(id, marketplace_product_id, date, quantity, unit_price) "
            "VALUES (?, ?, ?, ?, ?)",
            [
                (1, 1, "2026-12-05", 1, 20000),
                (2, 2, "2026-12-05", 1, 10000),
                (3, 3, "2026-12-05", 1, 0),
            ],
        )
        expense_rows = []
        for sale_id in (1, 2, 3):
            for category in EXPENSE_CATEGORIES:
                amount = 1000 if sale_id == 3 and category == "advertising" else 0
                expense_rows.append((sale_id, category, amount))
        connection.executemany(
            "INSERT INTO expenses (sale_id, category, amount) VALUES (?, ?, ?)",
            expense_rows,
        )
        connection.executemany(
            "INSERT INTO sale_allocations "
            "(sale_id, purchase_batch_id, quantity, unit_cost) "
            "VALUES (?, ?, ?, ?)",
            [
                (1, 1, 1, 10000),
                (2, 2, 1, 20000),
                (3, 3, 1, 10000),
            ],
        )
        connection.commit()
    finally:
        connection.close()


def run_scenario(
    name: str,
    check: Callable[[int], None],
    seed: Callable[[Path], None] | None = None,
) -> None:
    with TemporaryDirectory(prefix=f"expim-qa-03-{name}-") as directory:
        temp_dir = Path(directory).resolve()
        database_path = temp_dir / "breakdown.sqlite3"
        assert database_path.parent == temp_dir
        assert temp_dir != ROOT and ROOT not in temp_dir.parents
        assert not database_path.exists()
        print(f"[{name}] isolated database: {database_path}")
        if seed is not None:
            seed(database_path)
        port = free_port()
        process = start_api(f"sqlite:///{database_path}", port)
        try:
            wait_for_health(process, port)
            check(port)
            print(f"[{name}] passed")
        finally:
            if process.poll() is None:
                stop_api(process)


def expected_percent(profit: int, revenue: int) -> str | None:
    if revenue == 0:
        return None
    value = (
        Decimal(profit) * Decimal(100) / Decimal(revenue)
    ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    if value == 0:
        value = Decimal("0.00")
    return str(value)


def assert_metrics(metrics: dict[str, Any], expected: dict[str, Any]) -> None:
    assert metrics == expected, (metrics, expected)
    assert metrics["expense_total"] == sum(
        metrics["expenses"][category] for category in EXPENSE_CATEGORIES
    )
    assert (
        metrics["profit"]
        == metrics["revenue"] - metrics["cost"] - metrics["expense_total"]
    )
    assert metrics["margin_percent"] == expected_percent(
        metrics["profit"], metrics["revenue"]
    )
    if metrics["margin_percent"] is not None:
        assert re.fullmatch(r"-?[0-9]+\.[0-9]{2}", metrics["margin_percent"])


def assert_breakdown(
    port: int,
    params: dict[str, str],
    group_by: str,
    expected_groups: list[dict[str, Any]],
    expected_sale_ids: dict[Any, list[int]] | None = None,
) -> list[dict[str, Any]]:
    body = request_json(port, "/api/analytics/breakdown", params)
    assert isinstance(body, list)
    assert len(body) == len(expected_groups), (params, body, expected_groups)
    for group, expected in zip(body, expected_groups, strict=True):
        assert set(group) == {"key", "name", "metrics", "sale_ids"}
        key = group["key"]
        if group_by == "product":
            assert type(key) is int and key >= 1
        else:
            assert key in MARKETPLACE_NAMES, key
        assert key == expected["key"], (key, expected["key"])
        if group_by == "marketplace":
            if key == "wb":
                assert group["name"] in ("WB", "Wildberries")
            else:
                assert group["name"] == "Ozon"
        else:
            assert group["name"] == expected["name"]
        assert_metrics(group["metrics"], expected["metrics"])
        sale_ids = group["sale_ids"]
        assert isinstance(sale_ids, list) and sale_ids
        assert all(type(sale_id) is int and sale_id >= 1 for sale_id in sale_ids)
        assert len(set(sale_ids)) == len(sale_ids)
        if expected_sale_ids is not None:
            assert sale_ids == expected_sale_ids[key], (key, sale_ids, expected_sale_ids[key])
        else:
            assert sale_ids == expected["sale_ids"], (key, sale_ids, expected["sale_ids"])
    return body


def fetch_journal(port: int, params: dict[str, str] | None = None) -> list[dict]:
    body = request_json(port, "/api/operations", params)
    assert isinstance(body, list)
    return body


def assert_groups_reconcile_with_details_and_summary(
    port: int,
    params: dict[str, str],
    group_by: str,
    groups: list[dict[str, Any]],
) -> None:
    journal_params = {
        key: value
        for key, value in params.items()
        if key in ("date_from", "date_to")
    }
    journal_sales = [
        operation
        for operation in fetch_journal(port, journal_params or None)
        if operation["kind"] == "sale"
    ]
    all_sale_ids = {sale["id"] for sale in journal_sales}
    assert {sale_id for group in groups for sale_id in group["sale_ids"]} == all_sale_ids

    for group in groups:
        details = []
        for sale_id in group["sale_ids"]:
            detail = request_json(port, f"/api/sales/{sale_id}")
            assert isinstance(detail, dict)
            assert detail["id"] == sale_id
            if group_by == "product":
                assert detail["product_id"] == group["key"]
            else:
                assert detail["marketplace"] == group["key"]
            assert sum(line["quantity"] for line in detail["allocations"]) == detail["quantity"]
            details.append(detail)

        aggregate = {
            "sold_quantity": sum(detail["quantity"] for detail in details),
            "revenue": sum(detail["metrics"]["revenue"] for detail in details),
            "cost": sum(detail["metrics"]["cost"] for detail in details),
            "expenses": {
                category: sum(
                    detail["metrics"]["expenses"][category] for detail in details
                )
                for category in EXPENSE_CATEGORIES
            },
            "expense_total": sum(
                detail["metrics"]["expense_total"] for detail in details
            ),
            "profit": sum(detail["metrics"]["profit"] for detail in details),
        }
        aggregate["margin_percent"] = expected_percent(
            aggregate["profit"], aggregate["revenue"]
        )
        assert group["metrics"] == aggregate, (group["key"], group["metrics"], aggregate)

    summary_params = {
        key: value
        for key, value in params.items()
        if key in ("date_from", "date_to")
    }
    summary = request_json(port, "/api/analytics/summary", summary_params or None)
    assert summary["sold_quantity"] == sum(
        group["metrics"]["sold_quantity"] for group in groups
    )
    assert summary["revenue"] == sum(group["metrics"]["revenue"] for group in groups)
    assert summary["cost"] == sum(group["metrics"]["cost"] for group in groups)
    for category in EXPENSE_CATEGORIES:
        assert summary["expenses"][category] == sum(
            group["metrics"]["expenses"][category] for group in groups
        )
    assert summary["expense_total"] == sum(
        group["metrics"]["expense_total"] for group in groups
    )
    assert summary["profit"] == sum(group["metrics"]["profit"] for group in groups)
    assert summary["margin_percent"] == expected_percent(
        summary["profit"], summary["revenue"]
    )


def find_sale(
    operations: list[dict],
    *,
    date: str,
    product_id: int,
    marketplace: str | None = None,
) -> dict:
    matches = [
        operation
        for operation in operations
        if operation["kind"] == "sale"
        and operation["date"] == date
        and operation["product_id"] == product_id
        and (marketplace is None or operation["marketplace"] == marketplace)
    ]
    assert len(matches) == 1, (date, product_id, marketplace, matches)
    return matches[0]


def check_baseline(port: int) -> None:
    operations = fetch_journal(port)
    sale_a_ozon = find_sale(
        operations, date="2026-12-05", product_id=1, marketplace="ozon"
    )
    sale_a_wb = find_sale(
        operations, date="2026-12-06", product_id=1, marketplace="wb"
    )
    sale_b_ozon = find_sale(
        operations, date="2026-12-07", product_id=2, marketplace="ozon"
    )
    purchase_ids = {
        operation["id"]
        for operation in operations
        if operation["kind"] == "purchase"
    }
    sale_ids = {sale_a_ozon["id"], sale_a_wb["id"], sale_b_ozon["id"]}
    assert purchase_ids & sale_ids, "fixture must exercise matching IDs across kinds"

    product_sale_ids = {
        1: [sale_a_ozon["id"], sale_a_wb["id"]],
        2: [sale_b_ozon["id"]],
    }
    marketplace_sale_ids = {
        "ozon": [sale_a_ozon["id"], sale_b_ozon["id"]],
        "wb": [sale_a_wb["id"]],
    }
    full_period = {"date_from": "2026-12-01", "date_to": "2026-12-07"}

    products = assert_breakdown(
        port,
        full_period,
        "product",
        BASELINE_PRODUCTS,
        product_sale_ids,
    )
    assert_breakdown(
        port,
        no_group_params(full_period),
        "product",
        BASELINE_PRODUCTS,
        product_sale_ids,
    )
    assert_groups_reconcile_with_details_and_summary(
        port, full_period, "product", products
    )

    marketplaces = assert_breakdown(
        port,
        {**full_period, "group_by": "marketplace"},
        "marketplace",
        BASELINE_MARKETPLACES,
        marketplace_sale_ids,
    )
    assert_groups_reconcile_with_details_and_summary(
        port, full_period, "marketplace", marketplaces
    )

    unbounded_products = assert_breakdown(
        port, {}, "product", BASELINE_PRODUCTS, product_sale_ids
    )
    assert_groups_reconcile_with_details_and_summary(
        port, {}, "product", unbounded_products
    )


def no_group_params(params: dict[str, str]) -> dict[str, str]:
    return {key: value for key, value in params.items() if key != "group_by"}


def check_periods_and_empty_groups(port: int) -> None:
    operations = fetch_journal(port)
    sale_day06 = find_sale(
        operations, date="2026-12-06", product_id=1, marketplace="wb"
    )
    sale_day07 = find_sale(
        operations, date="2026-12-07", product_id=2, marketplace="ozon"
    )
    sale_day05 = find_sale(
        operations, date="2026-12-05", product_id=1, marketplace="ozon"
    )

    day03 = {"date_from": "2026-12-03", "date_to": "2026-12-03"}
    assert assert_breakdown(port, day03, "product", []) == []
    assert (
        assert_breakdown(
            port, {**day03, "group_by": "marketplace"}, "marketplace", []
        )
        == []
    )
    summary = request_json(port, "/api/analytics/summary", day03)
    assert summary["sold_quantity"] == 0
    assert summary["revenue"] == 0
    assert summary["profit"] == 0
    assert summary["margin_percent"] is None
    assert summary["expense_percent"] is None
    assert summary["stock_quantity"] == 4
    assert summary["stock_value"] == 380000
    inventory = request_json(port, "/api/inventory", {"date_to": "2026-12-03"})
    assert sum(item["quantity"] for item in inventory) == summary["stock_quantity"]
    assert sum(item["value"] for item in inventory) == summary["stock_value"]

    day06 = {"date_from": "2026-12-06", "date_to": "2026-12-06"}
    products = assert_breakdown(
        port,
        day06,
        "product",
        [DAY_06_PRODUCT],
        {1: [sale_day06["id"]]},
    )
    assert_groups_reconcile_with_details_and_summary(port, day06, "product", products)
    marketplaces = assert_breakdown(
        port,
        {**day06, "group_by": "marketplace"},
        "marketplace",
        [
            {
                "key": "wb",
                "name": MARKETPLACE_NAMES["wb"],
                "metrics": DAY_06_PRODUCT["metrics"],
            }
        ],
        {"wb": [sale_day06["id"]]},
    )
    assert_groups_reconcile_with_details_and_summary(
        port, day06, "marketplace", marketplaces
    )

    from_dec06 = {"date_from": "2026-12-06", "group_by": "marketplace"}
    bounded = assert_breakdown(
        port,
        from_dec06,
        "marketplace",
        [
            {
                "key": "ozon",
                "name": "Ozon",
                "metrics": BASELINE_PRODUCTS[1]["metrics"],
            },
            {
                "key": "wb",
                "name": MARKETPLACE_NAMES["wb"],
                "metrics": DAY_06_PRODUCT["metrics"],
            },
        ],
        {"ozon": [sale_day07["id"]], "wb": [sale_day06["id"]]},
    )
    assert_groups_reconcile_with_details_and_summary(
        port, from_dec06, "marketplace", bounded
    )

    to_dec05 = {"date_to": "2026-12-05", "group_by": "marketplace"}
    to_bound = assert_breakdown(
        port,
        to_dec05,
        "marketplace",
        [
            {
                "key": "ozon",
                "name": "Ozon",
                "metrics": {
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
                },
            }
        ],
        {"ozon": [sale_day05["id"]]},
    )
    assert_groups_reconcile_with_details_and_summary(
        port, to_dec05, "marketplace", to_bound
    )


def check_validation(port: int) -> None:
    reversed_period = request_json(
        port,
        "/api/analytics/breakdown",
        {"date_from": "2026-12-07", "date_to": "2026-12-01"},
        expected_status=422,
    )
    detail = reversed_period["detail"]
    assert isinstance(detail, list) and detail
    assert {"loc", "msg", "type"} <= detail[0].keys()

    invalid_grouping = request_json(
        port,
        "/api/analytics/breakdown",
        {"group_by": "category"},
        expected_status=422,
    )
    assert invalid_grouping["detail"][0]["loc"] == ["query", "group_by"]

    invalid_date = request_json(
        port,
        "/api/analytics/breakdown",
        {"date_from": "not-a-date"},
        expected_status=422,
    )
    assert invalid_date["detail"][0]["loc"] == ["query", "date_from"]

    baseline = request_json(
        port,
        "/api/analytics/breakdown",
        {"date_from": "2026-12-01", "date_to": "2026-12-07"},
    )
    assert len(baseline) == 2
    assert baseline[0]["metrics"]["profit"] == 85000
    assert baseline[1]["metrics"]["profit"] == 76000


def check_edge_cases(port: int) -> None:
    params = {"date_from": "2026-12-05", "date_to": "2026-12-05"}
    journal = fetch_journal(port, params)
    sales_by_product = {
        product_id: find_sale(
            journal,
            date="2026-12-05",
            product_id=product_id,
            marketplace="ozon",
        )["id"]
        for product_id in (1, 2, 3)
    }
    products = assert_breakdown(
        port,
        params,
        "product",
        EDGE_PRODUCTS,
        {
            product_id: [sale_id]
            for product_id, sale_id in sales_by_product.items()
        },
    )
    assert_groups_reconcile_with_details_and_summary(port, params, "product", products)
    assert products[1]["metrics"]["profit"] < 0
    assert products[1]["metrics"]["margin_percent"] == "-100.00"
    assert products[2]["metrics"]["revenue"] == 0
    assert products[2]["metrics"]["margin_percent"] is None

    marketplace_sale_ids = {
        "ozon": [
            sales_by_product[1],
            sales_by_product[2],
            sales_by_product[3],
        ]
    }
    marketplaces = assert_breakdown(
        port,
        {**params, "group_by": "marketplace"},
        "marketplace",
        EDGE_MARKETPLACES,
        marketplace_sale_ids,
    )
    assert_groups_reconcile_with_details_and_summary(
        port, {**params, "group_by": "marketplace"}, "marketplace", marketplaces
    )
    summary = request_json(port, "/api/analytics/summary", params)
    assert summary == EDGE_SUMMARY, summary
    inventory = request_json(port, "/api/inventory", {"date_to": "2026-12-05"})
    assert inventory == []


def main() -> None:
    scenarios = [
        ("baseline", check_baseline, None),
        ("periods-empty", check_periods_and_empty_groups, None),
        ("validation", check_validation, None),
        ("loss-null-margin", check_edge_cases, seed_edge_cases),
    ]
    for name, check, seed in scenarios:
        run_scenario(name, check, seed)
    print("breakdown isolated API checks passed")


if __name__ == "__main__":
    main()
