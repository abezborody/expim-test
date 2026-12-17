# EXPIM

Локальный прототип аналитики продаж на маркетплейсах. Текущий этап включает документацию и каркас монорепозитория. React SPA проверяет подключение к FastAPI через GET /api/health. Финансовые операции, SQLite и дашборд запланированы на этапе 7.

## Запуск

Нужны Python 3.12+, uv, Node.js 22.12+ и npm. Выполните из корня проекта.

```sh
npm install
uv sync --directory apps/api
```

В одном терминале запустите `npm run dev:api`, в другом — `npm run dev:web`. Откройте [SPA](http://localhost:5173). При успешном запросе появится «API подключён». [Swagger UI](http://127.0.0.1:8000/docs) показывает реализованные маршруты. Прокси Vite направляет запросы /api на порт 8000.

## Компоненты интерфейса

В apps/web настроены Tailwind CSS 4 и shadcn/ui. Переменные темы находятся в src/style.css, компоненты — в src/components/ui. Чтобы добавить компонент, выполните из apps/web команду `npx shadcn@latest add card`.

## Проверки

- `npm test` запускает тесты API, проверку TypeScript и сборку SPA.
- `uv run --directory apps/api pytest` проверяет только API.
- `npm run build` собирает статику в apps/web/dist. Для размещения сборки потребуется маршрутизация /api к FastAPI.

## Документы

- [Архитектура и схема данных](docs/architecture.md)
- [Бизнес-правила](ASSUMPTIONS.md) и [критерии приёмки](SPEC.md)
- [Целевой контракт OpenAPI](docs/openapi.yaml)
- [Правила разработки](AGENTS.md)
