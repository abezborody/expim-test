from datetime import date
from pathlib import Path
from typing import Literal

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.services.summary import percent

BREAKDOWN_REPORT_SQL_PATH = (
    Path(__file__).resolve().parents[1] / "sql" / "breakdown_report.sql"
)


def get_breakdown(
    session: Session,
    date_from: date | None,
    date_to: date | None,
    group_by: Literal["product", "marketplace"] = "product",
) -> list[dict]:
    rows = (
        session.execute(
            text(BREAKDOWN_REPORT_SQL_PATH.read_text(encoding="utf-8")),
            {
                "date_from": date_from.isoformat() if date_from else None,
                "date_to": date_to.isoformat() if date_to else None,
            },
        )
        .mappings()
        .all()
    )

    groups: dict[int | str, dict] = {}
    for row in rows:
        if group_by == "product":
            key = row["product_id"]
            name = row["product_name"]
        else:
            key = row["marketplace_code"]
            name = row["marketplace_name"]
        group = groups.setdefault(
            key,
            {
                "key": key,
                "name": name,
                "sold_quantity": 0,
                "revenue": 0,
                "cost": 0,
                "commission": 0,
                "logistics": 0,
                "advertising": 0,
                "sale_ids": [],
            },
        )
        group["sold_quantity"] += row["sold_quantity"]
        group["revenue"] += row["revenue"]
        group["cost"] += row["cost"]
        group["commission"] += row["commission"]
        group["logistics"] += row["logistics"]
        group["advertising"] += row["advertising"]
        group["sale_ids"].append(row["sale_id"])

    result = []
    for group in sorted(groups.values(), key=lambda item: item["key"]):
        revenue = group["revenue"]
        expense_total = (
            group["commission"] + group["logistics"] + group["advertising"]
        )
        profit = revenue - group["cost"] - expense_total
        result.append(
            {
                "key": group["key"],
                "name": group["name"],
                "metrics": {
                    "sold_quantity": group["sold_quantity"],
                    "revenue": revenue,
                    "cost": group["cost"],
                    "expenses": {
                        "commission": group["commission"],
                        "logistics": group["logistics"],
                        "advertising": group["advertising"],
                    },
                    "expense_total": expense_total,
                    "profit": profit,
                    "margin_percent": percent(profit, revenue),
                },
                "sale_ids": group["sale_ids"],
            }
        )
    return result
