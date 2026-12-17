# Frontend implementation

Own `apps/web`, its component tests and frontend dependency changes in the root npm lockfile. Follow the seven [acceptance scenarios](../../SPEC.md), the [dashboard wireframes and interactions](../dashboard.md) and the [API contract](../openapi.yaml). Keep Russian labels and use the existing Tailwind theme and shadcn/ui controls.

1. **API boundary.** Model the response and error shapes in strict TypeScript. Use relative `/api` requests. Keep the [demo inputs](../fixtures/demo.json) and example responses confined to tests or development mocks. Verify that the production build requests live data and that an unreachable API exposes retry.
2. **Overview.** Start with December 1–7, 2026. Include dates and grouping in request keys. Send only `date_to` for inventory. Render the summary, both charts and the sortable breakdown. Sort percentage strings numerically with nulls last in both directions. Keep the total fixed. Check that an empty sales period can still show stock.
3. **Drill-down.** Connect financial indicators to the filtered journal and stock value to inventory. Match group `sale_ids` to sales only. Key journal entries by kind and ID. Open the same sale panel from either view and show the contributing batches. Expand inventory rows to reveal remaining batches.
4. **Mutations.** Parse ruble input as digits and up to two fractional places. Verify that `12,05` sends 1205 kopecks. Prevent duplicate submissions, keep entered fields on failure and surface 409 shortage details or 422 field errors. Refresh reports, journal, stock and sale details after writes. On confirmed reset, handle 204 without JSON parsing, clear stale data and restore the initial period.
5. **Verification.** Run `npm run test:web` and `npm run build` from the root. Exercise the scenarios at 390 and 1280 px with keyboard navigation, including Escape and focus restoration. Repeat the overview-to-batch and write-to-refresh paths against FastAPI on an isolated demo database.

Hand off the tested routes, viewport results and unresolved states to QA. Label checks that used mocks separately from live API checks.
