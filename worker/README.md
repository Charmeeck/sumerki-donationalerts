# Sumerki Donations Worker

Отдельный Worker для OAuth DonationAlerts и серверного приёма новых донатов через Centrifugo.

## Cloudflare resources

- Worker: `sumerki-donations`
- D1 database: `sumerki-donations-db`
- D1 binding: `DB`
- Durable Object binding: `DA_STREAM`
- Durable Object class: `DonationAlertsStream` (SQLite-backed)

## Runtime variables

Обычные переменные уже указаны в `wrangler.toml`:

- `APP_BASE_URL` — GitHub Pages сайта
- `ALLOWED_ORIGIN` — origin GitHub Pages
- `WORKER_BASE_URL` — публичный адрес этого Worker

Secrets задаются только в Cloudflare Worker Settings → Variables and Secrets:

- `DA_CLIENT_ID`
- `DA_CLIENT_SECRET`
- `ADMIN_PASSWORD`
- `APP_ENCRYPTION_KEY` — 32 криптографически случайных байта, закодированных Base64

Не добавляйте реальные значения в GitHub, GitHub Pages, HTML, OBS или этот файл.

## Deploy from Cloudflare Workers Builds

Repository: `Charmeeck/sumerki-donationalerts`  
Root directory: `worker`  
Branch: `main`  
Build command: `npm run d1:migrations:apply`  
Deploy command: `npm run deploy`

D1 migration 0001 создаёт схему. Она идемпотентна и уже была применена вручную в D1 Console. Wrangler может зарегистрировать её в своей таблице миграций при первом запуске. Migration 0002 устанавливает триггер начисления суммы после вставки нового уникального доната.

## API routes

- `GET /health` — техническая проверка Worker.
- `GET /api/state` — публичное состояние прогресса для OBS.
- `GET /admin/status` — защищённый статус подключения.
- `POST /admin/oauth-url` — создать одноразовый OAuth state и получить URL авторизации.
- `GET /oauth/callback` — OAuth callback DonationAlerts.
- `POST /admin/stream/start` / `stop` — управление Centrifugo-приёмником.
- `POST /admin/settings` — изменить валюту, текущую сумму и цель.
- `POST /admin/oauth/disconnect` — отключить аккаунт.

Административные маршруты требуют `Authorization: Bearer <ADMIN_PASSWORD>`. Токены DonationAlerts шифруются AES-GCM перед записью в D1.

## Test

После публикации:

```text
https://sumerki-donations.charmwizard.workers.dev/health
```

Ожидается JSON с `ok: true` и `service: Sumerki DonationAlerts Worker`.

До настройки Secrets и регистрации OAuth-приложения реальное подключение не работает.
