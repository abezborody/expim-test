from datetime import date

from fastapi.testclient import TestClient

from app.services.operations import add_sale


def test_breakdown_by_product_aggregates_sales_and_returns_unique_sale_ids(
    client: TestClient,
):
    response = client.get("/api/analytics/breakdown")

    assert response.status_code == 200
    assert response.json() == [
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
            "sale_ids": [1, 2],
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
            "sale_ids": [3],
        },
    ]


def test_breakdown_by_marketplace_uses_marketplace_keys_and_names(client: TestClient):
    response = client.get(
        "/api/analytics/breakdown", params={"group_by": "marketplace"}
    )

    assert response.status_code == 200
    assert response.json() == [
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
            "sale_ids": [1, 3],
        },
        {
            "key": "wb",
            "name": "Wildberries",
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
            "sale_ids": [2],
        },
    ]


def test_breakdown_filters_groups_to_inclusive_period_and_empty_days(client: TestClient):
    december_7 = client.get(
        "/api/analytics/breakdown",
        params={"date_from": "2026-12-07", "date_to": "2026-12-07"},
    )
    december_3 = client.get(
        "/api/analytics/breakdown",
        params={
            "date_from": "2026-12-03",
            "date_to": "2026-12-03",
            "group_by": "marketplace",
        },
    )
    from_december_6 = client.get(
        "/api/analytics/breakdown",
        params={"date_from": "2026-12-06", "group_by": "marketplace"},
    )
    to_december_5 = client.get(
        "/api/analytics/breakdown",
        params={"date_to": "2026-12-05", "group_by": "marketplace"},
    )

    assert december_7.status_code == 200
    assert december_7.json() == [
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
            "sale_ids": [3],
        }
    ]
    assert december_3.status_code == 200
    assert december_3.json() == []
    assert from_december_6.status_code == 200
    assert [(item["key"], item["sale_ids"]) for item in from_december_6.json()] == [
        ("ozon", [3]),
        ("wb", [2]),
    ]
    assert to_december_5.status_code == 200
    assert [(item["key"], item["sale_ids"]) for item in to_december_5.json()] == [
        ("ozon", [1])
    ]


def test_breakdown_rejects_invalid_grouping_and_period(client: TestClient):
    invalid_grouping = client.get(
        "/api/analytics/breakdown", params={"group_by": "category"}
    )
    invalid_date = client.get(
        "/api/analytics/breakdown", params={"date_from": "not-a-date"}
    )
    reversed_period = client.get(
        "/api/analytics/breakdown",
        params={"date_from": "2026-12-07", "date_to": "2026-12-01"},
    )

    assert invalid_grouping.status_code == 422
    assert invalid_grouping.json()["detail"][0]["loc"] == ["query", "group_by"]
    assert invalid_date.status_code == 422
    assert invalid_date.json()["detail"][0]["loc"] == ["query", "date_from"]
    assert reversed_period.status_code == 422
    detail = reversed_period.json()["detail"]
    assert isinstance(detail, list) and len(detail) == 1
    assert {"loc", "msg", "type"} <= detail[0].keys()


def test_breakdown_returns_typed_keys_and_handles_loss_with_undefined_margin(
    client: TestClient,
):
    with client.app.state.session_factory() as session, session.begin():
        sale = add_sale(
            session,
            product_id=2,
            marketplace="wb",
            date=date(2026, 12, 8),
            quantity=1,
            unit_price=0,
            expenses={"advertising": 1000},
        )
        sale_id = sale.id

    product_response = client.get(
        "/api/analytics/breakdown",
        params={
            "date_from": "2026-12-08",
            "date_to": "2026-12-08",
            "group_by": "product",
        },
    )
    marketplace_response = client.get(
        "/api/analytics/breakdown",
        params={
            "date_from": "2026-12-08",
            "date_to": "2026-12-08",
            "group_by": "marketplace",
        },
    )

    assert product_response.status_code == 200
    products = product_response.json()
    assert len(products) == 1
    assert type(products[0]["key"]) is int
    assert products[0]["key"] == 2
    assert products[0]["name"] == "Товар Б"
    assert products[0]["sale_ids"] == [sale_id]
    assert products[0]["metrics"] == {
        "sold_quantity": 1,
        "revenue": 0,
        "cost": 60000,
        "expenses": {"commission": 0, "logistics": 0, "advertising": 1000},
        "expense_total": 1000,
        "profit": -61000,
        "margin_percent": None,
    }

    assert marketplace_response.status_code == 200
    marketplaces = marketplace_response.json()
    assert len(marketplaces) == 1
    assert type(marketplaces[0]["key"]) is str
    assert marketplaces[0]["key"] == "wb"
    assert marketplaces[0]["name"] == "Wildberries"
    assert marketplaces[0]["sale_ids"] == [sale_id]
    assert marketplaces[0]["metrics"] == products[0]["metrics"]
