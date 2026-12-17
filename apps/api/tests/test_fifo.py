from datetime import date

import pytest

from app.fifo import (
    Allocation,
    FIFOShortage,
    PurchaseEvent,
    SaleEvent,
    allocate_fifo,
)


def test_allocates_multiple_oldest_batches_across_sales():
    purchases = [
        PurchaseEvent(id=1, date=date(2026, 12, 1), quantity=1, unit_cost=80000),
        PurchaseEvent(id=2, date=date(2026, 12, 3), quantity=3, unit_cost=100000),
    ]
    sales = [
        SaleEvent(id=1, date=date(2026, 12, 5), quantity=2),
        SaleEvent(id=2, date=date(2026, 12, 6), quantity=1),
    ]

    allocations = allocate_fifo(purchases, sales)

    assert allocations == {
        1: [Allocation(batch_id=1, quantity=1, unit_cost=80000), Allocation(batch_id=2, quantity=1, unit_cost=100000)],
        2: [Allocation(batch_id=2, quantity=1, unit_cost=100000)],
    }
    for sale in sales:
        assert sum(line.quantity for line in allocations[sale.id]) == sale.quantity


def test_same_day_purchases_precede_sales_and_orders_by_id():
    purchases = [
        PurchaseEvent(id=7, date=date(2026, 12, 2), quantity=1, unit_cost=700),
        PurchaseEvent(id=3, date=date(2026, 12, 2), quantity=2, unit_cost=300),
    ]
    sales = [
        SaleEvent(id=5, date=date(2026, 12, 2), quantity=1),
        SaleEvent(id=2, date=date(2026, 12, 2), quantity=2),
    ]

    allocations = allocate_fifo(purchases, sales)

    assert allocations[2] == [Allocation(batch_id=3, quantity=2, unit_cost=300)]
    assert allocations[5] == [Allocation(batch_id=7, quantity=1, unit_cost=700)]


def test_future_purchase_cannot_cover_earlier_sale():
    purchases = [
        PurchaseEvent(id=1, date=date(2026, 12, 3), quantity=5, unit_cost=100),
    ]
    sales = [
        SaleEvent(id=1, date=date(2026, 12, 2), quantity=1),
    ]

    with pytest.raises(FIFOShortage) as error:
        allocate_fifo(purchases, sales)

    assert error.value.sale_id == 1
    assert error.value.date == date(2026, 12, 2)
    assert error.value.available == 0
    assert error.value.requested == 1


def test_shared_stock_spans_sales_in_chronological_order():
    purchases = [
        PurchaseEvent(id=1, date=date(2026, 12, 1), quantity=2, unit_cost=100),
        PurchaseEvent(id=2, date=date(2026, 12, 3), quantity=2, unit_cost=200),
    ]
    sales = [
        SaleEvent(id=2, date=date(2026, 12, 5), quantity=1),
        SaleEvent(id=1, date=date(2026, 12, 4), quantity=2),
    ]

    allocations = allocate_fifo(purchases, sales)

    assert allocations[1] == [
        Allocation(batch_id=1, quantity=2, unit_cost=100),
    ]
    assert allocations[2] == [
        Allocation(batch_id=2, quantity=1, unit_cost=200),
    ]


def test_shortage_reports_first_failing_sale_and_available_stock():
    purchases = [
        PurchaseEvent(id=1, date=date(2026, 12, 1), quantity=3, unit_cost=100),
    ]
    sales = [
        SaleEvent(id=1, date=date(2026, 12, 4), quantity=2),
        SaleEvent(id=2, date=date(2026, 12, 6), quantity=2),
        SaleEvent(id=3, date=date(2026, 12, 7), quantity=1),
    ]

    with pytest.raises(FIFOShortage) as error:
        allocate_fifo(purchases, sales)

    assert error.value.sale_id == 2
    assert error.value.date == date(2026, 12, 6)
    assert error.value.available == 1
    assert error.value.requested == 2
