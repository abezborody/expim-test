from pathlib import Path

import pytest
import yaml
from fastapi.testclient import TestClient

from app.main import create_app
from app.schemas import SaleDetailOut, SummaryOut

CONTRACT_PATH = (
    Path(__file__).resolve().parents[3] / "docs" / "openapi.yaml"
)
PERCENT_PATTERN = r"^-?[0-9]+\.[0-9]{2}$"
HTTP_METHODS = {"get", "post", "put", "patch", "delete"}


def load_contract() -> dict:
    return yaml.safe_load(CONTRACT_PATH.read_text(encoding="utf-8"))


def contract_operations() -> list[tuple[str, str, dict]]:
    contract = load_contract()
    operations: list[tuple[str, str, dict]] = []
    for path, path_item in contract["paths"].items():
        for method, operation in path_item.items():
            if method in HTTP_METHODS:
                operations.append((path, method, operation))
    return operations


def test_contract_declares_all_ten_operations_implemented_and_matches_routes():
    operations = contract_operations()

    assert len(operations) == 10
    assert all(operation["x-implemented"] is True for _, _, operation in operations)
    assert "Все десять операций реализованы" in load_contract()["info"]["description"]

    app = create_app()
    fastapi_routes = {
        (path, method)
        for path, path_item in app.openapi()["paths"].items()
        if path.startswith("/api/")
        for method in path_item
        if method in HTTP_METHODS
    }
    contract_routes = {
        (f"/api{path}", method) for path, method, _ in operations
    }
    assert fastapi_routes == contract_routes


def test_contract_percent_patterns_and_nonempty_allocations_match_models():
    summary_schema = SummaryOut.model_json_schema()
    expense_percent = summary_schema["properties"]["expense_percent"]
    assert {
        branch.get("pattern")
        for branch in expense_percent["anyOf"]
        if branch.get("type") == "string"
    } == {PERCENT_PATTERN}

    allocations = SaleDetailOut.model_json_schema()["properties"]["allocations"]
    assert allocations.get("minItems") == 1


@pytest.mark.parametrize(
    ("path", "payload", "expected_loc"),
    [
        (
            "/api/purchases",
            {
                "date": "2026-12-08",
                "product_id": 1,
                "quantity": 1,
                "unit_cost": True,
            },
            ["body", "unit_cost"],
        ),
        (
            "/api/purchases",
            {
                "date": "2026-12-08",
                "product_id": 1,
                "quantity": "1",
                "unit_cost": 100,
            },
            ["body", "quantity"],
        ),
        (
            "/api/purchases",
            {
                "date": "2026-12-08",
                "product_id": 1.0,
                "quantity": 1,
                "unit_cost": 100,
            },
            ["body", "product_id"],
        ),
        (
            "/api/sales",
            {
                "date": "2026-12-08",
                "product_id": 2,
                "marketplace": "wb",
                "quantity": 1,
                "unit_price": True,
            },
            ["body", "unit_price"],
        ),
        (
            "/api/sales",
            {
                "date": "2026-12-08",
                "product_id": "2",
                "marketplace": "wb",
                "quantity": 1,
                "unit_price": 100,
            },
            ["body", "product_id"],
        ),
        (
            "/api/sales",
            {
                "date": "2026-12-08",
                "product_id": 2,
                "marketplace": "wb",
                "quantity": 1,
                "unit_price": 100,
                "expenses": {"commission": "30000"},
            },
            ["body", "expenses", "commission"],
        ),
        (
            "/api/sales",
            {
                "date": "2026-12-08",
                "product_id": 2,
                "marketplace": "wb",
                "quantity": 1,
                "unit_price": 100,
                "expenses": {"advertising": True},
            },
            ["body", "expenses", "advertising"],
        ),
    ],
)
def test_write_endpoints_reject_non_integer_body_types(
    client: TestClient, path: str, payload: dict, expected_loc: list
):
    before = client.get("/api/operations").json()

    response = client.post(path, json=payload)

    assert response.status_code == 422
    detail = response.json()["detail"]
    assert detail[0]["loc"] == expected_loc
    assert {"loc", "msg", "type"} <= detail[0].keys()
    assert client.get("/api/operations").json() == before


def test_reports_and_stock_reconcile_purchases_with_sold_and_closing_stock(
    client: TestClient,
):
    operations = client.get("/api/operations").json()

    for day in ("2026-11-30", "2026-12-01", "2026-12-03", "2026-12-04",
                "2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08"):
        purchases = [
            operation
            for operation in operations
            if operation["kind"] == "purchase" and operation["date"] <= day
        ]
        sales = [
            operation
            for operation in operations
            if operation["kind"] == "sale" and operation["date"] <= day
        ]
        summary = client.get(
            "/api/analytics/summary", params={"date_to": day}
        ).json()
        inventory = client.get(
            "/api/inventory", params={"date_to": day}
        ).json()

        purchased_quantity = sum(item["quantity"] for item in purchases)
        purchased_value = sum(
            item["quantity"] * item["unit_cost"] for item in purchases
        )
        sold_quantity = sum(item["quantity"] for item in sales)
        expense_total = sum(
            sum(item["expenses"].values()) for item in sales
        )
        stock_quantity = sum(item["quantity"] for item in inventory)
        stock_value = sum(item["value"] for item in inventory)

        assert summary["sold_quantity"] == sold_quantity, day
        assert summary["expense_total"] == expense_total, day
        assert summary["stock_quantity"] == stock_quantity, day
        assert summary["stock_value"] == stock_value, day
        assert summary["sold_quantity"] + summary["stock_quantity"] == purchased_quantity, day
        assert summary["cost"] + summary["stock_value"] == purchased_value, day
