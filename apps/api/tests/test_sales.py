from concurrent.futures import ThreadPoolExecutor
from datetime import date
from threading import Barrier

from fastapi.testclient import TestClient
from sqlalchemy import select

from app.main import create_app
from app.models import Base, Marketplace, MarketplaceProduct, Product
from app.services.operations import add_purchase, add_sale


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


def views(client: TestClient) -> dict:
    return {
        "summary": client.get("/api/analytics/summary").json(),
        "breakdown": client.get("/api/analytics/breakdown").json(),
        "operations": client.get("/api/operations").json(),
        "inventory": client.get("/api/inventory").json(),
        "sales": [client.get(f"/api/sales/{sale_id}").json() for sale_id in (1, 2, 3)],
    }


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


def test_add_sale_returns_201_detail_and_updates_views(client: TestClient):
    response = client.post(
        "/api/sales",
        json={
            "date": "2026-12-08",
            "product_id": 2,
            "marketplace": "wb",
            "quantity": 1,
            "unit_price": 100000,
            "expenses": {"commission": 10000},
        },
    )

    assert response.status_code == 201
    assert response.json() == {
        "id": 4,
        "kind": "sale",
        "date": "2026-12-08",
        "product_id": 2,
        "marketplace": "wb",
        "quantity": 1,
        "unit_price": 100000,
        "expenses": {
            "commission": 10000,
            "logistics": 0,
            "advertising": 0,
        },
        "metrics": {
            "sold_quantity": 1,
            "revenue": 100000,
            "cost": 60000,
            "expenses": {
                "commission": 10000,
                "logistics": 0,
                "advertising": 0,
            },
            "expense_total": 10000,
            "profit": 30000,
            "margin_percent": "30.00",
        },
        "allocations": [
            {
                "batch_id": 3,
                "date": "2026-12-04",
                "quantity": 1,
                "unit_cost": 60000,
                "value": 60000,
            }
        ],
    }

    journal = client.get(
        "/api/operations",
        params={"date_from": "2026-12-08", "date_to": "2026-12-08"},
    ).json()
    assert journal == [
        {
            "id": 4,
            "kind": "sale",
            "date": "2026-12-08",
            "product_id": 2,
            "marketplace": "wb",
            "quantity": 1,
            "unit_price": 100000,
            "expenses": {
                "commission": 10000,
                "logistics": 0,
                "advertising": 0,
            },
        }
    ]

    inventory = client.get("/api/inventory", params={"date_to": "2026-12-08"}).json()
    assert [
        (item["product_id"], item["quantity"], item["value"]) for item in inventory
    ] == [(1, 1, 100000), (2, 2, 120000)]

    summary = client.get(
        "/api/analytics/summary",
        params={"date_from": "2026-12-01", "date_to": "2026-12-08"},
    ).json()
    assert summary["sold_quantity"] == 6
    assert summary["revenue"] == 790000
    assert summary["cost"] == 460000
    assert summary["expense_total"] == 139000
    assert summary["profit"] == 191000
    assert summary["margin_percent"] == "24.18"
    assert summary["stock_quantity"] == 3
    assert summary["stock_value"] == 220000


def test_add_sale_returns_404_for_unknown_product_or_missing_card(client: TestClient):
    unknown_product = client.post(
        "/api/sales",
        json={
            "date": "2026-12-08",
            "product_id": 999,
            "marketplace": "ozon",
            "quantity": 1,
            "unit_price": 100000,
        },
    )
    assert unknown_product.status_code == 404
    assert set(unknown_product.json()) == {"detail"}
    assert isinstance(unknown_product.json()["detail"], str)

    with client.app.state.session_factory() as session, session.begin():
        session.add(Product(id=3, sku="PRODUCT-C", name="Товар В"))

    before = snapshot(client)
    missing_card = client.post(
        "/api/sales",
        json={
            "date": "2026-12-08",
            "product_id": 3,
            "marketplace": "ozon",
            "quantity": 1,
            "unit_price": 100000,
        },
    )

    assert missing_card.status_code == 404
    assert set(missing_card.json()) == {"detail"}
    assert isinstance(missing_card.json()["detail"], str)
    assert snapshot(client) == before


