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
