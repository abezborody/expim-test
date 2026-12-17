# EXPIM-TEST

Локальный прототип аналитики продаж на маркетплейсах: React SPA, FastAPI и SQLite.

## Запуск

### Docker Compose

```sh
docker compose up --build --wait
```

Откройте [EXPIM](http://127.0.0.1:8080) или [Swagger UI](http://127.0.0.1:8080/docs). При первом запуске API загружает демоданные в SQLite. Добавленные операции хранятся в томе `expim-data` и сохраняются после `docker compose down` и следующего запуска.

### Локальная разработка

Нужны Python 3.12+, uv, Node.js 22.13+ (ветка 22), 24 или 26+ и npm. Выполните из корня проекта.

```sh
npm install
uv sync --directory apps/api
```

В одном терминале запустите `npm run dev:api`, в другом — `npm run dev:web`. Откройте [SPA](http://localhost:5173): при первом запуске загружаются [демоданные](docs/fixtures/demo.json) и период 01–07.12.2026. [Swagger UI](http://127.0.0.1:8000/docs) показывает все десять маршрутов. Прокси Vite направляет запросы `/api` на порт 8000.

## Маршруты и хостинг

Экраны SPA адресуются обычными путями: `/` (обзор), `/inventory` (остатки), `/journal` (журнал) и `/report` (отчёт по товарам). Неизвестный путь перенаправляет на обзор. Старые адреса `/#overview`, `/#inventory`, `/#report`, `/#journal` и `/#journal?metric=profit` один раз заменяются новыми путями и параметрами.

Общий период хранится в параметрах `from` и `to` (`YYYY-MM-DD`) на всех экранах. Без них открывается 01–07.12.2026, с одним параметром вторая граница открыта, `from=&to=` выбирает всю историю. На обзоре также сохраняются `groupBy` (`product`/`marketplace`) и `metric` (`expense_total`/`revenue`/`profit`/`margin_percent`), в журнале — `metric`, `kind`, `product` и `marketplace`.

Для прямых ссылок и перезагрузки на `/inventory`, `/journal` и `/report` статический сервер должен отдавать `index.html` для любого неизвестного GET-пути (History API fallback), оставляя `/api`, `/docs` и `/openapi.json` проксированными на FastAPI. В `apps/web/nginx.conf` это уже настроено через `try_files $uri $uri/ /index.html` и отдельный `location` для API; Vite в режиме разработки также обслуживает SPA fallback и проксирует `/api`. При размещении сборки `apps/web/dist` на другом статическом хостинге нужно повторить это правило перенаправления.

## Проверки

Все команды выполняются из корня после установки зависимостей.

| Команда                 | Назначение                                                                     |
| ----------------------- | ------------------------------------------------------------------------------ |
| `npm test`              | Тесты API и компонентные тесты SPA                                             |
| `npm run test:api`      | pytest, FastAPI TestClient и генеративные тесты Hypothesis на временной SQLite |
| `npm run test:web`      | Vitest, jsdom, React Testing Library, user-event и MSW                         |
| `npm run test:coverage` | Покрытие Python через pytest-cov и TypeScript через V8                         |
| `npm run test:e2e`      | Playwright с Chromium на ширинах 390 и 1280 px                                 |
| `npm run check`         | Ruff, Oxlint, TypeScript для E2E и SPA, сборка Vite и `npm test`               |

Перед первым запуском E2E установите браузер через `npx playwright install chromium`. Playwright самостоятельно запускает FastAPI на 127.0.0.1:18000 с временной БД и Vite на 127.0.0.1:15173. Оба порта должны быть свободны.

Независимые проверки API из [tests/acceptance](tests/acceptance/README.md) запускаются отдельно от браузера и каждая поднимает FastAPI на свободном порту со своей временной SQLite, например:

```sh
uv run --directory apps/api python ../../tests/acceptance/restart_check.py
uv run --directory apps/api python ../../tests/acceptance/overview_check.py
uv run --directory apps/api python ../../tests/acceptance/breakdown_check.py
uv run --directory apps/api python ../../tests/acceptance/04_journal_check.py
uv run --directory apps/api python ../../tests/acceptance/05_purchase_check.py
uv run --directory apps/api python ../../tests/acceptance/06_sale_check.py
uv run --directory apps/api python ../../tests/acceptance/07_drilldown_reset_check.py
```

HTML-отчёты сохраняются в `apps/api/coverage/index.html` и `apps/web/coverage/index.html`. Отдельно запустить покрытие SPA можно командой `npm run test:web -- --coverage`. Трассировки неудачных E2E остаются в `test-results/`.

## Документы

- [Задание №1. Архитектура, связи таблиц и обоснование решений](docs/architecture.md)
- [Задание №2. Макеты и сценарии интерфейса](docs/dashboard.md)
- [Бизнес-правила](ASSUMPTIONS.md) и [критерии приёмки](SPEC.md)
- [Контракт OpenAPI](docs/openapi.yaml)
- [Правила разработки](AGENTS.md)
