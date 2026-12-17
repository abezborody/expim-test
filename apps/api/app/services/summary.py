from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

from sqlalchemy import text
from sqlalchemy.orm import Session

FINANCIAL_REPORT_SQL_PATH = (
    Path(__file__).resolve().parents[1] / "sql" / "financial_report.sql"
)


def _percent(numerator: int, denominator: int) -> str | None:
    if denominator == 0:
        return None
    value = (
        Decimal(numerator) * Decimal(100) / Decimal(denominator)
    ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    if value == 0:
        value = Decimal("0.00")
    return str(value)


def get_summary(
    session: Session, date_from: date | None, date_to: date | None
) -> dict:
    statement = text(FINANCIAL_REPORT_SQL_PATH.read_text(encoding="utf-8"))
    row = (
        session.execute(
            statement,
            {
                "date_from": date_from.isoformat() if date_from else None,
                "date_to": date_to.isoformat() if date_to else None,
            },
        )
        .mappings()
        .one()
    )

    revenue = row["revenue"]
    expense_total = row["expense_total"]
    profit = row["profit"]
    return {
        "sold_quantity": row["sold_quantity"],
        "revenue": revenue,
        "cost": row["cost"],
        "expenses": {
            "commission": row["commission"],
            "logistics": row["logistics"],
            "advertising": row["advertising"],
        },
        "expense_total": expense_total,
        "profit": profit,
        "margin_percent": _percent(profit, revenue),
        "stock_quantity": row["stock_quantity"],
        "stock_value": row["stock_value"],
        "expense_percent": _percent(expense_total, revenue),
    }
