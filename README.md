# EXPIM

Локальный прототип аналитики продаж на маркетплейсах. Текущий этап включает документацию и каркас монорепозитория. React SPA проверяет подключение к FastAPI через GET /api/health. Финансовые операции, SQLite и дашборд запланированы на этапе 7.

## Запуск

Нужны Python 3.12+, uv, Node.js 22.13+ (ветка 22), 24 или 26+ и npm. Выполните из корня проекта.

```sh
npm install
uv sync --directory apps/api
```

В одном терминале запустите `npm run dev:api`, в другом — `npm run dev:web`. Откройте [SPA](http://localhost:5173). При успешном запросе появится «API подключён». [Swagger UI](http://127.0.0.1:8000/docs) показывает реализованные маршруты. Прокси Vite направляет запросы /api на порт 8000.

## Компоненты интерфейса

В apps/web настроены Tailwind CSS 4 и shadcn/ui. Переменные темы находятся в src/style.css, компоненты — в src/components/ui. Чтобы добавить компонент, выполните из apps/web команду `npx shadcn@latest add card`.

## Проверки

Этап 6.1 охватывает подключение SPA к API. Финансовые сценарии из [задания QA](docs/agents/qa.md) добавляем вместе с реализацией на этапе 7. Все команды выполняются из корня после установки зависимостей.

| Команда | Назначение |
|---|---|
| `npm test` | Тесты API и компонентные тесты SPA |
| `npm run test:api` | pytest, FastAPI TestClient и генеративные тесты Hypothesis |
| `npm run test:web` | Vitest, jsdom, React Testing Library, user-event и MSW |
| `npm run test:coverage` | Покрытие Python через pytest-cov и TypeScript через V8 |
| `npm run test:e2e` | Playwright с Chromium на ширинах 390 и 1280 px |
| `npm run check` | Ruff, Oxlint, TypeScript для E2E и SPA, сборка Vite и `npm test` |

Перед первым запуском E2E установите браузер через `npx playwright install chromium`. Playwright самостоятельно запускает FastAPI на 127.0.0.1:18000 и Vite на 127.0.0.1:15173. Оба порта должны быть свободны. Первый сценарий проверяет подключение через прокси и ширину страницы. Второй прерывает запрос и повторяет его с клавиатуры уже с настоящим API.

pytest задаёт временный путь SQLite через `EXPIM_DATABASE_URL` для каждого клиента, E2E — для каждого запуска сервера. На этапе 7 подключите этот параметр при инициализации БД. Пока сервер обслуживает только проверку доступности и к БД не обращается.

HTML-отчёты сохраняются в `apps/api/coverage/index.html` и `apps/web/coverage/index.html`. Отдельно запустить покрытие SPA можно командой `npm run test:web -- --coverage`. Трассировки неудачных E2E остаются в `test-results/`.

## Документы

- [Задание №1. Архитектура, связи таблиц и обоснование решений](docs/architecture.md)
- [Задание №2. Макеты и сценарии интерфейса](docs/dashboard.md)
- [Задание №3. Развитие и эксплуатация](docs/operations.md) — раздел о работе с ИИ дополним после реализации
- [Бизнес-правила](ASSUMPTIONS.md) и [критерии приёмки](SPEC.md)
- [Целевой контракт OpenAPI](docs/openapi.yaml)
- [Правила разработки](AGENTS.md)
