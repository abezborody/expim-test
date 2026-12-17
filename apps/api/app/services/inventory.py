from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import PurchaseBatch, Sale, SaleAllocation


def get_inventory(session: Session, date_to: date | None) -> list[dict]:
    allocated = (
        select(
            SaleAllocation.purchase_batch_id.label("batch_id"),
            func.sum(SaleAllocation.quantity).label("quantity"),
        )
        .join(Sale, Sale.id == SaleAllocation.sale_id)
        .group_by(SaleAllocation.purchase_batch_id)
    )
    if date_to is not None:
        allocated = allocated.where(Sale.date <= date_to)
    allocated_subquery = allocated.subquery()

    remaining = (
        PurchaseBatch.quantity
        - func.coalesce(allocated_subquery.c.quantity, 0)
    ).label("remaining")

    statement = (
        select(PurchaseBatch, remaining)
        .outerjoin(
            allocated_subquery,
            allocated_subquery.c.batch_id == PurchaseBatch.id,
        )
        .order_by(PurchaseBatch.product_id, PurchaseBatch.date, PurchaseBatch.id)
    )
    if date_to is not None:
        statement = statement.where(PurchaseBatch.date <= date_to)

    products: dict[int, dict] = {}
    for batch, remaining_quantity in session.execute(statement):
        if remaining_quantity <= 0:
            continue
        item = products.setdefault(
            batch.product_id,
            {
                "product_id": batch.product_id,
                "quantity": 0,
                "value": 0,
                "batches": [],
            },
        )
        line_value = remaining_quantity * batch.unit_cost
        item["quantity"] += remaining_quantity
        item["value"] += line_value
        item["batches"].append(
            {
                "batch_id": batch.id,
                "date": batch.date,
                "quantity": remaining_quantity,
                "unit_cost": batch.unit_cost,
                "value": line_value,
            }
        )

    result = []
    for item in products.values():
        average = (
            Decimal(item["value"]) / Decimal(item["quantity"])
        ).quantize(Decimal(1), rounding=ROUND_HALF_UP)
        result.append(
            {
                "product_id": item["product_id"],
                "quantity": item["quantity"],
                "value": item["value"],
                "average_unit_cost": int(average),
                "batches": item["batches"],
            }
        )
    return result
