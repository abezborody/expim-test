from datetime import date

from fastapi.testclient import TestClient

from app.main import create_app
from app.services import demo
from app.services.operations import add_sale

EXPECTED_OPERATIONS = [
    {
        "id": 1,
        "kind": "purchase",
        "date": "2026-12-01",
        "product_id": 1,
        "quantity": 1,
        "unit_cost": 80000,
    },
    {
        "id": 2,
        "kind": "purchase",
        "date": "2026-12-03",
        "product_id": 1,
        "quantity": 3,
        "unit_cost": 100000,
    },
    {
        "id": 3,
        "kind": "purchase",
        "date": "2026-12-04",
        "product_id": 2,
        "quantity": 5,
        "unit_cost": 60000,
    },
    {
        "id": 1,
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
        "id": 2,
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
        "id": 3,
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


def snapshot(client: TestClient) -> dict:
    return {
        "summary": client.get("/api/analytics/summary").json(),
        "operations": client.get("/api/operations").json(),
        "products": client.get("/api/products").json(),
        "inventory": client.get(
            "/api/inventory", params={"date_to": "2026-12-07"}
        ).json(),
        "by_product": client.get(
            "/api/analytics/breakdown", params={"group_by": "product"}
        ).json(),
        "by_marketplace": client.get(
            "/api/analytics/breakdown", params={"group_by": "marketplace"}
        ).json(),
    }


def test_reset_demo_returns_empty_204_and_restores_fixture(client: TestClient):
    created = client.post(
        "/api/purchases",
        json={
            "date": "2026-11-30",
            "product_id": 1,
            "quantity": 1,
            "unit_cost": 50000,
        },
    )
    assert created.status_code == 201
    with client.app.state.session_factory() as session, session.begin():
        add_sale(
            session,
            product_id=2,
            marketplace="wb",
            date=date(2026, 12, 8),
            quantity=1,
            unit_price=50000,
            expenses={"advertising": 1000},
        )

    response = client.post("/api/demo/reset")

    assert response.status_code == 204
    assert response.content == b""
    assert client.get("/api/analytics/summary").json() == {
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
    assert client.get("/api/operations").json() == EXPECTED_OPERATIONS
    assert snapshot(client)["by_product"][0]["sale_ids"] == [1, 2]
    assert snapshot(client)["by_product"][1]["sale_ids"] == [3]


def test_repeated_reset_returns_identical_data_and_matching_sale_ids(
    client: TestClient,
):
    first_reset = client.post("/api/demo/reset")
    assert first_reset.status_code == 204
    first = snapshot(client)

    operation_ids = {
        operation["id"]
        for operation in first["operations"]
        if operation["kind"] == "sale"
    }
    breakdown_sale_ids = {
        sale_id
        for group in first["by_product"] + first["by_marketplace"]
        for sale_id in group["sale_ids"]
    }
    assert operation_ids == {1, 2, 3}
    assert breakdown_sale_ids == operation_ids
    for sale_id in sorted(operation_ids):
        detail = client.get(f"/api/sales/{sale_id}").json()
        assert detail["id"] == sale_id
        assert detail["kind"] == "sale"

    created = client.post(
        "/api/purchases",
        json={
            "date": "2026-12-08",
            "product_id": 2,
            "quantity": 2,
            "unit_cost": 70000,
        },
    )
    assert created.status_code == 201

    second_reset = client.post("/api/demo/reset")

    assert second_reset.status_code == 204
    assert snapshot(client) == first


def test_reset_demo_rolls_back_when_fixture_load_fails(
    client: TestClient, monkeypatch
):
    created = client.post(
        "/api/purchases",
        json={
            "date": "2026-11-30",
            "product_id": 1,
            "quantity": 1,
            "unit_cost": 50000,
        },
    )
    assert created.status_code == 201
    before = snapshot(client)

    original_add_sale = demo.add_sale
    calls = 0

    def failing_add_sale(*args, **kwargs):
        nonlocal calls
        calls += 1
        if calls == 2:
            raise RuntimeError("injected demo load failure")
        return original_add_sale(*args, **kwargs)

    monkeypatch.setattr(demo, "add_sale", failing_add_sale)
    with TestClient(create_app(), raise_server_exceptions=False) as faulty_client:
        response = faulty_client.post("/api/demo/reset")

    assert response.status_code == 500
    assert snapshot(client) == before
