from datetime import date

from fastapi.testclient import TestClient

from app.services.operations import add_purchase


def batch(batch_id: int, day: str, quantity: int, unit_cost: int) -> dict:
    return {
        "batch_id": batch_id,
        "date": f"2026-12-{day}",
        "quantity": quantity,
        "unit_cost": unit_cost,
        "value": quantity * unit_cost,
    }


def test_inventory_on_purchase_day_includes_that_batch(client: TestClient):
    response = client.get("/api/inventory", params={"date_to": "2026-12-01"})

    assert response.status_code == 200
    assert response.json() == [
        {
            "product_id": 1,
            "quantity": 1,
            "value": 80000,
            "average_unit_cost": 80000,
            "batches": [batch(1, "01", 1, 80000)],
        }
    ]


def test_inventory_on_december_3_has_only_product_a_from_two_batches(client: TestClient):
    response = client.get("/api/inventory", params={"date_to": "2026-12-03"})

    assert response.status_code == 200
    assert response.json() == [
        {
            "product_id": 1,
            "quantity": 4,
            "value": 380000,
            "average_unit_cost": 95000,
            "batches": [
                batch(1, "01", 1, 80000),
                batch(2, "03", 3, 100000),
            ],
        }
    ]


def test_inventory_on_december_4_adds_product_b(client: TestClient):
    response = client.get("/api/inventory", params={"date_to": "2026-12-04"})

    assert response.status_code == 200
    items = response.json()
    assert [(item["product_id"], item["quantity"], item["value"]) for item in items] == [
        (1, 4, 380000),
        (2, 5, 300000),
    ]
    assert items[1] == {
        "product_id": 2,
        "quantity": 5,
        "value": 300000,
        "average_unit_cost": 60000,
        "batches": [batch(3, "04", 5, 60000)],
    }


def test_inventory_on_december_7_has_single_a_batch_and_three_b(client: TestClient):
    response = client.get("/api/inventory", params={"date_to": "2026-12-07"})

    assert response.status_code == 200
    assert response.json() == [
        {
            "product_id": 1,
            "quantity": 1,
            "value": 100000,
            "average_unit_cost": 100000,
            "batches": [batch(2, "03", 1, 100000)],
        },
        {
            "product_id": 2,
            "quantity": 3,
            "value": 180000,
            "average_unit_cost": 60000,
            "batches": [batch(3, "04", 3, 60000)],
        },
    ]


def test_inventory_without_date_to_uses_full_history(client: TestClient):
    response = client.get("/api/inventory")

    assert response.status_code == 200
    assert response.json() == client.get(
        "/api/inventory", params={"date_to": "2026-12-07"}
    ).json()


def test_inventory_before_first_purchase_is_empty(client: TestClient):
    response = client.get("/api/inventory", params={"date_to": "2026-11-30"})

    assert response.status_code == 200
    assert response.json() == []


def test_inventory_rejects_invalid_date(client: TestClient):
    response = client.get("/api/inventory", params={"date_to": "not-a-date"})

    assert response.status_code == 422
    body = response.json()
    assert isinstance(body["detail"], list)
    assert body["detail"][0]["loc"] == ["query", "date_to"]
    assert {"loc", "msg", "type"} <= body["detail"][0].keys()


def test_inventory_average_unit_cost_rounds_half_up_to_nearest_kopeck(client: TestClient):
    with client.app.state.session_factory() as session, session.begin():
        add_purchase(
            session,
            product_id=2,
            date=date(2026, 12, 8),
            quantity=1,
            unit_cost=2,
        )

    response = client.get("/api/inventory", params={"date_to": "2026-12-08"})

    assert response.status_code == 200
    product_b = response.json()[1]
    assert product_b["quantity"] == 4
    assert product_b["value"] == 180002
    assert product_b["average_unit_cost"] == 45001
