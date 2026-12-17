from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models import MarketplaceProduct, Product


def list_products(session: Session) -> list[dict]:
    products = session.scalars(
        select(Product)
        .options(
            selectinload(Product.cards).selectinload(MarketplaceProduct.marketplace)
        )
        .order_by(Product.id)
    ).all()
    return [
        {
            "id": product.id,
            "sku": product.sku,
            "name": product.name,
            "marketplaces": sorted(
                card.marketplace.code for card in product.cards
            ),
        }
        for product in products
    ]
