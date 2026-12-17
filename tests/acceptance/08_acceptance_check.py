"""Independent end-to-end API/SQL acceptance checks for section 08."""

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
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
API_DIR = ROOT / "apps" / "api"
FIXTURE_PATH = ROOT / "docs" / "fixtures" / "demo.json"
FINANCIAL_SQL_PATH = API_DIR / "app" / "sql" / "financial_report.sql"

TABLES = (
    "products",
    "marketplaces",
    "marketplace_products",
    "purchase_batches",
    "sales",
    "expenses",
    "sale_allocations",
)
EXPENSE_CATEGORIES = ("commission", "logistics", "advertising")
PERCENT_PATTERN = re.compile(r"^-?[0-9]+\.[0-9]{2}$")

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

BASELINE_OPERATIONS = [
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

BASELINE_SALES = {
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


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def request(
    port: int,
    path: str,
    *,
    method: str = "GET",
    payload: dict[str, Any] | None = None,
    params: dict[str, str] | None = None,
    raw: bool = False,
) -> tuple[int, Any]:
    query = f"?{urllib.parse.urlencode(params)}" if params else ""
    data = None
    headers = {}
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(
        f"http://127.0.0.1:{port}{path}{query}",
        data=data,
        headers=headers,
        method=method,
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as response:
            body = response.read()
            if raw:
                return response.status, body
            return response.status, json.loads(body) if body else None
    except urllib.error.HTTPError as error:
        body = error.read()
        if raw:
            return error.code, body
        return error.code, json.loads(body) if body else None


def get_ok(port: int, path: str, params: dict[str, str] | None = None) -> Any:
    status, body = request(port, path, params=params)
    assert status == 200, (path, params, status, body)
    return body


def wait_for_health(process: subprocess.Popen[str], port: int) -> None:
    deadline = time.monotonic() + 15
    last_error: Exception | None = None
    while time.monotonic() < deadline:
        if process.poll() is not None:
            stdout, stderr = process.communicate()
            raise AssertionError(f"API exited early:\n{stdout}\n{stderr}")
        try:
            status, body = request(port, "/api/health")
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


def run_scenario(
    name: str, check: Callable[[int, Path], None]
) -> None:
    with TemporaryDirectory(prefix=f"expim-qa-08-{name}-") as directory:
        temp_dir = Path(directory).resolve()
        database_path = temp_dir / "acceptance.sqlite3"
        root = ROOT.resolve()
        assert database_path.parent == temp_dir
        assert temp_dir != root
        assert root not in temp_dir.parents
        assert root not in database_path.parents
        assert not database_path.exists()
        # Isolation is confirmed before the API process opens the database.
        print(f"[{name}] isolated database: {database_path}")
        port = free_port()
        process = start_api(f"sqlite:///{database_path}", port)
        try:
            wait_for_health(process, port)
            check(port, database_path)
            print(f"[{name}] passed")
        finally:
            if process.poll() is None:
                stop_api(process)


def assert_int(value: Any) -> None:
    assert isinstance(value, int) and not isinstance(value, bool), value


def assert_percent(value: Any) -> None:
    assert value is None or (
        isinstance(value, str) and PERCENT_PATTERN.fullmatch(value)
    ), value


def without_ids(operations: list[dict[str, Any]]) -> list[dict[str, Any]]:
    result = []
    for operation in operations:
        assert_int(operation["id"])
        assert operation["id"] > 0
        result.append(
            {key: value for key, value in operation.items() if key != "id"}
        )
    return result


def strip_batch_ids(inventory: list[dict[str, Any]]) -> list[dict[str, Any]]:
    result = []
    for item in inventory:
        assert_int(item["product_id"])
        assert_int(item["quantity"]) and item["quantity"] > 0
        assert_int(item["value"]) and item["value"] >= 0
        assert_int(item["average_unit_cost"])
        batches = []
        for batch in item["batches"]:
            assert_int(batch["batch_id"]) and batch["batch_id"] > 0
            assert_int(batch["quantity"]) and batch["quantity"] > 0
            assert_int(batch["unit_cost"]) and batch["unit_cost"] >= 0
            assert_int(batch["value"])
            assert batch["value"] == batch["quantity"] * batch["unit_cost"]
            batches.append(
                {
                    "date": batch["date"],
                    "quantity": batch["quantity"],
                    "unit_cost": batch["unit_cost"],
                    "value": batch["value"],
                }
            )
        assert sum(batch["quantity"] for batch in batches) == item["quantity"]
        assert sum(batch["value"] for batch in batches) == item["value"]
        result.append({**item, "batches": batches})
    return result


def snapshot(port: int, database_path: Path) -> dict[str, Any]:
    with sqlite3.connect(database_path) as connection:
        tables = {
            table: [tuple(row) for row in connection.execute(
                f"SELECT * FROM {table} ORDER BY id"
            )]
            for table in TABLES
        }
    operations = get_ok(port, "/api/operations")
    assert isinstance(operations, list)
    details = {
        str(operation["id"]): get_ok(port, f"/api/sales/{operation['id']}")
        for operation in operations
        if operation["kind"] == "sale"
    }
    views = {
        "summary": get_ok(port, "/api/analytics/summary"),
        "summary_period": get_ok(
            port,
            "/api/analytics/summary",
            {"date_from": "2026-12-01", "date_to": "2026-12-07"},
        ),
        "by_product": get_ok(
            port, "/api/analytics/breakdown", {"group_by": "product"}
        ),
        "by_marketplace": get_ok(
            port, "/api/analytics/breakdown", {"group_by": "marketplace"}
        ),
        "operations": operations,
        "inventory": get_ok(
            port, "/api/inventory", {"date_to": "2026-12-07"}
        ),
        "details": details,
    }
    return {"tables": tables, "views": views}


def assert_invariants(database_path: Path) -> None:
    with sqlite3.connect(database_path) as connection:
        connection.execute("PRAGMA foreign_keys = ON")
        scraped = connection.execute(
            """
            SELECT sales.id, sales.quantity,
                   coalesce(sum(sale_allocations.quantity), 0),
                   coalesce(sum(
                       CASE
                           WHEN sale_allocations.id IS NOT NULL
                                AND (
                                    sale_allocations.unit_cost
                                        != purchase_batches.unit_cost
                                    OR purchase_batches.product_id
                                        != marketplace_products.product_id
                                    OR purchase_batches.date > sales.date
                                )
                           THEN 1 ELSE 0
                       END
                   ), 0)
            FROM sales
            JOIN marketplace_products
                 ON marketplace_products.id = sales.marketplace_product_id
            LEFT JOIN sale_allocations
                   ON sale_allocations.sale_id = sales.id
            LEFT JOIN purchase_batches
                   ON purchase_batches.id = sale_allocations.purchase_batch_id
            GROUP BY sales.id
            ORDER BY sales.id
            """
        ).fetchall()
        for sale_id, quantity, allocated, invalid_lines in scraped:
            assert allocated == quantity, (sale_id, allocated, quantity)
            assert invalid_lines == 0, sale_id

        for sale_id, categories, invalid_categories in connection.execute(
            """
            SELECT sales.id,
                   count(expenses.id),
                   count(
                       CASE
                           WHEN expenses.category NOT IN
                               ('commission', 'logistics', 'advertising')
                           THEN 1
                       END
                   )
            FROM sales
            LEFT JOIN expenses ON expenses.sale_id = sales.id
            GROUP BY sales.id
            ORDER BY sales.id
            """
        ):
            assert categories == len(EXPENSE_CATEGORIES), (sale_id, categories)
            assert invalid_categories == 0, sale_id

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
            assert 0 <= allocated <= quantity, (batch_id, allocated, quantity)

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
        sold = {
            product_id: (quantity, value)
            for product_id, quantity, value in connection.execute(
                """
                SELECT marketplace_products.product_id,
                       coalesce(sum(sale_allocations.quantity), 0),
                       coalesce(
                           sum(sale_allocations.quantity
                               * sale_allocations.unit_cost),
                           0
                       )
                FROM sale_allocations
                JOIN sales ON sales.id = sale_allocations.sale_id
                JOIN marketplace_products
                     ON marketplace_products.id =
                        sales.marketplace_product_id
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
        for product_id in purchased.keys() | sold.keys() | remaining.keys():
            bought_quantity, bought_value = purchased.get(product_id, (0, 0))
            sold_quantity, sold_value = sold.get(product_id, (0, 0))
            left_quantity, left_value = remaining.get(product_id, (0, 0))
            assert left_quantity >= 0 and left_value >= 0, product_id
            assert (
                bought_quantity == sold_quantity + left_quantity
            ), (product_id, bought_quantity, sold_quantity, left_quantity)
            assert (
                bought_value == sold_value + left_value
            ), (product_id, bought_value, sold_value, left_value)


def totals(database_path: Path) -> dict[str, int]:
    with sqlite3.connect(database_path) as connection:
        purchased_quantity = connection.execute(
            "SELECT coalesce(sum(quantity), 0) FROM purchase_batches"
        ).fetchone()[0]
        purchased_value = connection.execute(
            "SELECT coalesce(sum(quantity * unit_cost), 0) "
            "FROM purchase_batches"
        ).fetchone()[0]
        sold_quantity = connection.execute(
            "SELECT coalesce(sum(quantity), 0) FROM sales"
        ).fetchone()[0]
        sold_value = connection.execute(
            "SELECT coalesce(sum(quantity * unit_cost), 0) "
            "FROM sale_allocations"
        ).fetchone()[0]
        remaining_quantity = connection.execute(
            """
            SELECT coalesce(sum(
                purchase_batches.quantity
                - coalesce((
                    SELECT sum(sale_allocations.quantity)
                    FROM sale_allocations
                    WHERE sale_allocations.purchase_batch_id =
                          purchase_batches.id
                ), 0)
            ), 0)
            FROM purchase_batches
            """
        ).fetchone()[0]
        remaining_value = connection.execute(
            """
            SELECT coalesce(sum(
                (
                    purchase_batches.quantity
                    - coalesce((
                        SELECT sum(sale_allocations.quantity)
                        FROM sale_allocations
                        WHERE sale_allocations.purchase_batch_id =
                              purchase_batches.id
                    ), 0)
                ) * purchase_batches.unit_cost
            ), 0)
            FROM purchase_batches
            """
        ).fetchone()[0]
    return {
        "purchased_quantity": purchased_quantity,
        "purchased_value": purchased_value,
        "sold_quantity": sold_quantity,
        "sold_value": sold_value,
        "remaining_quantity": remaining_quantity,
        "remaining_value": remaining_value,
    }


def assert_totals(
    database_path: Path,
    *,
    purchased_quantity: int,
    purchased_value: int,
    sold_quantity: int,
    sold_value: int,
    remaining_quantity: int,
    remaining_value: int,
) -> None:
    actual = totals(database_path)
    assert actual == {
        "purchased_quantity": purchased_quantity,
        "purchased_value": purchased_value,
        "sold_quantity": sold_quantity,
        "sold_value": sold_value,
        "remaining_quantity": remaining_quantity,
        "remaining_value": remaining_value,
    }, actual
    assert purchased_quantity == sold_quantity + remaining_quantity
    assert purchased_value == sold_value + remaining_value


def assert_sql_matches_summary(
    port: int,
    database_path: Path,
    expected: dict[str, Any],
    params: dict[str, str] | None = None,
) -> None:
    query = params or {}
    api_summary = get_ok(port, "/api/analytics/summary", params)
    assert api_summary == expected, (query, api_summary, expected)
    assert_int(api_summary["profit"])
    assert_percent(api_summary["margin_percent"])
    assert_percent(api_summary["expense_percent"])
    statement = FINANCIAL_SQL_PATH.read_text(encoding="utf-8")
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
    assert dict(row) == {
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
    }, (query, dict(row))


def assert_sale_details(port: int) -> None:
    operations = get_ok(port, "/api/operations")
    purchases = {
        operation["id"]: operation
        for operation in operations
        if operation["kind"] == "purchase"
    }
    sales = [
        operation for operation in operations if operation["kind"] == "sale"
    ]
    assert len(sales) == 3
    for sale in sales:
        detail = get_ok(port, f"/api/sales/{sale['id']}")
        expected = BASELINE_SALES[sale["date"]]
        assert detail["id"] == sale["id"]
        assert detail["kind"] == "sale"
        assert detail["date"] == sale["date"]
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
        lines = detail["allocations"]
        assert lines
        assert (
            sum(line["quantity"] for line in lines) == sale["quantity"]
        )
        assert sum(line["value"] for line in lines) == expected["cost"]
        assert [
            (
                line["date"],
                line["quantity"],
                line["unit_cost"],
                line["value"],
            )
            for line in lines
        ] == expected["allocations"]
        for line in lines:
            batch = purchases[line["batch_id"]]
            assert batch["product_id"] == sale["product_id"]
            assert batch["unit_cost"] == line["unit_cost"]
            assert batch["date"] <= sale["date"]
            assert line["value"] == line["quantity"] * line["unit_cost"]


def assert_baseline_views(port: int, database_path: Path) -> None:
    fixture = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
    assert get_ok(port, "/api/products") == fixture["products"]
    assert_sql_matches_summary(port, database_path, BASELINE_SUMMARY)
    assert_sql_matches_summary(
        port,
        database_path,
        BASELINE_SUMMARY,
        {"date_from": "2026-12-01", "date_to": "2026-12-07"},
    )
    operations = get_ok(port, "/api/operations")
    assert len(operations) == 6
    assert without_ids(operations) == BASELINE_OPERATIONS
    assert_sale_details(port)
    inventory = get_ok(
        port, "/api/inventory", {"date_to": "2026-12-07"}
    )
    assert strip_batch_ids(inventory) == BASELINE_INVENTORY
    groups = get_ok(
        port, "/api/analytics/breakdown", {"group_by": "product"}
    )
    sales_by_date = {
        operation["date"]: operation["id"]
        for operation in operations
        if operation["kind"] == "sale"
    }
    assert [
        (group["key"], group["name"], group["sale_ids"])
        for group in groups
    ] == [
        (1, "Товар А", [sales_by_date["2026-12-05"], sales_by_date["2026-12-06"]]),
        (2, "Товар Б", [sales_by_date["2026-12-07"]]),
    ]
    for group in groups:
        assert_int(group["key"])
        assert group["metrics"]["sold_quantity"] > 0
        assert_percent(group["metrics"]["margin_percent"])
        assert all(isinstance(sale_id, int) for sale_id in group["sale_ids"])
    marketplace_groups = get_ok(
        port, "/api/analytics/breakdown", {"group_by": "marketplace"}
    )
    assert {group["key"] for group in marketplace_groups} == {"ozon", "wb"}
    for group in marketplace_groups:
        assert group["name"] in ("Ozon", "Wildberries")
        assert_percent(group["metrics"]["margin_percent"])


def assert_error_422(body: Any, location: list[Any]) -> None:
    assert isinstance(body, dict), body
    detail = body.get("detail")
    assert isinstance(detail, list) and detail, body
    assert detail[0]["loc"] == location, detail
    assert {"loc", "msg", "type"} <= detail[0].keys(), detail


def assert_error_404(body: Any) -> None:
    assert isinstance(body, dict), body
    assert set(body) == {"detail"}, body
    assert isinstance(body["detail"], str) and body["detail"], body


def check_baseline_contract(port: int, database_path: Path) -> None:
    assert get_ok(port, "/api/health") == {"status": "ok"}
    assert_baseline_views(port, database_path)
    assert_invariants(database_path)
    assert_totals(
        database_path,
        purchased_quantity=9,
        purchased_value=680000,
        sold_quantity=5,
        sold_value=400000,
        remaining_quantity=4,
        remaining_value=280000,
    )

    for path in (
        "/api/analytics/summary",
        "/api/analytics/breakdown",
        "/api/operations",
    ):
        status, body = request(
            port,
            path,
            params={"date_from": "2026-12-07", "date_to": "2026-12-01"},
        )
        assert status == 422, (path, status, body)
        assert isinstance(body["detail"], list) and body["detail"]
    for path in (
        "/api/analytics/summary?date_from=not-a-date",
        "/api/analytics/breakdown?group_by=invalid",
        "/api/inventory?date_to=not-a-date",
        "/api/operations?date_from=not-a-date",
    ):
        status, body = request(port, path)
        assert status == 422, (path, status, body)
        assert isinstance(body["detail"], list) and body["detail"]

    status, body = request(port, "/api/sales/999999")
    assert status == 404, (status, body)
    assert_error_404(body)
    for bad_id in ("0", "abc"):
        status, body = request(port, f"/api/sales/{bad_id}")
        assert status == 422, (bad_id, status, body)
        assert_error_422(body, ["path", "id"])

    status, raw = request(port, "/api/demo/reset", method="POST", raw=True)
    assert status == 204 and raw == b"", (status, raw)
    assert_baseline_views(port, database_path)
    assert_invariants(database_path)
    assert_totals(
        database_path,
        purchased_quantity=9,
        purchased_value=680000,
        sold_quantity=5,
        sold_value=400000,
        remaining_quantity=4,
        remaining_value=280000,
    )


def check_recalculation(port: int, database_path: Path) -> None:
    before_operations = get_ok(port, "/api/operations")
    sale_before = next(
        operation
        for operation in before_operations
        if operation["kind"] == "sale"
        and operation["date"] == "2026-12-05"
    )
    before_detail = get_ok(port, f"/api/sales/{sale_before['id']}")
    assert before_detail["metrics"]["cost"] == 180000

    status, created = request(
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
    assert created == {
        "id": created["id"],
        "kind": "purchase",
        "date": "2026-11-30",
        "product_id": 1,
        "quantity": 1,
        "unit_cost": 50000,
    }
    assert_int(created["id"]) and created["id"] > 0

    after_operations = get_ok(port, "/api/operations")
    assert len(after_operations) == 7
    assert after_operations[0] == created
    assert (
        get_ok(
            port,
            "/api/operations",
            {"date_from": "2026-12-01", "date_to": "2026-12-07"},
        )
        == before_operations
    )
    detail = get_ok(port, f"/api/sales/{sale_before['id']}")
    assert detail["metrics"] == {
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
    assert [
        (
            line["date"],
            line["quantity"],
            line["unit_cost"],
            line["value"],
        )
        for line in detail["allocations"]
    ] == [
        ("2026-11-30", 1, 50000, 50000),
        ("2026-12-01", 1, 80000, 80000),
    ]
    updated_summary = {
        **BASELINE_SUMMARY,
        "cost": 350000,
        "profit": 211000,
        "margin_percent": "30.58",
        "stock_quantity": 5,
        "stock_value": 380000,
    }
    assert_sql_matches_summary(
        port,
        database_path,
        updated_summary,
        {"date_from": "2026-12-01", "date_to": "2026-12-07"},
    )
    assert_sql_matches_summary(port, database_path, updated_summary)
    inventory = strip_batch_ids(
        get_ok(port, "/api/inventory", {"date_to": "2026-12-07"})
    )
    assert [(item["product_id"], item["quantity"], item["value"])
            for item in inventory] == [(1, 2, 200000), (2, 3, 180000)]
    assert inventory[0]["batches"] == [
        {
            "date": "2026-12-03",
            "quantity": 2,
            "unit_cost": 100000,
            "value": 200000,
        }
    ]
    product_groups = get_ok(
        port, "/api/analytics/breakdown", {"group_by": "product"}
    )
    assert product_groups[0]["metrics"] == {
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
    }

    assert_invariants(database_path)
    assert_totals(
        database_path,
        purchased_quantity=10,
        purchased_value=730000,
        sold_quantity=5,
        sold_value=350000,
        remaining_quantity=5,
        remaining_value=380000,
    )


def check_shortage_new_sale(port: int, database_path: Path) -> None:
    before = snapshot(port, database_path)
    assert before["views"]["summary"] == BASELINE_SUMMARY
    status, body = request(
        port,
        "/api/sales",
        method="POST",
        payload={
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
    )
    assert status == 409, (status, body)
    assert body == {
        "detail": (
            "Недостаточно товара Товар А на 07.12. "
            "Доступно 1 шт., запрошено 3 шт."
        ),
        "product_id": 1,
        "date": "2026-12-07",
        "available": 1,
        "requested": 3,
    }
    assert snapshot(port, database_path) == before
    assert_invariants(database_path)
    assert_totals(
        database_path,
        purchased_quantity=9,
        purchased_value=680000,
        sold_quantity=5,
        sold_value=400000,
        remaining_quantity=4,
        remaining_value=280000,
    )


def check_shortage_backdated_sale(port: int, database_path: Path) -> None:
    before = snapshot(port, database_path)
    status, body = request(
        port,
        "/api/sales",
        method="POST",
        payload={
            "date": "2026-12-04",
            "product_id": 1,
            "marketplace": "wb",
            "quantity": 2,
            "unit_price": 150000,
            "expenses": {"advertising": 20000},
        },
    )
    assert status == 409, (status, body)
    assert body == {
        "detail": (
            "Недостаточно товара Товар А на 06.12. "
            "Доступно 0 шт., запрошено 1 шт."
        ),
        "product_id": 1,
        "date": "2026-12-06",
        "available": 0,
        "requested": 1,
    }
    assert snapshot(port, database_path) == before
    assert_invariants(database_path)
    assert_totals(
        database_path,
        purchased_quantity=9,
        purchased_value=680000,
        sold_quantity=5,
        sold_value=400000,
        remaining_quantity=4,
        remaining_value=280000,
    )


def check_boundaries_and_validation(
    port: int, database_path: Path
) -> None:
    fixture = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
    assert get_ok(port, "/api/products") == fixture["products"]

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

    assert get_ok(port, "/api/products") == fixture["products"]
    assert get_ok(port, "/api/operations") == []
    assert get_ok(port, "/api/inventory") == []
    empty_summary = {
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
    assert_sql_matches_summary(port, database_path, empty_summary)

    purchases = []
    for unit_cost in (10000, 20000):
        status, body = request(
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

    status, sale = request(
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
    assert sale["metrics"] == {
        "sold_quantity": 2,
        "revenue": 0,
        "cost": 30000,
        "expenses": {"commission": 0, "logistics": 0, "advertising": 0},
        "expense_total": 0,
        "profit": -30000,
        "margin_percent": None,
    }
    assert [
        (line["date"], line["quantity"], line["unit_cost"], line["value"])
        for line in sale["allocations"]
    ] == [
        ("2026-12-08", 1, 10000, 10000),
        ("2026-12-08", 1, 20000, 20000),
    ]
    assert get_ok(port, f"/api/sales/{sale['id']}") == sale
    assert [
        (operation["kind"], operation["id"])
        for operation in get_ok(
            port,
            "/api/operations",
            {"date_from": "2026-12-08", "date_to": "2026-12-08"},
        )
    ] == [
        ("purchase", purchases[0]["id"]),
        ("purchase", purchases[1]["id"]),
        ("sale", sale["id"]),
    ]
    assert get_ok(port, "/api/inventory", {"date_to": "2026-12-08"}) == []
    assert_sql_matches_summary(port, database_path, {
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
    })
    breakdown = get_ok(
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
    assert_invariants(database_path)
    assert_totals(
        database_path,
        purchased_quantity=2,
        purchased_value=30000,
        sold_quantity=2,
        sold_value=30000,
        remaining_quantity=0,
        remaining_value=0,
    )

    before_failures = snapshot(port, database_path)
    invalid_payloads = [
        (
            "/api/purchases",
            {
                "date": "2026-12-08",
                "product_id": 1,
                "quantity": 0,
                "unit_cost": 10000,
            },
            ["body", "quantity"],
        ),
        (
            "/api/purchases",
            {
                "date": "2026-12-08",
                "product_id": 1,
                "quantity": 1,
                "unit_cost": -1,
            },
            ["body", "unit_cost"],
        ),
        (
            "/api/sales",
            {
                "date": "2026-12-08",
                "product_id": 1,
                "marketplace": "ozon",
                "quantity": 0,
                "unit_price": 0,
            },
            ["body", "quantity"],
        ),
        (
            "/api/sales",
            {
                "date": "2026-12-08",
                "product_id": 1,
                "marketplace": "ozon",
                "quantity": 1,
                "unit_price": -1,
            },
            ["body", "unit_price"],
        ),
        (
            "/api/sales",
            {
                "date": "2026-12-08",
                "product_id": 1,
                "marketplace": "ozon",
                "quantity": 1,
                "unit_price": 100,
                "expenses": {"commission": 1, "other": 2},
            },
            ["body", "expenses", "other"],
        ),
    ]
    for path, payload, location in invalid_payloads:
        status, body = request(
            port, path, method="POST", payload=payload
        )
        assert status == 422, (path, payload, status, body)
        assert_error_422(body, location)
    for path, payload in (
        (
            "/api/purchases",
            {
                "date": "2026-12-08",
                "product_id": 999,
                "quantity": 1,
                "unit_cost": 10000,
            },
        ),
        (
            "/api/sales",
            {
                "date": "2026-12-08",
                "product_id": 999,
                "marketplace": "ozon",
                "quantity": 1,
                "unit_price": 100,
            },
        ),
    ):
        status, body = request(
            port, path, method="POST", payload=payload
        )
        assert status == 404, (path, status, body)
        assert_error_404(body)
    status, body = request(port, "/api/sales/999999")
    assert status == 404, (status, body)
    assert_error_404(body)
    status, body = request(
        port,
        "/api/operations",
        params={"date_from": "2026-12-09", "date_to": "2026-12-08"},
    )
    assert status == 422, (status, body)
    assert snapshot(port, database_path) == before_failures


def check_reset_is_atomic(port: int, database_path: Path) -> None:
    baseline_snapshot = snapshot(port, database_path)
    assert_invariants(database_path)
    status, _ = request(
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
    assert status == 201
    status, _ = request(
        port,
        "/api/sales",
        method="POST",
        payload={
            "date": "2026-12-08",
            "product_id": 2,
            "marketplace": "wb",
            "quantity": 1,
            "unit_price": 50000,
        },
    )
    assert status == 201
    assert_invariants(database_path)
    assert len(get_ok(port, "/api/operations")) == 8

    for _ in range(2):
        status, raw = request(
            port, "/api/demo/reset", method="POST", raw=True
        )
        assert status == 204 and raw == b"", (status, raw)
        assert snapshot(port, database_path) == baseline_snapshot
        assert_invariants(database_path)
        assert_totals(
            database_path,
            purchased_quantity=9,
            purchased_value=680000,
            sold_quantity=5,
            sold_value=400000,
            remaining_quantity=4,
            remaining_value=280000,
        )


def main() -> None:
    scenarios = [
        ("baseline-contract", check_baseline_contract),
        ("recalculation", check_recalculation),
        ("shortage-new-sale", check_shortage_new_sale),
        ("shortage-backdated-sale", check_shortage_backdated_sale),
        ("boundaries-validation", check_boundaries_and_validation),
        ("reset-atomic", check_reset_is_atomic),
    ]
    for name, check in scenarios:
        run_scenario(name, check)
    print("section 08 API/SQL acceptance checks passed")


if __name__ == "__main__":
    main()
