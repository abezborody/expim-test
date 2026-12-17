from datetime import date

from fastapi.testclient import TestClient

from app.services.operations import add_purchase, add_sale


def purchase(
    purchase_id: int,
    day: str,
    product_id: int,
    quantity: int,
    unit_cost: int,
) -> dict:
    return {
        "id": purchase_id,
        "kind": "purchase",
        "date": f"2026-12-{day}",
        "product_id": product_id,
        "quantity": quantity,
        "unit_cost": unit_cost,
    }


def sale(
    sale_id: int,
    day: str,
    product_id: int,
    marketplace: str,
    quantity: int,
    unit_price: int,
    commission: int,
    logistics: int,
    advertising: int,
) -> dict:
    return {
        "id": sale_id,
        "kind": "sale",
        "date": f"2026-12-{day}",
        "product_id": product_id,
        "marketplace": marketplace,
        "quantity": quantity,
        "unit_price": unit_price,
        "expenses": {
            "commission": commission,
            "logistics": logistics,
            "advertising": advertising,
        },
    }


def test_journal_returns_both_operation_types_chronologically(client: TestClient):
    response = client.get("/api/operations")

    assert response.status_code == 200
    assert response.json() == [
        purchase(1, "01", 1, 1, 80000),
        purchase(2, "03", 1, 3, 100000),
        purchase(3, "04", 2, 5, 60000),
        sale(1, "05", 1, "ozon", 2, 150000, 30000, 10000, 15000),
        sale(2, "06", 1, "wb", 1, 150000, 15000, 5000, 10000),
        sale(3, "07", 2, "ozon", 2, 120000, 24000, 12000, 8000),
    ]


def test_journal_inclusive_single_day_filters_acceptance_days(client: TestClient):
    december_3 = client.get(
        "/api/operations",
        params={"date_from": "2026-12-03", "date_to": "2026-12-03"},
    )
    december_4 = client.get(
        "/api/operations",
        params={"date_from": "2026-12-04", "date_to": "2026-12-04"},
    )

    assert december_3.status_code == 200
    assert december_3.json() == [purchase(2, "03", 1, 3, 100000)]
    assert december_4.status_code == 200
    assert december_4.json() == [purchase(3, "04", 2, 5, 60000)]


def test_journal_supports_each_single_bound_and_empty_range(client: TestClient):
    from_december_5 = client.get(
        "/api/operations", params={"date_from": "2026-12-05"}
    )
    to_december_1 = client.get("/api/operations", params={"date_to": "2026-12-01"})
    november = client.get(
        "/api/operations",
        params={"date_from": "2026-11-01", "date_to": "2026-11-30"},
    )

    assert from_december_5.status_code == 200
    assert [(item["kind"], item["id"]) for item in from_december_5.json()] == [
        ("sale", 1),
        ("sale", 2),
        ("sale", 3),
    ]
    assert to_december_1.status_code == 200
    assert to_december_1.json() == [purchase(1, "01", 1, 1, 80000)]
    assert november.status_code == 200
    assert november.json() == []


def test_journal_orders_same_day_purchases_before_sales_and_by_id(client: TestClient):
    with client.app.state.session_factory() as session, session.begin():
        add_purchase(
            session,
            product_id=2,
            date=date(2026, 12, 4),
            quantity=1,
            unit_cost=55000,
        )
        add_sale(
            session,
            product_id=2,
            marketplace="wb",
            date=date(2026, 12, 4),
            quantity=1,
            unit_price=90000,
        )

    response = client.get(
        "/api/operations",
        params={"date_from": "2026-12-04", "date_to": "2026-12-04"},
    )

    assert response.status_code == 200
    assert [(item["kind"], item["id"]) for item in response.json()] == [
        ("purchase", 3),
        ("purchase", 4),
        ("sale", 4),
    ]


def test_journal_rejects_invalid_dates_and_reversed_period(client: TestClient):
    invalid = client.get("/api/operations", params={"date_from": "not-a-date"})
    reversed_period = client.get(
        "/api/operations",
        params={"date_from": "2026-12-07", "date_to": "2026-12-01"},
    )

    assert invalid.status_code == 422
    assert invalid.json()["detail"][0]["loc"] == ["query", "date_from"]
    assert reversed_period.status_code == 422
    detail = reversed_period.json()["detail"]
    assert isinstance(detail, list) and len(detail) == 1
    assert {"loc", "msg", "type"} <= detail[0].keys()
