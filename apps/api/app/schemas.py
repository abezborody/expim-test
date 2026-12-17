import re
from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, StrictInt

from app.limits import MAX_SAFE_INTEGER

Market = Literal["ozon", "wb"]
PERCENT_PATTERN = r"^-?[0-9]+\.[0-9]{2}$"
STRICT_DATE_PATTERN = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def parse_strict_date(value: object) -> date:
    if not isinstance(value, str) or not STRICT_DATE_PATTERN.fullmatch(value):
        raise ValueError("Date must be in YYYY-MM-DD format")
    try:
        return date.fromisoformat(value)
    except ValueError as error:
        raise ValueError("Date must be a valid YYYY-MM-DD date") from error


StrictDate = Annotated[date, BeforeValidator(parse_strict_date)]


class ProductOut(BaseModel):
    id: int = Field(ge=1, le=MAX_SAFE_INTEGER)
    sku: str
    name: str
    marketplaces: list[Market]


class BatchLine(BaseModel):
    batch_id: int = Field(ge=1, le=MAX_SAFE_INTEGER)
    date: date
    quantity: int = Field(ge=1, le=MAX_SAFE_INTEGER)
    unit_cost: int = Field(ge=0, le=MAX_SAFE_INTEGER)
    value: int = Field(ge=0, le=MAX_SAFE_INTEGER)


class InventoryItem(BaseModel):
    product_id: int = Field(ge=1, le=MAX_SAFE_INTEGER)
    quantity: int = Field(ge=1, le=MAX_SAFE_INTEGER)
    value: int = Field(ge=0, le=MAX_SAFE_INTEGER)
    average_unit_cost: int = Field(ge=0, le=MAX_SAFE_INTEGER)
    batches: list[BatchLine]


class Expenses(BaseModel):
    commission: int = Field(ge=0, le=MAX_SAFE_INTEGER)
    logistics: int = Field(ge=0, le=MAX_SAFE_INTEGER)
    advertising: int = Field(ge=0, le=MAX_SAFE_INTEGER)


class PurchaseInput(BaseModel):
    date: StrictDate
    product_id: StrictInt = Field(ge=1, le=MAX_SAFE_INTEGER)
    quantity: StrictInt = Field(ge=1, le=MAX_SAFE_INTEGER)
    unit_cost: StrictInt = Field(ge=0, le=MAX_SAFE_INTEGER)


class ExpenseInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    commission: StrictInt = Field(default=0, ge=0, le=MAX_SAFE_INTEGER)
    logistics: StrictInt = Field(default=0, ge=0, le=MAX_SAFE_INTEGER)
    advertising: StrictInt = Field(default=0, ge=0, le=MAX_SAFE_INTEGER)


class SaleInput(BaseModel):
    date: StrictDate
    product_id: StrictInt = Field(ge=1, le=MAX_SAFE_INTEGER)
    quantity: StrictInt = Field(ge=1, le=MAX_SAFE_INTEGER)
    marketplace: Market
    unit_price: StrictInt = Field(ge=0, le=MAX_SAFE_INTEGER)
    expenses: ExpenseInput = Field(default_factory=ExpenseInput)


class PurchaseOut(BaseModel):
    id: int = Field(ge=1, le=MAX_SAFE_INTEGER)
    kind: Literal["purchase"]
    date: date
    product_id: int = Field(ge=1, le=MAX_SAFE_INTEGER)
    quantity: int = Field(ge=1, le=MAX_SAFE_INTEGER)
    unit_cost: int = Field(ge=0, le=MAX_SAFE_INTEGER)


class SaleOut(BaseModel):
    id: int = Field(ge=1, le=MAX_SAFE_INTEGER)
    kind: Literal["sale"]
    date: date
    product_id: int = Field(ge=1, le=MAX_SAFE_INTEGER)
    marketplace: Market
    quantity: int = Field(ge=1, le=MAX_SAFE_INTEGER)
    unit_price: int = Field(ge=0, le=MAX_SAFE_INTEGER)
    expenses: Expenses


class Metrics(BaseModel):
    sold_quantity: int = Field(ge=0, le=MAX_SAFE_INTEGER)
    revenue: int = Field(ge=0, le=MAX_SAFE_INTEGER)
    cost: int = Field(ge=0, le=MAX_SAFE_INTEGER)
    expenses: Expenses
    expense_total: int = Field(ge=0, le=MAX_SAFE_INTEGER)
    profit: int = Field(ge=-MAX_SAFE_INTEGER, le=MAX_SAFE_INTEGER)
    margin_percent: str | None = Field(pattern=PERCENT_PATTERN)


class SaleDetailOut(SaleOut):
    metrics: Metrics
    allocations: list[BatchLine] = Field(min_length=1)


class SummaryOut(Metrics):
    stock_quantity: int = Field(ge=0, le=MAX_SAFE_INTEGER)
    stock_value: int = Field(ge=0, le=MAX_SAFE_INTEGER)
    expense_percent: str | None = Field(pattern=PERCENT_PATTERN)


class BreakdownGroup(BaseModel):
    key: int | Market
    name: str
    metrics: Metrics
    sale_ids: list[int] = Field(min_length=1)
