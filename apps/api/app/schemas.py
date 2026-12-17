from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StrictInt

Market = Literal["ozon", "wb"]
PERCENT_PATTERN = r"^-?[0-9]+\.[0-9]{2}$"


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


class Expenses(BaseModel):
    commission: int = Field(ge=0)
    logistics: int = Field(ge=0)
    advertising: int = Field(ge=0)


class PurchaseInput(BaseModel):
    date: date
    product_id: StrictInt = Field(ge=1)
    quantity: StrictInt = Field(ge=1)
    unit_cost: StrictInt = Field(ge=0)


class ExpenseInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    commission: StrictInt = Field(default=0, ge=0)
    logistics: StrictInt = Field(default=0, ge=0)
    advertising: StrictInt = Field(default=0, ge=0)


class SaleInput(BaseModel):
    date: date
    product_id: StrictInt = Field(ge=1)
    quantity: StrictInt = Field(ge=1)
    marketplace: Market
    unit_price: StrictInt = Field(ge=0)
    expenses: ExpenseInput = Field(default_factory=ExpenseInput)


class PurchaseOut(BaseModel):
    id: int = Field(ge=1)
    kind: Literal["purchase"]
    date: date
    product_id: int = Field(ge=1)
    quantity: int = Field(ge=1)
    unit_cost: int = Field(ge=0)


class SaleOut(BaseModel):
    id: int = Field(ge=1)
    kind: Literal["sale"]
    date: date
    product_id: int = Field(ge=1)
    marketplace: Market
    quantity: int = Field(ge=1)
    unit_price: int = Field(ge=0)
    expenses: Expenses


class Metrics(BaseModel):
    sold_quantity: int = Field(ge=0)
    revenue: int = Field(ge=0)
    cost: int = Field(ge=0)
    expenses: Expenses
    expense_total: int = Field(ge=0)
    profit: int
    margin_percent: str | None = Field(pattern=PERCENT_PATTERN)


class SaleDetailOut(SaleOut):
    metrics: Metrics
    allocations: list[BatchLine] = Field(min_length=1)


class SummaryOut(Metrics):
    stock_quantity: int = Field(ge=0)
    stock_value: int = Field(ge=0)
    expense_percent: str | None = Field(pattern=PERCENT_PATTERN)


class BreakdownGroup(BaseModel):
    key: int | Market
    name: str
    metrics: Metrics
    sale_ids: list[int] = Field(min_length=1)