def test_add_sale_rejects_invalid_fields_without_writing(client: TestClient):
    base = {
        "date": "2026-12-08",
        "product_id": 2,
        "marketplace": "wb",
        "quantity": 1,
        "unit_price": 100000,
    }
    invalid_payloads = [
        ({**base, "date": "not-a-date"}, ["body", "date"]),
        ({"product_id": 2, "marketplace": "wb", "quantity": 1, "unit_price": 100}, ["body", "date"]),
        ({**base, "product_id": 0}, ["body", "product_id"]),
        ({**base, "quantity": 0}, ["body", "quantity"]),
        ({**base, "quantity": -1}, ["body", "quantity"]),
        ({**base, "quantity": 1.5}, ["body", "quantity"]),
        ({**base, "marketplace": "yandex"}, ["body", "marketplace"]),
        ({key: value for key, value in base.items() if key != "marketplace"}, ["body", "marketplace"]),
        ({**base, "unit_price": -1}, ["body", "unit_price"]),
        ({**base, "unit_price": 1.5}, ["body", "unit_price"]),
        ({key: value for key, value in base.items() if key != "unit_price"}, ["body", "unit_price"]),
        ({**base, "expenses": {"commission": -1}}, ["body", "expenses", "commission"]),
        ({**base, "expenses": {"logistics": -1}}, ["body", "expenses", "logistics"]),
        ({**base, "expenses": {"advertising": -1}}, ["body", "expenses", "advertising"]),
        ({**base, "expenses": {"bonus": 1}}, ["body", "expenses", "bonus"]),
    ]
    before = snapshot(client)

    for payload, expected_loc in invalid_payloads:
        response = client.post("/api/sales", json=payload)
        assert response.status_code == 422, payload
        detail = response.json()["detail"]
        assert isinstance(detail, list) and detail
        assert detail[0]["loc"] == expected_loc
        assert {"loc", "msg", "type"} <= detail[0].keys()

    assert snapshot(client) == before


def test_add_sale_rejects_shortage_of_new_sale_and_preserves_state(
    client: TestClient,
):
    before_snapshot = snapshot(client)
    before_views = views(client)

    response = client.post(
        "/api/sales",
        json={
            "date": "2026-12-07",
            "product_id": 1,
            "marketplace": "ozon",
            "quantity": 3,
            "unit_price": 150000,
            "expenses": {"commission": 10000},
        },
    )

    assert response.status_code == 409
    assert response.json() == {
        "detail": "Недостаточно товара Товар А на 07.12. Доступно 1 шт., запрошено 3 шт.",
        "product_id": 1,
        "date": "2026-12-07",
        "available": 1,
        "requested": 3,
    }
    assert snapshot(client) == before_snapshot
    assert views(client) == before_views


def test_add_sale_rejects_backdated_shortage_at_first_later_sale_and_preserves_state(
    client: TestClient,
):
    before_snapshot = snapshot(client)
    before_views = views(client)

    response = client.post(
        "/api/sales",
        json={
            "date": "2026-12-04",
            "product_id": 1,
            "marketplace": "wb",
            "quantity": 2,
            "unit_price": 150000,
            "expenses": {"advertising": 20000},
        },
    )

    assert response.status_code == 409
    assert response.json() == {
        "detail": "Недостаточно товара Товар А на 06.12. Доступно 0 шт., запрошено 1 шт.",
        "product_id": 1,
        "date": "2026-12-06",
        "available": 0,
        "requested": 1,
    }
    assert snapshot(client) == before_snapshot
    assert views(client) == before_views


def test_add_sale_with_zero_revenue_has_loss_and_null_percents(client: TestClient):
    response = client.post(
        "/api/sales",
        json={
            "date": "2026-12-08",
            "product_id": 2,
            "marketplace": "wb",
            "quantity": 1,
            "unit_price": 0,
        },
    )

    assert response.status_code == 201
    body = response.json()
    assert body["expenses"] == {
        "commission": 0,
        "logistics": 0,
        "advertising": 0,
    }
    assert body["metrics"]["revenue"] == 0
    assert body["metrics"]["cost"] == 60000
    assert body["metrics"]["expense_total"] == 0
    assert body["metrics"]["profit"] == -60000
    assert body["metrics"]["margin_percent"] is None

    summary = client.get(
        "/api/analytics/summary",
        params={"date_from": "2026-12-08", "date_to": "2026-12-08"},
    ).json()
    assert summary["revenue"] == 0
    assert summary["cost"] == 60000
    assert summary["profit"] == -60000
    assert summary["margin_percent"] is None
    assert summary["expense_percent"] is None


