# Sumerki — DonationAlerts Worker

Серверный код для отдельной интеграции OBS-виджета «Сумерки».

Этот проект использует проверенную реализацию OAuth + Centrifugo + Durable Object + D1 из ранее настроенного комплекта Tears, но развёрнут в собственных ресурсах Sumerki. У него нет общих Worker, D1 или OAuth-секретов с «Слёзами» и «Кровью».

## Ресурсы Sumerki

- Worker: `sumerki-donations`
- D1: `sumerki-donations-db`
- D1 binding: `DB`
- Durable Object binding: `LISTENER`
- Durable Object class: `DonationAlertsListener`
- GitHub Pages admin: `https://charmeeck.github.io/sumerki-donationalerts/admin.html`

## Что делает Worker

- Выполняет OAuth Authorization Code DonationAlerts.
- Шифрует OAuth-токены AES-GCM и хранит их в D1.
- Создаёт отдельную запись подключения, сессию панели и уникальный ключ виджета.
- Поддерживает отдельное Centrifugo/WebSocket-соединение в Durable Object.
- Сохраняет новые донаты с уникальным составным ключом `(account_id, donation_id)`.
- Прибавляет сумму только после успешной записи нового события и только при совпадении валюты.
- Передаёт состояние виджету по защищённому WebSocket и через API сверки.

## Secrets

Добавляются в Cloudflare Worker → Settings → Variables and Secrets → Secrets:

- `DA_CLIENT_ID`
- `DA_CLIENT_SECRET`
- `APP_ENCRYPTION_KEY` — Base64 от 32 случайных байт
- `INTERNAL_SECRET` — случайная длинная строка для внутренней связи Worker и Durable Object

Ни один из этих секретов нельзя помещать в GitHub, HTML, JavaScript или OBS.

## Настройка OAuth DonationAlerts

Callback URL:

`https://sumerki-donations.charmwizard.workers.dev/oauth/callback`

Нужные scopes:

- `oauth-user-show`
- `oauth-donation-subscribe`

OAuth-приложение для «Сумерек» должно быть отдельным от других проектов.

## Развёртывание

Для автоматического развёртывания через Cloudflare Workers Builds:

- Repository: `Charmeeck/sumerki-donationalerts`
- Branch: `main`
- Root directory: `worker`
- Build command: `npm install`
- Deploy command: `npm run deploy`

Скрипт `npm run deploy` сначала применяет D1 migrations, затем публикует Worker.

## Проверка

Открой:

`https://sumerki-donations.charmwizard.workers.dev/health`

Ожидается JSON с `ok: true` и сервисом `Sumerki DonationAlerts Worker`.

Реальное получение донатов необходимо подтвердить тестом в авторизованном аккаунте DonationAlerts. Успешная сборка сама по себе не доказывает live-доставку.
