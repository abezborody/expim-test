"""Reconcile every purchase with sale details and closing inventory via HTTP."""

from collections import Counter
from collections.abc import Callable


def assert_reconciliation(port: int, get: Callable[[int, str], object]) -> None:
    operations = get(port, "/api/operations")
    assert isinstance(operations, list)
    purchases = {op["id"]: op for op in operations if op["kind"] == "purchase"}
    balances = {key: batch["quantity"] for key, batch in purchases.items()}
    units = Counter()
    values = Counter()
    for batch in purchases.values():
        units[batch["product_id"]] += batch["quantity"]
        values[batch["product_id"]] += batch["quantity"] * batch["unit_cost"]

    def account(product: int, lines: list[dict], quantity: int, value: int) -> None:
        assert sum(line["quantity"] for line in lines) == quantity, lines
        assert sum(line["value"] for line in lines) == value, lines
        for line in lines:
            key = line["batch_id"]
            batch = purchases[key]
            assert batch["product_id"] == product, line
            assert line["date"] == batch["date"], line
            assert line["unit_cost"] == batch["unit_cost"], line
            assert line["quantity"] > 0, line
            assert line["value"] == line["quantity"] * line["unit_cost"], line
            balances[key] -= line["quantity"]
            assert balances[key] >= 0, (batch, line)
        units[product] -= quantity
        values[product] -= value

    for sale in operations:
        if sale["kind"] != "sale":
            continue
        detail = get(port, f"/api/sales/{sale['id']}")
        assert isinstance(detail, dict)
        assert sale.items() <= detail.items(), sale
        lines = detail["allocations"]
        assert all(line["date"] <= sale["date"] for line in lines), sale
        account(sale["product_id"], lines, sale["quantity"], detail["metrics"]["cost"])

    inventory = get(port, "/api/inventory")
    assert isinstance(inventory, list)
    for item in inventory:
        assert item["quantity"] > 0, item
        account(item["product_id"], item["batches"], item["quantity"], item["value"])

    assert not any(balances.values()), balances
    assert not any(units.values()), units
    assert not any(values.values()), values
