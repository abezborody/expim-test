# Independent acceptance checks

Own cross-application acceptance tests and evidence. Keep new end-to-end tests under `tests/acceptance/` when adding automation. Use [SPEC](../../SPEC.md) as the source of expected outcomes and [OpenAPI](../openapi.yaml) for the wire format. Derive expectations independently of application code.

1. Confirm the test server uses a disposable database before any mutation or reset. Start each case from a fresh copy of the [demo inputs](../fixtures/demo.json) unless the case specifies an empty warehouse. Resolve operation IDs from the journal. Capture the initial state for rollback checks.
2. Exercise the following cases. Compare API amounts in kopecks and the corresponding Russian UI values in rubles. Verify the status and body of each response, including errors.

| Case | Action | Evidence required |
|---|---|---|
| Baseline | Open the default period and switch grouping | Every SPEC row and total matches. The first sale consumes two batches, has three expense categories and counts once. |
| Receipt boundary | Select December 3 and 4 as separate one-day periods | On the 3rd, only A is in stock (4 units, 380000 kopecks). On the 4th, the journal contains only the receipt of 5 units of B and closing inventory totals 9 units, 680000 kopecks. Verify summary and inventory agree on both dates, with no sales and null percentages. |
| Period | Select December 6 alone | The WB sale uses the later batch. Closing stock is 400000 kopecks, excluding the December 7 withdrawal. |
| Recalculation | Add the November 30 purchase from SPEC | Reopen the December 5 sale. Verify its new allocations, cost and profit, including cached views. |
| Shortages | Run both rejected sales from SPEC independently | Verify 409 date, available and requested units for the failing sale. Compare journal, details, summary and stock before and after each rejection. |
| Boundaries | Use an empty warehouse with the catalog present. Receive and sell on the same day at zero sale price | Loss is allowed, percentages are null and displayed as a dash. Check within-day ID ordering with two differently priced batches. |
| Validation | Reverse date bounds, submit zero quantity and request a missing sale | Expect 422, 422 and 404 respectively. Form fields survive rejection. |
| UI and recovery | Exercise SPEC scenarios 1–7 at 390 and 1280 px. Interrupt a read and retry. Cancel reset, then confirm it twice | Record focus return, table scrolling, duplicate-submit protection, retry success, unchanged state on cancel and restored period and totals after each reset. |

3. For each full history, reconcile purchased units with sold plus remaining units per product. Reconcile purchase value with FIFO cost plus remaining value. Check nonnegative batch balances and allocation quantities against sale quantities.
4. Run `npm run check` and `npm run test:e2e` from the root. Report each case as passed, failed or blocked. Include reproduction steps, expected and actual values, and the relevant operation ID or UI path for each discrepancy. Route contract issues to backend and presentation issues to frontend. Retest fixes on fresh data.
