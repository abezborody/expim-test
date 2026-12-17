from collections.abc import Mapping
from datetime import date

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.fifo import (
    Allocation,
    FIFOShortage,
    PurchaseEvent,
    SaleEvent,
    allocate_fifo,
)
from app.models import (
    Expense,
    Marketplace,
    MarketplaceProduct,
    Product,
    PurchaseBatch,
    Sale,
    SaleAllocation,
)

EXPENSE_CATEGORIES = ("commission", "logistics", "advertising")


class ShortageError(Exception):
    def __init__(
        self,
        product_id: int,
        product_name: str,
        sale_id: int,
        sale_date: date,
        available: int,
        requested: int,
    ):
        self.product_id = product_id
        self.product_name = product_name
        self.sale_id = sale_id
        self.date = sale_date
        self.available = available
        self.requested = requested
        self.detail = (
            f"Недостаточно товара {product_name} на {sale_date:%d.%m}. "
            f"Доступно {available} шт., запрошено {requested} шт."
        )
        super().__init__(self.detail)


def _require_product(session: Session, product_id: int) -> Product:
    product = session.get(Product, product_id)
    if product is None:
        raise LookupError(f"Product {product_id} not found")
    return product


def _require_card(
    session: Session, product_id: int, marketplace: str
) -> MarketplaceProduct:
    card = session.scalar(
        select(MarketplaceProduct)
        .join(Marketplace)
        .where(
            MarketplaceProduct.product_id == product_id,
            Marketplace.code == marketplace,
        )
    )
    if card is None:
        raise LookupError(
            f"Marketplace card for product {product_id} on {marketplace} not found"
        )
    return card


def recalculate_product(session: Session, product_id: int) -> None:
    product = _require_product(session, product_id)
    batches = session.scalars(
        select(PurchaseBatch)
        .where(PurchaseBatch.product_id == product_id)
        .order_by(PurchaseBatch.date, PurchaseBatch.id)
    ).all()
    sales = session.scalars(
        select(Sale)
        .join(MarketplaceProduct)
        .where(MarketplaceProduct.product_id == product_id)
        .order_by(Sale.date, Sale.id)
    ).all()

    try:
        plans = allocate_fifo(
            [
                PurchaseEvent(
                    id=batch.id,
                    date=batch.date,
                    quantity=batch.quantity,
                    unit_cost=batch.unit_cost,
                )
                for batch in batches
            ],
            [
                SaleEvent(id=sale.id, date=sale.date, quantity=sale.quantity)
                for sale in sales
            ],
        )
    except FIFOShortage as shortage:
        raise ShortageError(
            product_id=product.id,
            product_name=product.name,
            sale_id=shortage.sale_id,
            sale_date=shortage.date,
            available=shortage.available,
            requested=shortage.requested,
        ) from shortage

    sale_ids = [sale.id for sale in sales]
    if sale_ids:
        session.execute(
            delete(SaleAllocation).where(SaleAllocation.sale_id.in_(sale_ids))
        )
        session.flush()

    for sale in sales:
        _add_allocations(session, sale.id, plans.get(sale.id, []))
    session.flush()


def _add_allocations(
    session: Session, sale_id: int, lines: list[Allocation]
) -> None:
    for line in lines:
        session.add(
            SaleAllocation(
                sale_id=sale_id,
                purchase_batch_id=line.batch_id,
                quantity=line.quantity,
                unit_cost=line.unit_cost,
            )
        )


def add_purchase(
    session: Session,
    *,
    product_id: int,
    date: date,
    quantity: int,
    unit_cost: int,
) -> PurchaseBatch:
    _require_product(session, product_id)
    if quantity <= 0:
        raise ValueError("quantity must be positive")
    if unit_cost < 0:
        raise ValueError("unit_cost must be nonnegative")
    batch = PurchaseBatch(
        product_id=product_id,
        date=date,
        quantity=quantity,
        unit_cost=unit_cost,
    )
    session.add(batch)
    session.flush()
    recalculate_product(session, product_id)
    return batch


def add_sale(
    session: Session,
    *,
    product_id: int,
    marketplace: str,
    date: date,
    quantity: int,
    unit_price: int,
    expenses: Mapping[str, int] | None = None,
) -> Sale:
    _require_product(session, product_id)
    card = _require_card(session, product_id, marketplace)
    if quantity <= 0:
        raise ValueError("quantity must be positive")
    if unit_price < 0:
        raise ValueError("unit_price must be nonnegative")

    expense_values: dict[str, int] = {}
    for category in EXPENSE_CATEGORIES:
        amount = 0 if expenses is None else expenses.get(category, 0)
        if amount < 0:
            raise ValueError(f"{category} expense must be nonnegative")
        expense_values[category] = amount

    sale = Sale(
        marketplace_product_id=card.id,
        date=date,
        quantity=quantity,
        unit_price=unit_price,
    )
    session.add(sale)
    session.flush()
    for category in EXPENSE_CATEGORIES:
        session.add(
            Expense(
                sale_id=sale.id,
                category=category,
                amount=expense_values[category],
            )
        )
    session.flush()
    recalculate_product(session, product_id)
    return sale
