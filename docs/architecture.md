# Архитектура EXPIM

## Что запускается сейчас

В apps/web находится React SPA на TypeScript и Vite с Tailwind CSS 4 и shadcn/ui. В режиме разработки Vite пересылает /api на FastAPI из apps/api. Экран подключения вызывает GET /api/health. У приложений отдельные зависимости и общие команды из корня.

## Целевая архитектура прототипа

Один пользователь работает локально. Модульный монолит упрощает сопровождение и позволяет записать операцию и пересчитать FIFO в одной транзакции. SQLite выбран для демо. SQLAlchemy управляет транзакциями и связями. Для SQLite включаем foreign_keys на каждом соединении, перед проверкой доступности сериализуем запись через BEGIN IMMEDIATE.

Для интерфейса предлагаем TanStack Query для кеша ответов и Recharts для диаграмм. Подключаем их при разработке экранов. После успешной записи инвалидируем отчёты, журнал, остатки и детали продаж.

```mermaid
flowchart LR
  SPA[React SPA] --> API[FastAPI]
  API --> Catalog[Каталог]
  API --> Commands[Поступления и продажи]
  Commands --> Fees[Расходы]
  Commands --> FIFO[Списание партий]
  API --> Reports[Аналитика и остатки]
  Catalog --> DB[(SQLite)]
  Commands --> DB
  Fees --> DB
  FIFO --> DB
  Reports --> DB
```

## Модель данных

```mermaid
erDiagram
  products ||--o{ marketplace_products : listed
  marketplaces ||--o{ marketplace_products : offers
  products ||--o{ purchase_batches : received
  marketplace_products ||--o{ sales : sold
  sales ||--o{ expenses : incurs
  sales ||--|{ sale_allocations : consumes
  purchase_batches ||--o{ sale_allocations : supplies
```

У каждой таблицы целочисленный первичный ключ id. Поля с суффиксом _id ссылаются на соответствующий справочник или операцию.

| Таблица              | Поля и ограничения                                                                                                                    |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| products             | sku UNIQUE, name                                                                                                                      |
| marketplaces         | code UNIQUE, name                                                                                                                     |
| marketplace_products | product_id, marketplace_id, external_sku. Уникальные пары (marketplace_id, external_sku) и для прототипа (product_id, marketplace_id) |
| purchase_batches     | product_id, date, quantity > 0, unit_cost >= 0                                                                                        |
| sales                | marketplace_product_id, date, quantity > 0, unit_price >= 0                                                                           |
| expenses             | sale_id, category, amount >= 0. UNIQUE (sale_id, category)                                                                            |
| sale_allocations     | sale_id, purchase_batch_id, quantity > 0, unit_cost >= 0. UNIQUE (sale_id, purchase_batch_id)                                         |

Индексы для истории по (product_id, date, id) у партий и (marketplace_product_id, date, id) у продаж. Для остатков нужен индекс списаний по purchase_batch_id. Цена в списании копируется из партии при пересчёте.

Сервис операций связывает внешние SKU через внутренний товар. После вставки он перестраивает списания товара по [правилам](../ASSUMPTIONS.md). Отчёт в apps/api/app/sql/financial_report.sql должен отдельно суммировать расходы и списания по sale_id до соединения с продажами. Иначе две партии и три расхода дадут шесть строк с повторяющимися суммами. Остатки вычисляются по партиям и списаниям до конца периода.

## Что после прототипа

При конкурентной записи перейти на PostgreSQL с блокировкой по товару. Для больших историй пересчитывать от последней контрольной точки перед изменением. Адаптеры Ozon и WB сохраняют исходные события в raw_events, отслеживают запуск в sync_runs, устраняют дубли по внешнему ключу и версии, затем передают нормализованные операции в тот же сервис. Возвраты потребуют связи returns с исходной продажей и отдельного правила восстановления партий. Перед внешним доступом нужны авторизация и ограничение сброса данных.
