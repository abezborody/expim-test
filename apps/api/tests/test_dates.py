import pytest
from fastapi.testclient import TestClient

INVALID_WRITE_DATES = [0, "0", "20261201", "2026-12-01T00:00:00", "2026-12-01 "]


@pytest.mark.parametrize("invalid_date", INVALID_WRITE_DATES)
def test_purchase_rejects_non_iso_date_inputs(
    client: TestClient, invalid_date: object
):
    before = client.get("/api/operations").json()
    response = client.post(
        "/api/purchases",
        json={
            "date": invalid_date,
            "product_id": 1,
            "quantity": 1,
            "unit_cost": 100,
        },
    )
    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["body", "date"]
    assert client.get("/api/operations").json() == before


@pytest.mark.parametrize("invalid_date", INVALID_WRITE_DATES)
def test_sale_rejects_non_iso_date_inputs(
    client: TestClient, invalid_date: object
):
    before = client.get("/api/operations").json()
    response = client.post(
        "/api/sales",
        json={
            "date": invalid_date,
            "product_id": 2,
            "marketplace": "wb",
            "quantity": 1,
            "unit_price": 100,
        },
    )
    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["body", "date"]
    assert client.get("/api/operations").json() == before


INVALID_QUERY_DATES = ["0", "20261201", "2026-12-01T00:00:00", "2026-12-01T12:00:00"]


@pytest.mark.parametrize(
    ("path", "param"),
    [
        ("/api/analytics/summary", "date_from"),
        ("/api/analytics/summary", "date_to"),
        ("/api/analytics/breakdown", "date_from"),
        ("/api/analytics/breakdown", "date_to"),
        ("/api/operations", "date_from"),
        ("/api/operations", "date_to"),
        ("/api/inventory", "date_to"),
    ],
)
@pytest.mark.parametrize("invalid_date", INVALID_QUERY_DATES)
def test_query_bounds_reject_timestamps_and_numeric_zero(
    client: TestClient, path: str, param: str, invalid_date: str
):
    response = client.get(path, params={param: invalid_date})
    assert response.status_code == 422
    detail = response.json()["detail"]
    assert detail[0]["loc"] == ["query", param]
