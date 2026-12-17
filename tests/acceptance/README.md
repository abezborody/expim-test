# Независимые проверки EXPIM

Запускайте команды из корня репозитория. Playwright вызывает проверки API один раз в проекте desktop. Мобильный проект повторяет браузерные сценарии.

```sh
npm run test:e2e -- 01-inventory.spec.ts 02-overview.spec.ts 03-breakdown.spec.ts 04-journal.spec.ts 05-purchase.spec.ts 06-sale.spec.ts 07-drilldown-reset.spec.ts 08-acceptance.spec.ts
```

Чтобы проверить API без браузера, запустите нужный сценарий отдельно. Каждый скрипт поднимает собственный FastAPI на свободном порту с временной SQLite.

```sh
uv run --directory apps/api python ../../tests/acceptance/restart_check.py
uv run --directory apps/api python ../../tests/acceptance/overview_check.py
uv run --directory apps/api python ../../tests/acceptance/breakdown_check.py
uv run --directory apps/api python ../../tests/acceptance/04_journal_check.py
uv run --directory apps/api python ../../tests/acceptance/05_purchase_check.py
uv run --directory apps/api python ../../tests/acceptance/06_sale_check.py
uv run --directory apps/api python ../../tests/acceptance/07_drilldown_reset_check.py
uv run --directory apps/api python ../../tests/acceptance/08_acceptance_check.py
```
