from collections import deque
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date


@dataclass(frozen=True)
class PurchaseEvent:
    id: int
    date: date
    quantity: int
    unit_cost: int


@dataclass(frozen=True)
class SaleEvent:
    id: int
    date: date
    quantity: int


@dataclass(frozen=True)
class Allocation:
    batch_id: int
    quantity: int
    unit_cost: int


class FIFOShortage(Exception):
    def __init__(self, sale_id: int, sale_date: date, available: int, requested: int):
        self.sale_id = sale_id
        self.date = sale_date
        self.available = available
        self.requested = requested
        super().__init__(
            f"Sale {sale_id} on {sale_date.isoformat()} needs {requested}, "
            f"only {available} available"
        )


def allocate_fifo(
    purchases: Iterable[PurchaseEvent], sales: Iterable[SaleEvent]
) -> dict[int, list[Allocation]]:
    """Allocate shared product stock to sales in business chronological order."""
    events: list[tuple[date, int, int, PurchaseEvent | SaleEvent]] = []
    for purchase in purchases:
        events.append((purchase.date, 0, purchase.id, purchase))
    for sale in sales:
        events.append((sale.date, 1, sale.id, sale))
    events.sort(key=lambda event: event[:3])

    batches: deque[tuple[PurchaseEvent, int]] = deque()
    allocations: dict[int, list[Allocation]] = {}

    for _, _, _, event in events:
        if isinstance(event, PurchaseEvent):
            batches.append((event, event.quantity))
            continue

        sale = event
        available = sum(remaining for _, remaining in batches)
        if available < sale.quantity:
            raise FIFOShortage(sale.id, sale.date, available, sale.quantity)

        needed = sale.quantity
        lines: list[Allocation] = []
        while needed:
            batch, remaining = batches.popleft()
            take = min(needed, remaining)
            lines.append(
                Allocation(
                    batch_id=batch.id,
                    quantity=take,
                    unit_cost=batch.unit_cost,
                )
            )
            needed -= take
            remaining -= take
            if remaining > 0:
                batches.appendleft((batch, remaining))
        allocations[sale.id] = lines

    return allocations
