# EXPIM development guide

## Before making changes

- Read [SPEC.md](SPEC.md), [ASSUMPTIONS.md](ASSUMPTIONS.md), and the relevant operations in [the API contract](docs/openapi.yaml). Check the local work plan in `.docs/plan.md` when available.
- Prefer codebase-memory-mcp for discovery. Index the repository first if needed. Use `search_graph` for symbols, `trace_path` for callers and callees, `get_code_snippet` for implementations, `query_graph` for complex queries, and `get_architecture` for an overview.
- Use text search for literals, configuration, and documentation, or when graph tools are unavailable or return insufficient results.

## API and accounting

- In `apps/api`, keep HTTP validation in FastAPI routes and business rules in services. Test FIFO independently of storage. Persist each operation and its FIFO recalculation in one transaction. Run the financial report from a dedicated SQL file.
- Store money as integer kopecks. Calculate each margin from aggregate profit and revenue. Cover backdated operations, date boundaries, and rollback when a later sale would exhaust stock.
- When changing the contract, update OpenAPI, FastAPI schemas, the client, and relevant tests together. Clearly distinguish planned endpoints from implemented ones.

## Web

- In `apps/web`, use strict TypeScript, relative `/api` URLs, and Russian UI copy. Display amounts and percentages returned by the API. Keep profit calculations on the server.
- Use Tailwind CSS and the theme tokens in `src/style.css`. Reuse shadcn/ui components from `@/components/ui` and merge class names with `cn` from `@/lib/utils`.

## Verification

- Run `npm test` from the repository root. For UI changes, also check narrow screens, keyboard navigation, and network failures. Use an isolated test database. Never reset user data.
- Report the checks you ran and any limitations. Keep secrets, local databases, virtual environments, and build output out of version control.
