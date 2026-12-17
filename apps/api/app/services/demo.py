import json
from datetime import date
from pathlib import Path

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.models import (
    Expense,
    Marketplace,
    MarketplaceProduct,
    Product,
    PurchaseBatch,
    Sale,
    SaleAllocation,
)
from app.services.operations import add_purchase, add_sale

DEMO_FIXTURE_PATH = (
    Path(__file__).resolve().parents[4] / "docs" / "fixtures" / "demo.json"
)
MARKETPLACE_NAMES = {"ozon": "Ozon", "wb": "Wildberries"}


def _external_sku(sku: str, marketplace: str) -> str:
    prefix = "OZ" if marketplace == "ozon" else "WB"
    suffix = sku.removeprefix("PRODUCT-")
    return f"{prefix}-{suffix}"


def load_demo_fixture(session: Session, fixture_path: Path | None = None) -> None:
    path = fixture_path or DEMO_FIXTURE_PATH
    data = json.loads(path.read_text(encoding="utf-8"))

    marketplaces: dict[str, Marketplace] = {}
    for code, name in MARKETPLACE_NAMES.items():
        marketplace = session.scalar(select(Marketplace).where(Marketplace.code == code))
        if marketplace is None:
            marketplace = Marketplace(code=code, name=name)
            session.add(marketplace)
        marketplaces[code] = marketplace
    session.flush()

    for item in data["products"]:
        product = Product(id=item["id"], sku=item["sku"], name=item["name"])
        session.add(product)
        session.flush()
        for code in item["marketplaces"]:
            session.add(
                MarketplaceProduct(
                    product_id=product.id,
                    marketplace_id=marketplaces[code].id,
                    external_sku=_external_sku(item["sku"], code),
                )
            )
    session.flush()

    for purchase in data["purchases"]:
        add_purchase(
            session,
            product_id=purchase["product_id"],
            date=date.fromisoformat(purchase["date"]),
            quantity=purchase["quantity"],
            unit_cost=purchase["unit_cost"],
        )

    for sale in data["sales"]:
        add_sale(
            session,
            product_id=sale["product_id"],
            marketplace=sale["marketplace"],
            date=date.fromisoformat(sale["date"]),
            quantity=sale["quantity"],
            unit_price=sale["unit_price"],
            expenses=sale.get("expenses"),
        )


def load_demo_if_empty(session: Session, fixture_path: Path | None = None) -> None:
    product_count = session.scalar(select(func.count(Product.id))) or 0
    if product_count == 0:
        load_demo_fixture(session, fixture_path)


def reset_demo(session: Session, fixture_path: Path | None = None) -> None:
    for model in (
        SaleAllocation,
        Expense,
        Sale,
        PurchaseBatch,
        MarketplaceProduct,
        Product,
        Marketplace,
    ):
        session.execute(delete(model))
    session.flush()
    load_demo_fixture(session, fixture_path)
