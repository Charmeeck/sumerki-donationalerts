# Архитектура интеграции «Сумерки»

## Цель

Получать новые донаты аккаунта DonationAlerts для отдельного OBS-виджета «Сумерки», не связывая его с проектами «Слёзы» и «Кровь».

## Границы доверия

1. GitHub Pages — только публичная статическая страница и клиентский интерфейс. Здесь нет секретов и OAuth-токенов.
2. Cloudflare Worker — серверная точка OAuth callback и API для виджета.
3. Cloudflare D1 — отдельное хранилище конфигурации, зашифрованных токенов и обработанных ID событий.
4. OBS Browser Source — получает только публичное состояние/события от Worker. Client Secret и OAuth-токены в OBS не передаются.

## OAuth

Используется серверный Authorization Code Grant. В DonationAlerts регистрируется отдельное приложение для «Сумерек». Redirect URI должен точно совпадать с адресом callback Worker.

Минимально необходимые scopes:

- `oauth-user-show` — получить ID и профиль подключённого аккаунта;
- `oauth-donation-subscribe` — подписаться на новые события донатов.

Client ID может присутствовать в URL авторизации. Client Secret хранится только в Cloudflare Worker Secret. Authorization code обменивается на токены на сервере.

## События донатов

Официальная документация DonationAlerts указывает Centrifugo channel вида `$alerts:donation_<user_id>` для новых донатов. Подписка требует scope `oauth-donation-subscribe`.

До реализации подписки необходимо проверить актуальный протокол подключения Centrifugo, получение connection token и формат сообщения. Не считать старый Socket.IO код виджета совместимым с этим протоколом.

## Защита от повторной обработки

Каждое событие должно проверяться по уникальному ID доната. Запись ID и изменение прогресса должны выполняться атомарно в D1, чтобы повторная доставка одного события не увеличивала шкалу повторно.

## Не реализовано

- Cloudflare Worker и его маршруты;
- D1 schema и шифрование токенов;
- OAuth приложение DonationAlerts;
- Centrifugo subscriber;
- API состояния для OBS;
- соединение OBS-виджета с API.

## Источник API

Официальная документация DonationAlerts: https://www.donationalerts.com/apidoc

OAuth Authorization Code: https://www.donationalerts.com/apidoc#authorization__authorization_code

Раздел Centrifugo и канал `$alerts:donation_<user_id>`: https://www.donationalerts.com/apidoc#centrifugo
