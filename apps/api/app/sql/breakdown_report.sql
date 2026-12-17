WITH sale_cost AS (
    SELECT
        sa.sale_id AS sale_id,
        SUM(sa.quantity * sa.unit_cost) AS cost
    FROM sale_allocations AS sa
    GROUP BY sa.sale_id
),
sale_expenses AS (
    SELECT
        e.sale_id AS sale_id,
        SUM(CASE WHEN e.category = 'commission' THEN e.amount ELSE 0 END) AS commission,
        SUM(CASE WHEN e.category = 'logistics' THEN e.amount ELSE 0 END) AS logistics,
        SUM(CASE WHEN e.category = 'advertising' THEN e.amount ELSE 0 END) AS advertising
    FROM expenses AS e
    GROUP BY e.sale_id
),
period_sales AS (
    SELECT
        s.id AS sale_id,
        s.quantity AS quantity,
        s.quantity * s.unit_price AS revenue,
        p.id AS product_id,
        p.name AS product_name,
        m.code AS marketplace_code,
        m.name AS marketplace_name
    FROM sales AS s
    JOIN marketplace_products AS mp ON mp.id = s.marketplace_product_id
    JOIN products AS p ON p.id = mp.product_id
    JOIN marketplaces AS m ON m.id = mp.marketplace_id
    WHERE (:date_from IS NULL OR s.date >= :date_from)
      AND (:date_to IS NULL OR s.date <= :date_to)
)
SELECT
    ps.sale_id AS sale_id,
    ps.product_id AS product_id,
    ps.product_name AS product_name,
    ps.marketplace_code AS marketplace_code,
    ps.marketplace_name AS marketplace_name,
    ps.quantity AS sold_quantity,
    ps.revenue AS revenue,
    COALESCE(sc.cost, 0) AS cost,
    COALESCE(se.commission, 0) AS commission,
    COALESCE(se.logistics, 0) AS logistics,
    COALESCE(se.advertising, 0) AS advertising
FROM period_sales AS ps
LEFT JOIN sale_cost AS sc ON sc.sale_id = ps.sale_id
LEFT JOIN sale_expenses AS se ON se.sale_id = ps.sale_id
ORDER BY ps.sale_id
