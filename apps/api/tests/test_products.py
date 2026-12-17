from fastapi.testclient import TestClient


def test_lists_demo_products_with_marketplace_cards(client: TestClient):
    response = client.get("/api/products")

    assert response.status_code == 200
    assert response.json() == [
        {
            "id": 1,
            "sku": "PRODUCT-A",
            "name": "Товар А",
            "marketplaces": ["ozon", "wb"],
        },
        {
            "id": 2,
            "sku": "PRODUCT-B",
            "name": "Товар Б",
            "marketplaces": ["ozon", "wb"],
        },
    ]