def test_add_sale_and_purchases_on_same_day_follow_type_and_id_order(
    client: TestClient,
):
    with client.app.state.session_factory() as session, session.begin():
        session.add(Product(id=3, sku="PRODUCT-C", name="Товар В"))
        session.flush()
        marketplaces = {
            marketplace.code: marketplace.id
            for marketplace in session.scalars(select(Marketplace)).all()
        }
        for code, marketplace_id in marketplaces.items():
            session.add(
                MarketplaceProduct(
                    product_id=3,
                    marketplace_id=marketplace_id,
                    external_sku=f"TEST-{code}",
                )
            )

    first_purchase = client.post(
        "/api/purchases",
        json={
            "date": "2026-12-08",
            "product_id": 3,
            "quantity": 1,
            "unit_cost": 10000,
        },
    ).json()
    second_purchase = client.post(
        "/api/purchases",
        json={
            "date": "2026-12-08",
            "product_id": 3,
            "quantity": 1,
            "unit_cost": 20000,
        },
    ).json()

    sale_payload = {
        "date": "2026-12-08",
        "product_id": 3,
        "marketplace": "ozon",
        "quantity": 1,
        "unit_price": 50000,
    }
    first_sale_response = client.post("/api/sales", json=sale_payload)
    second_sale_response = client.post("/api/sales", json=sale_payload)

    assert first_sale_response.status_code == 201
    assert second_sale_response.status_code == 201
    first_sale = first_sale_response.json()
    second_sale = second_sale_response.json()
    assert [
        (line["batch_id"], line["quantity"], line["unit_cost"])
        for line in first_sale["allocations"]
    ] == [(first_purchase["id"], 1, 10000)]
    assert [
        (line["batch_id"], line["quantity"], line["unit_cost"])
        for line in second_sale["allocations"]
    ] == [(second_purchase["id"], 1, 20000)]
    assert first_sale["metrics"]["profit"] == 40000
    assert first_sale["metrics"]["margin_percent"] == "80.00"
    assert second_sale["metrics"]["profit"] == 30000
    assert second_sale["metrics"]["margin_percent"] == "60.00"

    journal = client.get(
        "/api/operations",
        params={"date_from": "2026-12-08", "date_to": "2026-12-08"},
    ).json()
    assert [(item["kind"], item["id"]) for item in journal] == [
        ("purchase", first_purchase["id"]),
        ("purchase", second_purchase["id"]),
        ("sale", first_sale["id"]),
        ("sale", second_sale["id"]),
    ]


def test_concurrent_sales_for_last_unit_allow_only_one_success(
    client: TestClient, database_url: str
):
    payload = {
        "date": "2026-12-07",
        "product_id": 1,
        "marketplace": "ozon",
        "quantity": 1,
        "unit_price": 150000,
    }
    barrier = Barrier(2)

    def place_sale(test_client: TestClient):
        barrier.wait(timeout=10)
        return test_client.post("/api/sales", json=payload)

    with TestClient(create_app()) as second_client, ThreadPoolExecutor(
        max_workers=2
    ) as executor:
        futures = [
            executor.submit(place_sale, client),
            executor.submit(place_sale, second_client),
        ]
        responses = [future.result(timeout=20) for future in futures]

    assert sorted(response.status_code for response in responses) == [201, 409]
    conflict = next(
        response for response in responses if response.status_code == 409
    )
    assert conflict.json() == {
        "detail": "Недостаточно товара Товар А на 07.12. Доступно 0 шт., запрошено 1 шт.",
        "product_id": 1,
        "date": "2026-12-07",
        "available": 0,
        "requested": 1,
    }

    journal = client.get(
        "/api/operations",
        params={"date_from": "2026-12-07", "date_to": "2026-12-07"},
    ).json()
    sales_on_december_7 = [
        item for item in journal if item["kind"] == "sale" and item["product_id"] == 1
    ]
    assert len(sales_on_december_7) == 1

    inventory = client.get("/api/inventory", params={"date_to": "2026-12-07"}).json()
    assert [(item["product_id"], item["quantity"], item["value"]) for item in inventory] == [
        (2, 3, 180000)
    ]
