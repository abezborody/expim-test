from datetime import date

from fastapi.testclient import TestClient

from app.services.operations import add_purchase, add_sale


def test_get_sale_explains_ozon_december_5_fifo_and_margin(client: TestClient):
    response = client.get("/api/sales/1")

    assert response.status_code == 200
    assert response.json() == {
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
        "allocations": [
            {
                "batch_id": 1,
                "date": "2026-12-01",
                "quantity": 1,
                "unit_cost": 80000,
                "value": 80000,
            },
            {
                "batch_id": 2,
                "date": "2026-12-03",
                "quantity": 1,
                "unit_cost": 100000,
                "value": 100000,
            },
        ],
    }


def test_get_sale_december_6_uses_later_batch(client: TestClient):
    response = client.get("/api/sales/2")

    assert response.status_code == 200
    body = response.json()
    assert body["marketplace"] == "wb"
    assert body["metrics"]["revenue"] == 150000
    assert body["metrics"]["cost"] == 100000
    assert body["metrics"]["expense_total"] == 30000
    assert body["metrics"]["profit"] == 20000
    assert body["metrics"]["margin_percent"] == "13.33"
    assert body["allocations"] == [
        {
            "batch_id": 2,
            "date": "2026-12-03",
            "quantity": 1,
            "unit_cost": 100000,
            "value": 100000,
        }
    ]


def test_get_sale_with_multiple_units_in_single_batch(client: TestClient):
    response = client.get("/api/sales/3")

    assert response.status_code == 200
    body = response.json()
    assert body["product_id"] == 2
    assert body["metrics"]["revenue"] == 240000
    assert body["metrics"]["cost"] == 120000
    assert body["metrics"]["expenses"] == {
        "commission": 24000,
        "logistics": 12000,
        "advertising": 8000,
    }
    assert body["metrics"]["expense_total"] == 44000
    assert body["metrics"]["profit"] == 76000
    assert body["metrics"]["margin_percent"] == "31.67"
    assert body["allocations"] == [
        {
            "batch_id": 3,
            "date": "2026-12-04",
            "quantity": 2,
            "unit_cost": 60000,
            "value": 120000,
        }
    ]


def test_get_sale_returns_404_for_missing_sale(client: TestClient):
    response = client.get("/api/sales/999")

    assert response.status_code == 404
    body = response.json()
    assert set(body) == {"detail"}
    assert isinstance(body["detail"], str)


def test_get_sale_rejects_invalid_id(client: TestClient):
    for invalid_id in ("0", "not-a-number"):
        response = client.get(f"/api/sales/{invalid_id}")
        assert response.status_code == 422
        detail = response.json()["detail"]
        assert detail[0]["loc"] == ["path", "id"]
        assert {"loc", "msg", "type"} <= detail[0].keys()


def test_get_sale_with_zero_revenue_has_null_margin_and_loss(client: TestClient):
    with client.app.state.session_factory() as session, session.begin():
        sale = add_sale(
            session,
            product_id=2,
            marketplace="wb",
            date=date(2026, 12, 8),
            quantity=1,
            unit_price=0,
        )
        sale_id = sale.id

    response = client.get(f"/api/sales/{sale_id}")

    assert response.status_code == 200
    metrics = response.json()["metrics"]
    assert metrics["revenue"] == 0
    assert metrics["cost"] == 60000
    assert metrics["expense_total"] == 0
    assert metrics["profit"] == -60000
    assert metrics["margin_percent"] is None


def test_get_sale_reflects_backdated_purchase_recalculation(client: TestClient):
    with client.app.state.session_factory() as session, session.begin():
        add_purchase(
            session,
            product_id=1,
            date=date(2026, 11, 30),
            quantity=1,
            unit_cost=50000,
        )

    response = client.get("/api/sales/1")

    assert response.status_code == 200
    body = response.json()
    assert [(line["batch_id"], line["quantity"], line["unit_cost"]) for line in body["allocations"]] == [
        (4, 1, 50000),
        (1, 1, 80000),
    ]
    assert body["metrics"]["cost"] == 130000
    assert body["metrics"]["profit"] == 115000
    assert body["metrics"]["margin_percent"] == "38.33"
