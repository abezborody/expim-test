WITH period_sales AS (
    SELECT
        s.id AS sale_id,
        s.quantity AS quantity,
        s.quantity * s.unit_price AS revenue
    FROM sales AS s
    WHERE (:date_from IS NULL OR s.date >= :date_from)
      AND (:date_to IS NULL OR s.date <= :date_to)
),
sale_cost AS (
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
sales_report AS (
    SELECT
        ps.sale_id AS sale_id,
        ps.quantity AS quantity,
        ps.revenue AS revenue,
        COALESCE(sc.cost, 0) AS cost,
        COALESCE(se.commission, 0) AS commission,
        COALESCE(se.logistics, 0) AS logistics,
        COALESCE(se.advertising, 0) AS advertising
    FROM period_sales AS ps
    LEFT JOIN sale_cost AS sc ON sc.sale_id = ps.sale_id
    LEFT JOIN sale_expenses AS se ON se.sale_id = ps.sale_id
),
totals AS (
    SELECT
        COALESCE(SUM(quantity), 0) AS sold_quantity,
        COALESCE(SUM(revenue), 0) AS revenue,
        COALESCE(SUM(cost), 0) AS cost,
        COALESCE(SUM(commission), 0) AS commission,
        COALESCE(SUM(logistics), 0) AS logistics,
        COALESCE(SUM(advertising), 0) AS advertising
    FROM sales_report
),
purchases_to_date AS (
    SELECT
        COALESCE(SUM(quantity), 0) AS quantity,
        COALESCE(SUM(quantity * unit_cost), 0) AS value
    FROM purchase_batches
    WHERE :date_to IS NULL OR date <= :date_to
),
allocations_to_date AS (
    SELECT
        COALESCE(SUM(sa.quantity), 0) AS quantity,
        COALESCE(SUM(sa.quantity * sa.unit_cost), 0) AS value
    FROM sale_allocations AS sa
    JOIN sales AS s ON s.id = sa.sale_id
    WHERE :date_to IS NULL OR s.date <= :date_to
)
SELECT
    totals.sold_quantity AS sold_quantity,
    totals.revenue AS revenue,
    totals.cost AS cost,
    totals.commission AS commission,
    totals.logistics AS logistics,
    totals.advertising AS advertising,
    totals.commission + totals.logistics + totals.advertising AS expense_total,
    totals.revenue - totals.cost
        - (totals.commission + totals.logistics + totals.advertising) AS profit,
    purchases_to_date.quantity - allocations_to_date.quantity AS stock_quantity,
    purchases_to_date.value - allocations_to_date.value AS stock_value
FROM totals, purchases_to_date, allocations_to_date
