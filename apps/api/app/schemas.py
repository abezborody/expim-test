from datetime import date
from typing import Literal

from pydantic import BaseModel, Field

Market = Literal["ozon", "wb"]


class ProductOut(BaseModel):
    id: int = Field(ge=1)
    sku: str
    name: str
    marketplaces: list[Market]


class BatchLine(BaseModel):
    batch_id: int = Field(ge=1)
    date: date
    quantity: int = Field(ge=1)
    unit_cost: int = Field(ge=0)
    value: int = Field(ge=0)


class InventoryItem(BaseModel):
    product_id: int = Field(ge=1)
    quantity: int = Field(ge=1)
    value: int = Field(ge=0)
    average_unit_cost: int = Field(ge=0)
    batches: list[BatchLine]


class ExpenseBreakdown(BaseModel):
    commission: int = Field(ge=0)
    logistics: int = Field(ge=0)
    advertising: int = Field(ge=0)


class SummaryOut(BaseModel):
    sold_quantity: int = Field(ge=0)
    revenue: int = Field(ge=0)
    cost: int = Field(ge=0)
    expenses: ExpenseBreakdown
    expense_total: int = Field(ge=0)
    profit: int
    margin_percent: str | None
    stock_quantity: int = Field(ge=0)
    stock_value: int = Field(ge=0)
    expense_percent: str | None
