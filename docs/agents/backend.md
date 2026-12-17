# Backend implementation

Own `apps/api`, including service tests, database tests and Python dependencies. Maintain [OpenAPI](../openapi.yaml). Use the [architecture](../architecture.md) for table relationships and [business rules](../../ASSUMPTIONS.md) for calculations. Preserve the existing health check.

1. **Storage and demo data.** Read `EXPIM_DATABASE_URL` when creating the app so pytest and Playwright can isolate storage. Enable SQLite foreign keys on every connection. Resolve each listing to one internal product. Load the [fixture](../fixtures/demo.json) on first initialization and on explicit reset. Apply its purchase and sale inputs through the same accounting logic as manual writes. Verify that restart preserves additions and two resets yield identical business data.
2. **FIFO.** Test allocation as a pure function of a product's ordered history. Cover same-day ties, shared stock, multiple batches and future purchases. For each sale, assert that allocated units equal requested units and that each allocation records the batch price.
3. **Writes.** Serialize writes before reading available stock. Rebuild allocations for the affected product in the same transaction as the new row and expenses. For a backdated shortage, identify the first failing sale in the 409 response. Compare database snapshots before and after failure, including expenses and allocations. A reset must also commit or roll back as a unit.
4. **Reads.** Implement the catalog, journal, sale detail and inventory. Execute the financial report from `app/sql/financial_report.sql` under the API directory. Aggregate allocations and expenses separately per sale before joining. Test that filtering to December 6 retains earlier consumption and excludes the December 7 sale from closing stock.
5. **Integration.** Exercise all ten operations under `/api` against an isolated database. Check status codes, query parameters, JSON types, error bodies and the empty 204 response against the contract. Run `npm run test:api` from the root.

Hand off the isolated startup procedure, implemented operations, test results and any contract changes to frontend and QA. Identify remaining gaps by operation ID.
