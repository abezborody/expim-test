from collections.abc import Mapping
from datetime import date

from sqlalchemy import delete, select
from sqlalchemy.orm import Session, selectinload

from app.fifo import (
    Allocation,
    FIFOShortage,
    PurchaseEvent,
    SaleEvent,
    allocate_fifo,
)
from app.limits import MAX_SAFE_INTEGER
from app.models import (
    Expense,
    Marketplace,
    MarketplaceProduct,
    Product,
    PurchaseBatch,
    Sale,
    SaleAllocation,
)
from app.services.summary import percent

EXPENSE_CATEGORIES = ("commission", "logistics", "advertising")


class OperationValidationError(Exception):
    def __init__(self, loc: list[str], message: str):
        self.loc = loc
        self.message = message
        self.error_type = "safe_integer_limit"
        super().__init__(message)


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


def _existing_totals(session: Session) -> dict[str, int]:
    purchase_cost = 0
    purchase_quantity = 0
    for quantity, unit_cost in session.execute(
        select(PurchaseBatch.quantity, PurchaseBatch.unit_cost)
    ):
        purchase_cost += quantity * unit_cost
        purchase_quantity += quantity

    revenue = 0
    sale_quantity = 0
    for quantity, unit_price in session.execute(
        select(Sale.quantity, Sale.unit_price)
    ):
        revenue += quantity * unit_price
        sale_quantity += quantity

    expenses = 0
    for amount in session.scalars(select(Expense.amount)):
        expenses += amount

    return {
        "purchase_cost": purchase_cost,
        "purchase_quantity": purchase_quantity,
        "revenue": revenue,
        "sale_quantity": sale_quantity,
        "expenses": expenses,
    }


def _require_safe(value: int, loc: list[str], message: str) -> None:
    if value < -MAX_SAFE_INTEGER or value > MAX_SAFE_INTEGER:
        raise OperationValidationError(loc, message)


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
    if product_id > MAX_SAFE_INTEGER:
        raise OperationValidationError(
            ["body", "product_id"], "product_id exceeds safe integer limit"
        )
    if quantity > MAX_SAFE_INTEGER:
        raise OperationValidationError(
            ["body", "quantity"], "quantity exceeds safe integer limit"
        )
    if unit_cost > MAX_SAFE_INTEGER:
        raise OperationValidationError(
            ["body", "unit_cost"], "unit_cost exceeds safe integer limit"
        )
    totals = _existing_totals(session)
    _require_safe(
        totals["purchase_quantity"] + quantity,
        ["body", "quantity"],
        "Cumulative purchase quantity exceeds safe integer limit",
    )
    purchase_cost = quantity * unit_cost
    _require_safe(
        totals["purchase_cost"] + purchase_cost,
        ["body", "unit_cost"],
        "Cumulative purchase cost exceeds safe integer limit",
    )
    _require_safe(
        totals["purchase_cost"] + purchase_cost + totals["expenses"],
        ["body", "unit_cost"],
        "Combined purchase cost and expenses exceed safe integer limit",
    )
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

    if product_id > MAX_SAFE_INTEGER:
        raise OperationValidationError(
            ["body", "product_id"], "product_id exceeds safe integer limit"
        )
    if quantity > MAX_SAFE_INTEGER:
        raise OperationValidationError(
            ["body", "quantity"], "quantity exceeds safe integer limit"
        )
    if unit_price > MAX_SAFE_INTEGER:
        raise OperationValidationError(
            ["body", "unit_price"], "unit_price exceeds safe integer limit"
        )
    for category in EXPENSE_CATEGORIES:
        if expense_values[category] > MAX_SAFE_INTEGER:
            raise OperationValidationError(
                ["body", "expenses", category],
                f"{category} expense exceeds safe integer limit",
            )

    totals = _existing_totals(session)
    _require_safe(
        totals["sale_quantity"] + quantity,
        ["body", "quantity"],
        "Cumulative sale quantity exceeds safe integer limit",
    )
    revenue = quantity * unit_price
    _require_safe(
        totals["revenue"] + revenue,
        ["body", "unit_price"],
        "Cumulative revenue exceeds safe integer limit",
    )
    combined = totals["purchase_cost"] + totals["expenses"]
    for category in EXPENSE_CATEGORIES:
        combined += expense_values[category]
        _require_safe(
            combined,
            ["body", "expenses", category],
            "Combined cost and expenses exceed safe integer limit",
        )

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


