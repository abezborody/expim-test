# EXPIM-TEST

Локальный прототип аналитики продаж на маркетплейсах: React SPA, FastAPI и SQLite.

## Запуск

### Docker Compose

Установите Docker с плагином Compose и выполните из корня проекта.

```sh
docker compose up --build --wait
```

Откройте [EXPIM](http://127.0.0.1:8080) или [Swagger UI](http://127.0.0.1:8080/docs). При первом запуске API загружает демоданные в SQLite. Добавленные операции хранятся в томе `expim-data` и сохраняются после `docker compose down` и следующего запуска.

Чтобы выбрать другой порт, укажите его при запуске, например `EXPIM_PORT=8081 docker compose up --build --wait`. По умолчанию приложение доступно на `127.0.0.1`. Для доступа с другой машины укажите адрес интерфейса через `EXPIM_HOST`.

### Локальная разработка

Нужны Python 3.12+, uv, Node.js 22.13+ (ветка 22), 24 или 26+ и npm. Выполните из корня проекта.

```sh
npm install
uv sync --directory apps/api
```

В одном терминале запустите `npm run dev:api`, в другом — `npm run dev:web`. Откройте [SPA](http://localhost:5173): при первом запуске загружаются [демоданные](docs/fixtures/demo.json) и период 01–07.12.2026. [Swagger UI](http://127.0.0.1:8000/docs) показывает все десять маршрутов. Прокси Vite направляет запросы `/api` на порт 8000.

## Хранение, демоданные и сброс

- По умолчанию API хранит данные в SQLite-файле `apps/api/expim.sqlite3`. Для отдельной копии задайте `EXPIM_DATABASE_URL`, например `EXPIM_DATABASE_URL=sqlite:////tmp/expim-demo.sqlite3 npm run dev:api`. Тесты и Playwright всегда используют временную БД через эту переменную.
- На каждом соединении включены внешние ключи SQLite, записи сериализуются через `BEGIN IMMEDIATE`. Операция, её расходы и пересчёт FIFO товара сохраняются в одной транзакции.
- Добавленные операции сохраняются между перезапусками. При нехватке товара на любой продаже история откатывается и API возвращает `409` с датой и количеством; подробности в [ASSUMPTIONS.md](ASSUMPTIONS.md).
- В меню «Демо» выберите «Сбросить демоданные» и подтвердите: после пустого ответа `204` локальные данные заменяются исходным набором из `docs/fixtures/demo.json`, а SPA возвращает период 01–07.12.2026. Эквивалент без UI: `curl -X POST http://127.0.0.1:8000/api/demo/reset`. Сброс удаляет добавленные операции, поэтому не направляйте его на пользовательскую БД.
- Денежные суммы хранятся и передаются целыми копейками. Даты принимаются строго в формате `YYYY-MM-DD`. Идентификаторы, количества, цены, расходы и их накопленные итоги ограничены JavaScript-safe диапазоном до 9 007 199 254 740 991; превышение возвращает `422` по полю без сохранения изменений. Границы и правила расчёта описаны в [OpenAPI](docs/openapi.yaml) и [ASSUMPTIONS.md](ASSUMPTIONS.md).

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
- [Задание №3. Развитие и эксплуатация](docs/operations.md)
- [Бизнес-правила](ASSUMPTIONS.md) и [критерии приёмки](SPEC.md)
- [Контракт OpenAPI](docs/openapi.yaml)
- [Правила разработки](AGENTS.md)
