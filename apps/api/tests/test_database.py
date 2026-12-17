from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError

from app.main import create_app
from app.models import (
    Marketplace,
    MarketplaceProduct,
    PurchaseBatch,
    Sale,
    SaleAllocation,
)
from app.services.operations import add_purchase


def test_sqlite_enables_foreign_keys_on_every_connection(client: TestClient):
    engine = client.app.state.engine

    with engine.connect() as first:
        assert first.execute(text("PRAGMA foreign_keys")).scalar_one() == 1
        with pytest.raises(IntegrityError):
            first.execute(
                text(
                    "INSERT INTO marketplace_products "
                    "(product_id, marketplace_id, external_sku) "
                    "VALUES (9999, 1, 'BROKEN-CARD')"
                )
            )
        first.rollback()

    with engine.connect() as second:
        assert second.execute(text("PRAGMA foreign_keys")).scalar_one() == 1


def test_demo_loads_allocations_matching_sales_and_batch_prices(client: TestClient):
    with client.app.state.session_factory() as session:
        sales = session.scalars(select(Sale).order_by(Sale.date, Sale.id)).all()
        batches = {
            batch.id: batch
            for batch in session.scalars(select(PurchaseBatch).order_by(PurchaseBatch.id)).all()
        }
        allocations = session.scalars(
            select(SaleAllocation).order_by(SaleAllocation.sale_id, SaleAllocation.id)
        ).all()

    assert [sale.date for sale in sales] == [
        date(2026, 12, 5),
        date(2026, 12, 6),
        date(2026, 12, 7),
    ]
    by_sale: dict[int, list[SaleAllocation]] = {}
    for allocation in allocations:
        assert allocation.unit_cost == batches[allocation.purchase_batch_id].unit_cost
        by_sale.setdefault(allocation.sale_id, []).append(allocation)

    for sale in sales:
        lines = by_sale[sale.id]
        assert sum(line.quantity for line in lines) == sale.quantity

    assert [
        [(line.purchase_batch_id, line.quantity, line.unit_cost) for line in by_sale[sale.id]]
        for sale in sales
    ] == [
        [(1, 1, 80000), (2, 1, 100000)],
        [(2, 1, 100000)],
        [(3, 2, 60000)],
    ]


def test_restart_preserves_additions_and_does_not_reload_demo(client: TestClient):
    with client.app.state.session_factory() as session, session.begin():
        add_purchase(
            session,
            product_id=1,
            date=date(2026, 12, 8),
            quantity=1,
            unit_cost=12345,
        )

    with TestClient(create_app()) as restarted:
        response = restarted.get("/api/inventory", params={"date_to": "2026-12-08"})
        assert response.status_code == 200
        items = response.json()
        assert [(item["product_id"], item["quantity"], item["value"]) for item in items] == [
            (1, 2, 112345),
            (2, 3, 180000),
        ]
        assert items[0]["batches"][-1]["unit_cost"] == 12345
        assert items[0]["batches"][-1]["quantity"] == 1

        products = restarted.get("/api/products").json()
        assert [product["sku"] for product in products] == ["PRODUCT-A", "PRODUCT-B"]


def test_catalog_cards_link_products_to_marketplaces(client: TestClient):
    with client.app.state.session_factory() as session:
        cards = session.scalars(
            select(MarketplaceProduct).order_by(MarketplaceProduct.id)
        ).all()
        assert [
            (card.product_id, card.marketplace.code, card.external_sku)
            for card in cards
        ] == [
            (1, "ozon", "OZ-A"),
            (1, "wb", "WB-A"),
            (2, "ozon", "OZ-B"),
            (2, "wb", "WB-B"),
        ]
        assert session.scalars(select(Marketplace).order_by(Marketplace.id)).all()


def test_backdated_purchase_recalculates_every_sale_of_product(client: TestClient):
    with client.app.state.session_factory() as session, session.begin():
        add_purchase(
            session,
            product_id=1,
            date=date(2026, 11, 30),
            quantity=1,
            unit_cost=50000,
        )

    with client.app.state.session_factory() as session:
        sales = session.scalars(select(Sale).order_by(Sale.date, Sale.id)).all()
        by_sale: dict[int, list[tuple[int, int, int]]] = {}
        for allocation in session.scalars(
            select(SaleAllocation).order_by(SaleAllocation.sale_id, SaleAllocation.id)
        ).all():
            by_sale.setdefault(allocation.sale_id, []).append(
                (allocation.purchase_batch_id, allocation.quantity, allocation.unit_cost)
            )
        assert [(sale.id, by_sale[sale.id]) for sale in sales] == [
            (1, [(4, 1, 50000), (1, 1, 80000)]),
            (2, [(2, 1, 100000)]),
            (3, [(3, 2, 60000)]),
        ]

    response = client.get("/api/inventory", params={"date_to": "2026-12-07"})
    product_a = response.json()[0]
    assert product_a["quantity"] == 2
    assert product_a["value"] == 200000
    assert product_a["batches"] == [
        {
            "batch_id": 2,
            "date": "2026-12-03",
            "quantity": 2,
            "unit_cost": 100000,
            "value": 200000,
        }
    ]
