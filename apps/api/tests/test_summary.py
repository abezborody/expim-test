from datetime import date

from fastapi.testclient import TestClient

from app.services.operations import add_purchase, add_sale


def test_summary_without_period_covers_full_demo_history(client: TestClient):
    response = client.get("/api/analytics/summary")

    assert response.status_code == 200
    assert response.json() == {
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


def empty_metrics() -> dict:
    return {
        "sold_quantity": 0,
        "revenue": 0,
        "cost": 0,
        "expenses": {"commission": 0, "logistics": 0, "advertising": 0},
        "expense_total": 0,
        "profit": 0,
        "margin_percent": None,
        "expense_percent": None,
    }


def test_summary_before_sales_returns_zeros_and_null_percents(client: TestClient):
    for day, quantity, value in [("03", 4, 380000), ("04", 9, 680000)]:
        response = client.get(
            "/api/analytics/summary",
            params={"date_from": "2026-12-01", "date_to": f"2026-12-{day}"},
        )

        assert response.status_code == 200
        assert response.json() == {
            **empty_metrics(),
            "stock_quantity": quantity,
            "stock_value": value,
        }


def test_summary_inclusive_single_day_keeps_fifo_consumption_and_end_stock(
    client: TestClient,
):
    response = client.get(
        "/api/analytics/summary",
        params={"date_from": "2026-12-06", "date_to": "2026-12-06"},
    )

    assert response.status_code == 200
    assert response.json() == {
        "sold_quantity": 1,
        "revenue": 150000,
        "cost": 100000,
        "expenses": {"commission": 15000, "logistics": 5000, "advertising": 10000},
        "expense_total": 30000,
        "profit": 20000,
        "margin_percent": "13.33",
        "expense_percent": "20.00",
        "stock_quantity": 6,
        "stock_value": 400000,
    }


def test_summary_filters_sale_with_two_allocations_and_three_expenses_once(
    client: TestClient,
):
    response = client.get(
        "/api/analytics/summary",
        params={"date_from": "2026-12-05", "date_to": "2026-12-05"},
    )

    assert response.status_code == 200
    assert response.json() == {
        "sold_quantity": 2,
        "revenue": 300000,
        "cost": 180000,
        "expenses": {"commission": 30000, "logistics": 10000, "advertising": 15000},
        "expense_total": 55000,
        "profit": 65000,
        "margin_percent": "21.67",
        "expense_percent": "18.33",
        "stock_quantity": 7,
        "stock_value": 500000,
    }


def test_summary_supports_only_date_from_and_stock_independent_of_start(
    client: TestClient,
):
    response = client.get(
        "/api/analytics/summary", params={"date_from": "2026-12-07"}
    )

    assert response.status_code == 200
    assert response.json() == {
        "sold_quantity": 2,
        "revenue": 240000,
        "cost": 120000,
        "expenses": {"commission": 24000, "logistics": 12000, "advertising": 8000},
        "expense_total": 44000,
        "profit": 76000,
        "margin_percent": "31.67",
        "expense_percent": "18.33",
        "stock_quantity": 4,
        "stock_value": 280000,
    }


def test_summary_empty_period_keeps_closing_stock(client: TestClient):
    response = client.get(
        "/api/analytics/summary",
        params={"date_from": "2026-12-08", "date_to": "2026-12-31"},
    )

    assert response.status_code == 200
    assert response.json() == {
        **empty_metrics(),
        "stock_quantity": 4,
        "stock_value": 280000,
    }


def test_summary_rejects_reversed_period_with_validation_body(client: TestClient):
    response = client.get(
        "/api/analytics/summary",
        params={"date_from": "2026-12-07", "date_to": "2026-12-01"},
    )

    assert response.status_code == 422
    detail = response.json()["detail"]
    assert isinstance(detail, list)
    assert {"loc", "msg", "type"} <= detail[0].keys()


def test_summary_rejects_invalid_date(client: TestClient):
    response = client.get(
        "/api/analytics/summary", params={"date_from": "not-a-date"}
    )

    assert response.status_code == 422
    detail = response.json()["detail"]
    assert detail[0]["loc"] == ["query", "date_from"]


def test_summary_zero_revenue_has_null_percents_and_negative_profit(
    client: TestClient,
):
    with client.app.state.session_factory() as session, session.begin():
        add_sale(
            session,
            product_id=1,
            marketplace="ozon",
            date=date(2026, 12, 8),
            quantity=1,
            unit_price=0,
            expenses={"advertising": 1000},
        )

    response = client.get(
        "/api/analytics/summary",
        params={"date_from": "2026-12-08", "date_to": "2026-12-08"},
    )

    assert response.status_code == 200
    assert response.json() == {
        "sold_quantity": 1,
        "revenue": 0,
        "cost": 100000,
        "expenses": {"commission": 0, "logistics": 0, "advertising": 1000},
        "expense_total": 1000,
        "profit": -101000,
        "margin_percent": None,
        "expense_percent": None,
        "stock_quantity": 3,
        "stock_value": 180000,
    }


def test_summary_percentages_round_half_up_to_two_decimals(client: TestClient):
    with client.app.state.session_factory() as session, session.begin():
        add_purchase(
            session,
            product_id=1,
            date=date(2026, 1, 1),
            quantity=1,
            unit_cost=0,
        )
        add_sale(
            session,
            product_id=1,
            marketplace="ozon",
            date=date(2026, 1, 1),
            quantity=1,
            unit_price=20000,
            expenses={"commission": 19999},
        )

    response = client.get(
        "/api/analytics/summary",
        params={"date_from": "2026-01-01", "date_to": "2026-01-01"},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["profit"] == 1
    assert body["margin_percent"] == "0.01"
    assert body["expense_percent"] == "100.00"
    assert body["stock_quantity"] == 0
    assert body["stock_value"] == 0
