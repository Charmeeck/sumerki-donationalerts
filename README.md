# Сумерки — DonationAlerts для OBS

Отдельная серверная интеграция DonationAlerts для виджета «Сумерки».

## Главное

- Отдельный GitHub-репозиторий, Cloudflare Worker и D1 для «Сумерек».
- Серверная реализация использует уже применявшуюся основу из проекта «Слёзы», но ресурсы и секреты полностью отдельные.
- OAuth-токены шифруются на сервере Cloudflare.
- Донаты принимаются через Centrifugo/WebSocket в отдельном Durable Object.
- Уникальные ID донатов предотвращают повторное начисление.
- OBS не получает Client Secret и OAuth-токены.

## Ссылки

- Панель подключения: https://charmeeck.github.io/sumerki-donationalerts/admin.html
- Cloudflare Worker health: https://sumerki-donations.charmwizard.workers.dev/health

## Ресурсы

- Worker: sumerki-donations
- D1 database: sumerki-donations-db
- D1 binding: DB
- Durable Object binding: LISTENER
- Durable Object class: DonationAlertsListener

## Первоначальная настройка владельцем

1. Подключить Cloudflare Worker Builds к этому репозиторию, корневая папка /worker.
2. Открыть генератор ключей https://charmeeck.github.io/sumerki-donationalerts/generate-secrets.html и создать APP_ENCRYPTION_KEY и INTERNAL_SECRET. Значения добавить в Worker Secrets вместе с DA_CLIENT_ID и DA_CLIENT_SECRET.
3. Создать отдельное OAuth-приложение DonationAlerts для «Сумерек» с callback:
   https://sumerki-donations.charmwizard.workers.dev/oauth/callback
4. Выдать только scopes oauth-user-show и oauth-donation-subscribe.
5. После публикации открыть панель, авторизовать аккаунт и настроить суммы.

В репозитории нет действительных секретов. Не добавляй сюда реальные Client Secret, Access Token, Refresh Token, пароль панели или ключ шифрования.

## Публикация визуального виджета

1. Загрузить `Sumerki_OBS_Widget_v0.3.28.zip` в корень репозитория и сохранить commit в `main`.
2. GitHub Actions проверит архив, опубликует `index.html`, `assets/`, `config.js` и `da-cloudflare.js` в `/widget/`, затем удалит ZIP из рабочей ветки.
3. После обновления GitHub Pages панель выдаёт полный URL `https://charmeeck.github.io/sumerki-donationalerts/widget/index.html?key=...` для Browser Source OBS.

## Состояние

Код Worker, панель администратора, миграция D1 и автоматические проверки подготовлены. Полноценное подключение ещё требует публикации Worker с Durable Object binding и добавления четырёх Cloudflare Secrets, затем тестового доната.
