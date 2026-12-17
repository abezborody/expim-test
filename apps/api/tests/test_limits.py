from fastapi.testclient import TestClient
from sqlalchemy import select

from app.models import Base

MAX_SAFE = (1 << 53) - 1
EXISTING_PURCHASE_COST = 80000 + 3 * 100000 + 5 * 60000
EXISTING_EXPENSES = 69000 + 27000 + 33000
EXISTING_REVENUE = 300000 + 150000 + 240000
EXISTING_SOLD_QUANTITY = 2 + 1 + 2
EXISTING_PURCHASED_QUANTITY = 1 + 3 + 5


def snapshot(client: TestClient) -> dict[str, list[tuple]]:
    with client.app.state.session_factory() as session:
        return {
            table.name: [
                tuple(row)
                for row in session.execute(
                    select(table).order_by(table.c.id)
                ).all()
            ]
            for table in Base.metadata.sorted_tables
        }


def assert_field_error(response, field: str) -> None:
    assert response.status_code == 422, response.json()
    detail = response.json()["detail"]
    assert isinstance(detail, list) and detail
    assert detail[0]["loc"][0] == "body"
    assert detail[0]["loc"][-1] == field
    assert {"loc", "msg", "type"} <= detail[0].keys()


def test_purchase_overflow_is_rejected_without_changing_data(client: TestClient):
    before = snapshot(client)
    before_summary = client.get("/api/analytics/summary").json()

    response = client.post(
        "/api/purchases",
        json={
            "date": "2026-12-08",
            "product_id": 1,
            "quantity": 3000000001,
            "unit_cost": 4000000001,
        },
    )

    assert_field_error(response, "unit_cost")
    assert snapshot(client) == before
    summary = client.get("/api/analytics/summary")
    assert summary.status_code == 200
    assert summary.json() == before_summary


def test_sale_overflow_is_rejected_before_shortage_and_without_changes(
    client: TestClient,
):
    before = snapshot(client)
    before_summary = client.get("/api/analytics/summary").json()

    response = client.post(
        "/api/sales",
        json={
            "date": "2026-12-08",
            "product_id": 2,
            "marketplace": "wb",
            "quantity": 4000000000,
            "unit_price": 4000000001,
        },
    )

    assert_field_error(response, "unit_price")
    assert snapshot(client) == before
    summary = client.get("/api/analytics/summary")
    assert summary.status_code == 200
    assert summary.json() == before_summary


def test_write_fields_above_safe_integer_limit_are_rejected(client: TestClient):
    before = snapshot(client)
    purchase_base = {
        "date": "2026-12-08",
        "product_id": 1,
        "quantity": 1,
        "unit_cost": 1,
    }
    sale_base = {
        "date": "2026-12-08",
        "product_id": 2,
        "marketplace": "wb",
        "quantity": 1,
        "unit_price": 1,
    }
    cases = [
        ("/api/purchases", {**purchase_base, "product_id": MAX_SAFE + 1}, "product_id"),
        ("/api/purchases", {**purchase_base, "quantity": MAX_SAFE + 1}, "quantity"),
        ("/api/purchases", {**purchase_base, "unit_cost": MAX_SAFE + 1}, "unit_cost"),
        ("/api/sales", {**sale_base, "product_id": MAX_SAFE + 1}, "product_id"),
        ("/api/sales", {**sale_base, "quantity": MAX_SAFE + 1}, "quantity"),
        ("/api/sales", {**sale_base, "unit_price": MAX_SAFE + 1}, "unit_price"),
        (
            "/api/sales",
            {**sale_base, "expenses": {"commission": MAX_SAFE + 1}},
            "commission",
        ),
        (
            "/api/sales",
            {**sale_base, "expenses": {"logistics": MAX_SAFE + 1}},
            "logistics",
        ),
        (
            "/api/sales",
            {**sale_base, "expenses": {"advertising": MAX_SAFE + 1}},
            "advertising",
        ),
    ]

    for path, payload, field in cases:
        response = client.post(path, json=payload)
        assert_field_error(response, field)

    assert snapshot(client) == before


def test_read_id_above_safe_integer_limit_is_rejected(client: TestClient):
    response = client.get(f"/api/sales/{MAX_SAFE + 1}")
    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["path", "id"]


def test_cumulative_purchase_cost_overflow_is_rejected(client: TestClient):
    first_cost = MAX_SAFE - EXISTING_PURCHASE_COST - EXISTING_EXPENSES - 10
    first = client.post(
        "/api/purchases",
        json={
            "date": "2026-12-08",
            "product_id": 2,
            "quantity": 1,
            "unit_cost": first_cost,
        },
    )
    assert first.status_code == 201, first.json()

    before = snapshot(client)
    response = client.post(
        "/api/purchases",
        json={
            "date": "2026-12-08",
            "product_id": 2,
            "quantity": 1,
            "unit_cost": 100,
        },
    )

    assert_field_error(response, "unit_cost")
    assert snapshot(client) == before
    assert client.get("/api/analytics/summary").status_code == 200


