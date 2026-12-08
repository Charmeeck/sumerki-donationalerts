# Sumerki — DonationAlerts OAuth

Отдельная интеграция DonationAlerts для OBS-виджета «Сумерки».

## Принципы проекта

- Проект полностью независим от «Слёз» и «Крови».
- Client Secret, access token и refresh token никогда не хранятся в GitHub Pages или клиентском JavaScript.
- OAuth Authorization Code обрабатывается серверной частью Cloudflare Worker.
- Данные подключения и защита от повторной обработки событий будут храниться в отдельной базе Cloudflare D1.
- OBS-виджет остаётся отдельным интерфейсом; интеграция будет подключаться через HTTPS API Worker.

## Структура

- `index.html` — публичная стартовая страница GitHub Pages.
- `worker/` — серверная часть Cloudflare Worker (будет добавлена после проверки API и схемы хранения).
- `docs/` — технические заметки и инструкции.

## Статус

Подготовлена только безопасная статическая основа. OAuth ещё не настроен, реальные донаты пока не принимаются.

## OAuth scopes

Для получения профиля и подписки на новые донаты планируются только:

- `oauth-user-show`
- `oauth-donation-subscribe`

См. официальную документацию DonationAlerts: https://www.donationalerts.com/apidoc#authorization__authorization_code

## Безопасность

Не добавляйте секреты, токены, `.env` файлы или персональные данные в этот репозиторий. Секреты будут задаваться только в Cloudflare Worker Secrets.