def _expenses_by_sale(
    session: Session, sale_ids: list[int]
) -> dict[int, dict[str, int]]:
    result = {
        sale_id: {category: 0 for category in EXPENSE_CATEGORIES}
        for sale_id in sale_ids
    }
    if not sale_ids:
        return result
    expenses = session.scalars(
        select(Expense).where(Expense.sale_id.in_(sale_ids))
    ).all()
    for expense in expenses:
        result[expense.sale_id][expense.category] = expense.amount
    return result


def list_operations(
    session: Session, date_from: date | None, date_to: date | None
) -> list[dict]:
    purchases_statement = select(PurchaseBatch)
    if date_from is not None:
        purchases_statement = purchases_statement.where(
            PurchaseBatch.date >= date_from
        )
    if date_to is not None:
        purchases_statement = purchases_statement.where(PurchaseBatch.date <= date_to)
    purchases = session.scalars(
        purchases_statement.order_by(PurchaseBatch.date, PurchaseBatch.id)
    ).all()

    sales_statement = select(Sale).options(
        selectinload(Sale.marketplace_product).selectinload(
            MarketplaceProduct.marketplace
        )
    )
    if date_from is not None:
        sales_statement = sales_statement.where(Sale.date >= date_from)
    if date_to is not None:
        sales_statement = sales_statement.where(Sale.date <= date_to)
    sales = session.scalars(sales_statement.order_by(Sale.date, Sale.id)).all()
    expenses = _expenses_by_sale(session, [sale.id for sale in sales])

    operations: list[dict] = []
    for batch in purchases:
        operations.append(
            {
                "id": batch.id,
                "kind": "purchase",
                "date": batch.date,
                "product_id": batch.product_id,
                "quantity": batch.quantity,
                "unit_cost": batch.unit_cost,
            }
        )
    for sale in sales:
        card = sale.marketplace_product
        operations.append(
            {
                "id": sale.id,
                "kind": "sale",
                "date": sale.date,
                "product_id": card.product_id,
                "marketplace": card.marketplace.code,
                "quantity": sale.quantity,
                "unit_price": sale.unit_price,
                "expenses": expenses[sale.id],
            }
        )

    operations.sort(
        key=lambda operation: (
            operation["date"],
            0 if operation["kind"] == "purchase" else 1,
            operation["id"],
        )
    )
    return operations


def get_sale(session: Session, sale_id: int) -> dict:
    sale = session.scalar(
        select(Sale)
        .options(
            selectinload(Sale.marketplace_product).selectinload(
                MarketplaceProduct.marketplace
            ),
            selectinload(Sale.expenses),
            selectinload(Sale.allocations).selectinload(
                SaleAllocation.purchase_batch
            ),
        )
        .where(Sale.id == sale_id)
    )
    if sale is None:
        raise LookupError(f"Sale {sale_id} not found")

    expenses = {category: 0 for category in EXPENSE_CATEGORIES}
    for expense in sale.expenses:
        expenses[expense.category] = expense.amount

    allocation_lines = [
        {
            "batch_id": allocation.purchase_batch_id,
            "date": allocation.purchase_batch.date,
            "quantity": allocation.quantity,
            "unit_cost": allocation.unit_cost,
            "value": allocation.quantity * allocation.unit_cost,
        }
        for allocation in sorted(
            sale.allocations,
            key=lambda line: (line.purchase_batch.date, line.purchase_batch_id),
        )
    ]
    cost = sum(line["value"] for line in allocation_lines)
    revenue = sale.quantity * sale.unit_price
    expense_total = sum(expenses.values())
    profit = revenue - cost - expense_total
    margin_percent = percent(profit, revenue)
    card = sale.marketplace_product
    return {
        "id": sale.id,
        "kind": "sale",
        "date": sale.date,
        "product_id": card.product_id,
        "marketplace": card.marketplace.code,
        "quantity": sale.quantity,
        "unit_price": sale.unit_price,
        "expenses": expenses,
        "metrics": {
            "sold_quantity": sale.quantity,
            "revenue": revenue,
            "cost": cost,
            "expenses": expenses,
            "expense_total": expense_total,
            "profit": profit,
            "margin_percent": margin_percent,
        },
        "allocations": allocation_lines,
    }
