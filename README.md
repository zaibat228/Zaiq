<div align="center">

<img src="branding/logo.jpg" width="190" alt="Zaiq" />

# Zaiq

**Обход DPI для Windows: профили стратегий, быстрый автоподбор, DNS-обход через DoH/NRPT и встроенный прокси TGzaiqfix для Telegram.**

[![Release](https://img.shields.io/github/v/release/zaibat228/Zaiq?style=flat-square&color=34d399)](https://github.com/zaibat228/Zaiq/releases/latest)
[![Platform](https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-0ea5e9?style=flat-square&logo=windows&logoColor=white)](#требования)
[![Stack](https://img.shields.io/badge/Electron%20%2B%20React%20%2B%20TypeScript-0f172a?style=flat-square&logo=electron&logoColor=9fe8ff)](#как-это-работает)
[![License](https://img.shields.io/badge/license-Zaiq%20License-34d399?style=flat-square)](LICENSE.md)

[**Скачать установщик**](https://github.com/zaibat228/Zaiq/releases/latest) · [Возможности](#возможности) · [Скриншоты](#скриншоты) · [Сборка](#сборка-из-исходников)

</div>

---

## О приложении

**Zaiq** — настольное приложение для Windows, которое объединяет обход DPI, проверку доступности сервисов и удобное управление профилями в одном тёмном интерфейсе.

Приложение не требует VPN-серверов и сторонних подписок: сетевой движок работает локально через драйвер WinDivert, подбирает и применяет стратегии обхода для нужных доменов, а DNS-обход через DoH и NRPT помогает избавиться от подмены адресов и «дырявых» CDN-поддоменов.

В Zaiq также встроен **TGzaiqfix** — локальный MTProto-прокси для Telegram, который запускается вместе с Zaiq и автоматически останавливается при выходе из приложения.

## Возможности

### Профили и стратегии
- **24 встроенных профиля** на основе проверенных DPI-стратегий: Cascade, Vertex, Nimbus, Nova, Vector, Stealth и другие.
- **Клонирование профилей** и выбор набора стратегий под свои задачи.
- **Быстрый автоподбор** — проверяет ключевые сервисы по двухэтапной схеме, отсекает слабые профили и сохраняет отчёт с результатами. Полный прогон 24 профилей занимает около минуты.
- **Снапшоты** конфигурации и списков с откатом в один клик.

### Обход блокировок
- Движок на **WinDivert** с готовыми профилями для TLS/QUIC и Telegram.
- Домены **Instagram, Threads, X (Twitter), TikTok, Steam, Twitch, Epic Games, Riot Games, Discord, YouTube, Telegram** и других сервисов уже включены в обработку.
- **DNS-обход**:
  - временные записи `hosts` с адресами из Cloudflare DoH;
  - правила **NRPT** для всех поддоменов (включая динамические CDN вроде `*.cdninstagram.com`, `*.fbcdn.net`, `*.tiktokcdn.com`, `*.ttwstatic.com`, `*.steamstatic.com`, `*.steamusercontent.com`, `*.ttvnw.net` и др.);
  - автоматический откат hosts и NRPT при остановке движка.
- Отдельная обработка **капчи Meta** (`fbsbx.com`) для стабильного входа в Instagram и Threads.
- **TikTok**: веб-сайт, API (`tiktokv.com`), CDN (`tiktokcdn.com`, `ttwstatic.com`, `ibytedtos.com`) и статику добавили в списки движка и DNS-обход для стабильной загрузки видео.
- **Steam**: магазин, сообщество, API, загрузки и CDN изображений (`steampowered.com`, `steamcommunity.com`, `steamstatic.com`, `steamusercontent.com`, `akamaihd.net`) включены в обработку и DNS-обход; убраны из списка исключений, чтобы картинки, аватары и витрина не отваливались.
- **Игровые платформы и сервисы**: Twitch (`twitch.tv`, `ttvnw.net`, `jtvnw.net`, `twitchcdn.net`), Epic Games / Fortnite (`epicgames.com`, `unrealengine.com`, `fortnite.com`), Riot Games (`riotgames.com`, `riotcdn.net`, `leagueoflegends.com`, `playvalorant.com`, `valorant.com`), GOG, Battle.net / Blizzard, EA App / Origin, Ubisoft Connect, Rockstar Games; мессенджеры WhatsApp Web, Signal, Element / Matrix; соцсети и медиа Reddit, Bluesky, Pinterest, Tumblr, SoundCloud; рабочие сервисы GitHub, Notion, Figma и Canva. Соответствующие домены убраны из исключений и добавлены в DNS-обход.
- **SoundCloud**: сайт, API, ассеты, обложки и аудио-CDN (`soundcloud.com`, `sndcdn.com`, `snd.sc`, `soundcloud.app.goo.gl`). CDN-хосты `sndcdn.com` не закрепляются статическими IP в `hosts`, а резолвятся через NRPT — обложки и аудио не отваливаются при смене IP CloudFront.

### TikTok в один клик
- Кнопка **«Включить TikTok»** на главной: Zaiq сам подбирает рабочий зарубежный сервер, поднимает локальный прокси Xray и включает системный PAC — через прокси идёт только трафик TikTok, остальные сайты открываются напрямую.
- Автоматическая проверка кандидатов из публичных списков: выход не из РФ и доступность TikTok (HTTP 200), затем балансировка с резервным пулом серверов.
- При потере соединения сервер подбирается заново автоматически; при выключении или выходе из приложения настройки системного прокси возвращаются как были.
- Не требует VPN-аккаунтов, подписок и ручной настройки прокси.

### Telegram
- Встроенный **TGzaiqfix** — локальный MTProto-прокси на `127.0.0.1:1443`, не требующий отдельного tray-приложения.
- Работает только пока запущен Zaiq и останавливается вместе с ним.
- Подключение к Telegram в один клик из раздела «Диагностика».
- Поддержка DC2/DC4 через веб-фронт Telegram; при необходимости можно указать свои Cloudflare-домены в `config/tgzaiqfix.json`.

### Диагностика и контроль
- Проверка **63 целей** по 34 категориям: Discord, YouTube, Google, Cloudflare, Instagram, Telegram, Threads, X, TikTok, Steam, Twitch, Epic Games, Riot Games, League of Legends, Valorant, GOG, Battle.net, EA App, Ubisoft Connect, Rockstar Games, WhatsApp, Signal, Element, Matrix, Reddit, Bluesky, Pinterest, Tumblr, SoundCloud, GitHub, Notion, Figma, Canva и публичные DNS.
- Гибкие плитки сервисов: каждый сервис включается и выключается **отдельно** — кнопка **«Настроить»** в блоке «Сервисы» (или раздел «Настройки → Сервисы на главной») позволяет выключить, например, только Steam, Epic Games или WhatsApp. Выключенные сервисы скрыты на главной и не участвуют в проверках, истории, авто-реакции и автоподборе, а их домены исключаются из активных списков движка и DNS-обхода: трафик идёт напрямую, мимо Zaiq. При запущенном движке он перезапускается автоматически.
- История доступности с графиками и средней задержкой.
- Авто-реакция на падение доступности (уведомление или перезапуск профиля).
- Палитра команд `Ctrl+K`, горячие клавиши `Ctrl+1…4`, системный трей, мастер первого запуска и подробный журнал движка.

## Скриншоты

| Главная | Профили и автоподбор |
| --- | --- |
| ![Главная](docs/screenshots/home.png) | ![Профили](docs/screenshots/profiles.png) |
| **TGzaiqfix** | **Диагностика** |
| ![TGzaiqfix](docs/screenshots/tgzaiqfix.png) | ![Диагностика](docs/screenshots/diagnostics.png) |
| **TikTok в один клик** | **История доступности** |
| ![TikTok](docs/screenshots/tiktok.png) | ![История доступности](docs/screenshots/home-history.png) |

<p align="center">
  <img src="docs/screenshots/autopick.png" width="820" alt="Автоподбор стратегий" />
</p>

## Установка

1. Скачайте последний установщик со страницы [**Releases**](https://github.com/zaibat228/Zaiq/releases/latest) — файл `Zaiq-Setup-0.7.1.exe`.
2. Запустите установщик и следуйте шагам мастера. Установка не требует настройки, но для работы сетевого движка нужны **права администратора**.
3. После запуска Zaiq выберите профиль (например, **Vertex** или **Cascade**), нажмите кнопку питания на главной — движок начнёт работу.
4. Для проверки откройте раздел **Система → Диагностика** и нажмите «Проверить».

> [!IMPORTANT]
> Установщик не подписан сертификатом, поэтому Windows SmartScreen может показать предупреждение. Нажмите «Подробнее» → «Выполнить в любом случае».

### Требования

- Windows 10 или Windows 11 (x64).
- Права администратора для запуска движка и драйвера WinDivert.
- Для сборки из исходников: Node.js 20+ и npm.

## Как это работает

1. **Движок** `runtime/bin/zaiq-engine.exe` запускается от имени администратора и перехватывает трафик через WinDivert.
2. **Профили** из `config/presets.json` применяют Lua-стратегии из `runtime/lua/` к доменам из `runtime/lists/`. Перед запуском активные списки `list-main-active.txt` и `list-google-active.txt` формируются из базовых с учётом выключенных сервисов (`config/service-domains.json`).
3. **DNS-обход** применяет временный блок в `hosts` и правила NRPT, чтобы системный DNS не возвращал заглушки и подменённые адреса. Домены выключенных сервисов в него не попадают.
4. **TGzaiqfix** принимает подключения Telegram на `127.0.0.1:1443`, расшифровывает MTProto-заголовок и передаёт поток через WebSocket к Telegram.
5. Все изменения откатываются при выключении движка или выходе из Zaiq.

## Быстрый старт

- **Выбрать профиль**: на главной странице в списке «Профиль» или в трее. Начните с **Vertex** или **Cascade**.
- **Автоподбор**: «Профили» → «Автоподбор стратегий» → «Обновить». Приложение само найдёт лучший профиль и сохранит отчёт.
- **TikTok / Instagram / Threads / X**: запустите движок с любым прошедшим проверку профилем и откройте сайты в браузере.
- **Steam**: запустите движок — магазин, сообщество, аватары и картинки CDN пойдут через обход DPI и DNS-обход; для TikTok используйте отдельную кнопку на главной.
- **Twitch, Epic Games, Riot Games, GOG, Battle.net, EA, Ubisoft, Rockstar, WhatsApp, Signal, Element, Reddit, Bluesky, Pinterest, Tumblr, SoundCloud, GitHub, Notion, Figma, Canva**: запустите движок с рабочим профилем — их домены уже в списках и DNS-обходе, доступность видна в плитках «Сервисы».
- **Ненужные сервисы**: на главной в блоке «Сервисы» нажмите «Настроить» и выключите лишние сервисы — каждый включается отдельно (Steam, Epic Games, Riot Games, League of Legends, Valorant, GOG, Battle.net, EA App, Ubisoft Connect, Rockstar Games, WhatsApp, Signal, Element, Matrix, Reddit, Bluesky, Pinterest, Tumblr, SoundCloud, GitHub, Notion, Figma, Canva и др.). Плитки скроются, проверки, история, авто-реакция и автоподбор перестанут их учитывать, а трафик выключенных сервисов пойдёт напрямую, мимо движка и DNS-обхода.
- **Telegram**: «Система → Диагностика» → блок **TGzaiqfix** → «Подключить в Telegram» и нажмите «Подключить прокси» в Telegram.
- **Свои сайты**: добавьте домены в «Списки» или в `runtime/lists/list-main-user.txt`.

## Сборка из исходников

```powershell
# 1. Установить зависимости
npm install

# 2. Проверка типов и сборка
npm run build

# 3. Запуск в режиме разработки (от имени администратора)
npm start

# 4. Сборка установщика NSIS в release/
npm run dist
```

После `npm run dist` готовый установщик появится в `release/Zaiq-Setup-0.7.1.exe`.

### Структура проекта

```text
electron/          main-процесс, IPC, сервисы (processManager, dnsBypass, tgzaiqfix и др.)
src/               интерфейс React: страницы, компоненты, стили, типы
config/            профили стратегий, цели проверки, DNS-обход, карта доменов сервисов, настройки TGzaiqfix
runtime/           сетевой движок, драйвер WinDivert, Lua-скрипты и списки доменов
core/              пользовательские данные (создаются при работе приложения)
assets/            иконки, лицензия и графика установщика
docs/screenshots/  скриншоты для документации
```

## Примечания и ограничения

- Скорость и доступность сайтов зависят от вашего провайдера и выбранной стратегии.
- Держите Zaiq запущенным — при выходе движок, DNS-обход и TGzaiqfix останавливаются.
- Для Telegram основные DC2/DC4 работают через доступный веб-фронт; для DC1/DC3/DC5 при необходимости укажите доступные Cloudflare-домены в `cfDomains` файла `config/tgzaiqfix.json`.
- Приложение не собирает и не отправляет ваши данные. Настройки и история хранятся локально в папке `core/`.
- Для TikTok-обхода используется локальный прокси Xray с автоматически выбранными публичными серверами; соединение с TikTok защищено HTTPS, но выходной сервер является сторонним. При выключении обхода системный прокси возвращается в исходное состояние.
- Обход DPI/DNS не меняет регион аккаунта и не снимает платёжные ограничения Steam — он отвечает за сетевую доступность магазина, сообщества и CDN с картинками.
- Используйте приложение в соответствии с законодательством вашей страны.

## Лицензия

Проект распространяется по лицензии **Zaiq License** — см. [LICENSE.md](LICENSE.md).  
Сторонние компоненты и их лицензии перечислены в [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

© 2026 Andrey Morozov (andmz)

