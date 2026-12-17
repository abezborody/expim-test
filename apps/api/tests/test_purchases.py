from fastapi.testclient import TestClient

from app.main import create_app


def test_add_purchase_returns_201_and_recalculates_history(client: TestClient):
    response = client.post(
        "/api/purchases",
        json={
            "date": "2026-11-30",
            "product_id": 1,
            "quantity": 1,
            "unit_cost": 50000,
        },
    )

    assert response.status_code == 201
    assert response.json() == {
        "id": 4,
        "kind": "purchase",
        "date": "2026-11-30",
        "product_id": 1,
        "quantity": 1,
        "unit_cost": 50000,
    }

    sale = client.get("/api/sales/1").json()
    assert [
        (line["batch_id"], line["quantity"], line["unit_cost"])
        for line in sale["allocations"]
    ] == [(4, 1, 50000), (1, 1, 80000)]
    assert sale["metrics"]["cost"] == 130000
    assert sale["metrics"]["profit"] == 115000

    summary = client.get(
        "/api/analytics/summary",
        params={"date_from": "2026-12-01", "date_to": "2026-12-07"},
    ).json()
    assert summary["cost"] == 350000
    assert summary["profit"] == 211000
    assert summary["stock_quantity"] == 5
    assert summary["stock_value"] == 380000

    inventory = client.get(
        "/api/inventory", params={"date_to": "2026-12-07"}
    ).json()
    assert inventory[0]["quantity"] == 2
    assert inventory[0]["value"] == 200000


def test_added_purchase_persists_once_in_journal_after_restart(client: TestClient):
    created = client.post(
        "/api/purchases",
        json={
            "date": "2026-11-30",
            "product_id": 1,
            "quantity": 1,
            "unit_cost": 50000,
        },
    )
    assert created.status_code == 201
    purchase_id = created.json()["id"]

    with TestClient(create_app()) as restarted:
        journal = restarted.get("/api/operations").json()
        purchases = [
            item
            for item in journal
            if item["kind"] == "purchase" and item["id"] == purchase_id
        ]
        assert len(purchases) == 1
        assert purchases[0] == {
            "id": purchase_id,
            "kind": "purchase",
            "date": "2026-11-30",
            "product_id": 1,
            "quantity": 1,
            "unit_cost": 50000,
        }

        november = restarted.get(
            "/api/operations",
            params={"date_from": "2026-11-30", "date_to": "2026-11-30"},
        ).json()
        assert november == [purchases[0]]

        inventory = restarted.get(
            "/api/inventory", params={"date_to": "2026-12-07"}
        ).json()
        assert [(item["product_id"], item["quantity"], item["value"]) for item in inventory] == [
            (1, 2, 200000),
            (2, 3, 180000),
        ]


def test_add_purchase_returns_404_for_unknown_product_without_writing(
    client: TestClient,
):
    response = client.post(
        "/api/purchases",
        json={
            "date": "2026-12-08",
            "product_id": 999,
            "quantity": 1,
            "unit_cost": 1000,
        },
    )

    assert response.status_code == 404
    body = response.json()
    assert set(body) == {"detail"}
    assert isinstance(body["detail"], str)
    assert len(client.get("/api/operations").json()) == 6


def test_add_purchase_rejects_invalid_fields_without_writing(client: TestClient):
    invalid_payloads = [
        ({"date": "2026-12-08", "product_id": 1, "quantity": 0, "unit_cost": 100}, "quantity"),
        ({"date": "2026-12-08", "product_id": 1, "quantity": -1, "unit_cost": 100}, "quantity"),
        ({"date": "2026-12-08", "product_id": 1, "quantity": 1.5, "unit_cost": 100}, "quantity"),
        ({"date": "2026-12-08", "product_id": 0, "quantity": 1, "unit_cost": 100}, "product_id"),
        ({"date": "2026-12-08", "product_id": 1, "quantity": 1, "unit_cost": -1}, "unit_cost"),
        ({"date": "not-a-date", "product_id": 1, "quantity": 1, "unit_cost": 100}, "date"),
        ({"product_id": 1, "quantity": 1, "unit_cost": 100}, "date"),
        ({"date": "2026-12-08", "product_id": 1, "quantity": 1}, "unit_cost"),
    ]

    for payload, field in invalid_payloads:
        response = client.post("/api/purchases", json=payload)
        assert response.status_code == 422, payload
        detail = response.json()["detail"]
        assert isinstance(detail, list) and detail
        assert detail[0]["loc"] == ["body", field]
        assert {"loc", "msg", "type"} <= detail[0].keys()

    assert len(client.get("/api/operations").json()) == 6


def test_add_purchase_keeps_exact_kopeck_amounts(client: TestClient):
    response = client.post(
        "/api/purchases",
        json={
            "date": "2026-12-08",
            "product_id": 2,
            "quantity": 2,
            "unit_cost": 1205,
        },
    )

    assert response.status_code == 201
    assert response.json()["unit_cost"] == 1205

    inventory = client.get(
        "/api/inventory", params={"date_to": "2026-12-08"}
    ).json()
    assert inventory[1]["quantity"] == 5
    assert inventory[1]["value"] == 182410