def test_combined_cost_and_expenses_overflow_is_rejected(client: TestClient):
    before = snapshot(client)
    purchase_cost = MAX_SAFE - EXISTING_PURCHASE_COST - EXISTING_EXPENSES + 100
    response = client.post(
        "/api/purchases",
        json={
            "date": "2026-12-08",
            "product_id": 2,
            "quantity": 1,
            "unit_cost": purchase_cost,
        },
    )

    assert_field_error(response, "unit_cost")
    assert snapshot(client) == before


def test_cumulative_revenue_overflow_is_rejected(client: TestClient):
    stock = client.post(
        "/api/purchases",
        json={
            "date": "2026-12-08",
            "product_id": 2,
            "quantity": 2,
            "unit_cost": 0,
        },
    )
    assert stock.status_code == 201, stock.json()
    first_price = MAX_SAFE - EXISTING_REVENUE - 10
    first = client.post(
        "/api/sales",
        json={
            "date": "2026-12-08",
            "product_id": 2,
            "marketplace": "wb",
            "quantity": 1,
            "unit_price": first_price,
        },
    )
    assert first.status_code == 201, first.json()

    before = snapshot(client)
    response = client.post(
        "/api/sales",
        json={
            "date": "2026-12-08",
            "product_id": 2,
            "marketplace": "wb",
            "quantity": 1,
            "unit_price": 100,
        },
    )

    assert_field_error(response, "unit_price")
    assert snapshot(client) == before
    assert client.get("/api/analytics/summary").status_code == 200


def test_cumulative_expenses_overflow_is_rejected(client: TestClient):
    first_amount = MAX_SAFE - EXISTING_PURCHASE_COST - EXISTING_EXPENSES - 10
    first = client.post(
        "/api/sales",
        json={
            "date": "2026-12-08",
            "product_id": 2,
            "marketplace": "wb",
            "quantity": 1,
            "unit_price": 0,
            "expenses": {"commission": first_amount},
        },
    )
    assert first.status_code == 201, first.json()

    before = snapshot(client)
    response = client.post(
        "/api/sales",
        json={
            "date": "2026-12-08",
            "product_id": 2,
            "marketplace": "wb",
            "quantity": 1,
            "unit_price": 0,
            "expenses": {"logistics": 100},
        },
    )

    assert_field_error(response, "logistics")
    assert snapshot(client) == before


def test_cumulative_purchase_quantity_overflow_is_rejected(client: TestClient):
    first_quantity = MAX_SAFE - EXISTING_PURCHASED_QUANTITY
    first = client.post(
        "/api/purchases",
        json={
            "date": "2026-12-08",
            "product_id": 2,
            "quantity": first_quantity,
            "unit_cost": 0,
        },
    )
    assert first.status_code == 201, first.json()

    before = snapshot(client)
    response = client.post(
        "/api/purchases",
        json={
            "date": "2026-12-08",
            "product_id": 2,
            "quantity": 1,
            "unit_cost": 0,
        },
    )

    assert_field_error(response, "quantity")
    assert snapshot(client) == before
    assert client.get("/api/analytics/summary").status_code == 200


def test_quantities_at_safe_limit_are_accepted_and_summary_stays_valid(
    client: TestClient,
):
    purchase_quantity = MAX_SAFE - EXISTING_PURCHASED_QUANTITY
    stock = client.post(
        "/api/purchases",
        json={
            "date": "2026-12-08",
            "product_id": 2,
            "quantity": purchase_quantity,
            "unit_cost": 0,
        },
    )
    assert stock.status_code == 201, stock.json()

    sale_quantity = 3 + purchase_quantity
    first = client.post(
        "/api/sales",
        json={
            "date": "2026-12-08",
            "product_id": 2,
            "marketplace": "wb",
            "quantity": sale_quantity,
            "unit_price": 0,
        },
    )
    assert first.status_code == 201, first.json()

    summary = client.get("/api/analytics/summary")
    assert summary.status_code == 200
    body = summary.json()
    assert body["sold_quantity"] == EXISTING_SOLD_QUANTITY + sale_quantity
    assert body["stock_quantity"] == 1
    assert body["revenue"] == EXISTING_REVENUE


def test_ordinary_inputs_remain_accepted(client: TestClient):
    purchase = client.post(
        "/api/purchases",
        json={
            "date": "2026-12-08",
            "product_id": 1,
            "quantity": 1,
            "unit_cost": 1205,
        },
    )
    assert purchase.status_code == 201, purchase.json()
    sale = client.post(
        "/api/sales",
        json={
            "date": "2026-12-08",
            "product_id": 2,
            "marketplace": "wb",
            "quantity": 1,
            "unit_price": 1205,
            "expenses": {"commission": 100, "logistics": 50, "advertising": 25},
        },
    )
    assert sale.status_code == 201, sale.json()
