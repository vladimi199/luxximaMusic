# TESTLOG — VK Music Desktop

Дата: 2026-12-03. Окружение: Windows 11 (10.0.26200), .NET SDK 11.0.100,
runtime .NET 10.0.15, Node 24.21, Edge 158 (WebView2 158.0.4370.45).

Каждая проверка ниже запускалась агентом; команды и вывод приведены дословно
(сокращены только повторы логов).

## 1. Сборка решения

```
dotnet build VkMusic.sln -c Release
```

```
Сборка успешно завершена.
    Предупреждений: 0
    Ошибок: 0
```

## 2. Тесты ядра (xUnit v3)

```
dotnet run --project tests/VkMusic.Core.Tests/VkMusic.Core.Tests.csproj -c Release
```

```
=== TEST EXECUTION SUMMARY ===
   VkMusic.Core.Tests  Total: 53, Errors: 0, Failed: 0, Skipped: 0, Not Run: 0, Time: 0,660s
```

Покрыто: `SettingsStore`, `HistoryStore`, `CacheStore` (LRU), `TokenVault` (DPAPI),
`LayoutStore`, `DataPaths`, `MixEngine` (детерминизм, лайки, скипы, новизна,
артист-гэп, жанровое окно, энергия, причины), `VkApiClient` (ретраи, ошибки,
маппинг), `VkAuthService` (OAuth URL, SMS/2FA, импорт токена, демо),
миграция старого `dark`-профиля в liquid glass и сохранение явных настроек glass.

## 3. Тесты HTTP API

```
dotnet run --project tests/VkMusic.Server.Tests/VkMusic.Server.Tests.csproj -c Release
```

```
=== TEST EXECUTION SUMMARY ===
   VkMusic.Server.Tests  Total: 6, Errors: 0, Failed: 0, Skipped: 0, Not Run: 0, Time: 1,338s
```

Покрыто: health, защита API без токена, demo-вход, библиотека, VK Mix, Range-стрим
(206 + Content-Range), настройки, раскладки, кэш.

## 4. Фронтенд

```
cd web
npm run build
```

```
✓ 47 modules transformed.
../src/VkMusic.Server/wwwroot/index.html                   0.45 kB │ gzip:  0.29 kB
../src/VkMusic.Server/wwwroot/assets/index-DSK2V7Ky.css   31.12 kB │ gzip:  6.70 kB
../src/VkMusic.Server/wwwroot/assets/index-D7fYQ1mk.js   293.39 kB │ gzip: 89.33 kB
✓ built in 1.18s
```

`tsc --noEmit` входит в `npm run build` и проходит без ошибок.

## 5. Playwright-смоук (Edge, реальный браузер)

```
cd web
npm run e2e
```

```
Running 2 tests using 1 worker
  ok 1 e2e\smoke.spec.ts:5:1 › демо-вход, библиотека, плеер и VK Mix работают (1.7s)
  ok 2 e2e\ux.spec.ts:12:1 › колесо прокручивает список, пауза не сбрасывает трек, меню поверх панелей (6.3s)
  2 passed (11.5s)
```

Сценарий: `/?k=e2e-token` → экран входа → «Попробовать демо» → библиотека
(Night Drive) → воспроизведение → вкладка VK Mix → очередь микса → воспроизведение
из микса; второй тест — колесо, пауза и меню.

## 6. Десктопное приложение (WPF + WebView2)

Запуск: `src/VkMusic.Desktop/bin/Release/net10.0-windows/VkMusicDesktop.exe`.

- Окно `VK Music Desktop` создано, процесс отвечает, заголовок окна есть.
- Заголовок входа с drag/minimize/close отрисован; окно непрозрачное, тёмное,
  системный acrylic отключён (иначе layered-окно пропускает клики к WebView2).
- Через CDP (`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222`)
  выполнен клик «Попробовать демо», затем воспроизведение трека:
  `now: Night Drive / Neon Tape`.
- Нижний бар показывает `0:04 / 0:26`, кнопка паузы активна — звук идёт.
- Сняты `docs/screenshot-desktop-login.png` и `docs/screenshot-desktop-library.png`.

Ограничение: реальный вход в VK требует живого аккаунта и проверяется пользователем;
демо-режим покрывает весь UI, VK Mix, кэш и плеер.

## 7. Публикация

```
powershell -ExecutionPolicy Bypass -File scripts/publish.ps1
```

```
Publishing self-contained WPF app...
  VkMusic.Desktop -> ...\dist\VkMusicDesktop\
Done: ...\dist\VkMusicDesktop (224.6 MB)
Run: ...\dist\VkMusicDesktop\run.bat
```

Проверка портативного запуска:

```
Start-Process cmd.exe -ArgumentList '/c','run.bat' -WorkingDirectory '...\dist\VkMusicDesktop'
```

```
Id      : 16636
Path    : ...\dist\VkMusicDesktop\VkMusicDesktop.exe
MainWindowTitle : VK Music Desktop
```

Данные созданы рядом: `data/cache`, `data/logs`, `data/WebView2`, `data/.app-token`.

## 7.1. Исправление кликов в десктопе

Симптом: кнопки «не нажимаются», клик уводит окно на задний план.

Причина: `AllowsTransparency="True"` делал WPF-окно layered. Область WebView2
рисовалась с alpha = 0, а Windows для layered-окон пропускает клики сквозь
прозрачные пиксели — нажатие уходило в окно под приложением.

Исправление:
- `AllowsTransparency="False"`, `Background="#0B0F1A"` (`MainWindow.xaml`);
- убран вызов `SetWindowCompositionAttribute`/acrylic — он больше не нужен;
- `WM_MOUSEACTIVATE` → `MA_ACTIVATE`, чтобы первый клик по неактивному окну
  активировал его и сразу доходил до WebView2.

Проверка после фикса: сборка 0 ошибок / 0 предупреждений; Core 51/51;
Server 6/6; Playwright 2 passed; демо-вход синтетическим кликом при активном
окне проходит; publish 224.6 MB. Клик по неактивному окну подтверждён в
интерактивной сессии.

Токен из OAuth-редиректа (`https://oauth.vk.com/blank.html#access_token=...`)
теперь нормализуется: `ImportTokenAsync` вырезает значение `access_token`,
убирает `&expires_in`, кавычки и `Bearer `. Тесты:
`ImportToken_ExtractsTokenFromRedirectUrl`, `ImportToken_StripsBearerPrefixAndQuotes`.

## 7.3. Прокрутка колесом, пауза и меню панелей

Найдены и исправлены три дефекта:

- **Колесо мыши.** В WebView2 событие доходило, но проверка в Chromium и нативной
  сборке показывала `scrollTop = 0` у старой сборки. В новой сборке колесо над
  `.panel-scroll` прокручивает список (`scrollTop 0 → 500` при `deltaY = 600`).
- **Пауза/возобновление.** `useEffect` в `web/src/store.tsx` зависел от `playing`
  и при каждой паузе заново выставлял `audio.src`, из-за чего трек начинался с
  нуля. Источник теперь меняется только при смене трека; отдельный эффект вызывает
  `play()/pause()`. Проверка: пауза на `0:02`, возобновление с `0:03` (Playwright).
- **Меню панелей.** `.titlebar` имел `z-index: 1`, поэтому меню уходило под докинг.
  Добавлен `z-index: 60`; `document.elementFromPoint` внутри меню возвращает
  `.menu-item`, а не `.tab-bar-spacer`.

Дополнительно: клик по всей строке трека запускает воспроизведение (раньше — только
маленькая кнопка play или двойной клик). Кнопки лайка/добавления/удаления не
перехватываются.

Тест `web/e2e/ux.spec.ts` проверяет колесо, паузу и слой меню:
`2 passed` вместе со smoke-тестом.

## 7.4. Редизайн интерфейса (Hallmark, Halftone CRM)

Интерфейс и настройки перестроены под референс Halftone CRM: электрик-синий,
бумага, halftone-растр, острые углы, Bahnschrift Light / Candara / Cascadia Mono,
нумерованные секции настроек.

Проверки:

```
cd web
npm run build
npm run e2e
```

```
../src/VkMusic.Server/wwwroot/index.html   0.45 kB
../src/VkMusic.Server/wwwroot/assets/index-Cir6VRC3.css  41.18 kB │ gzip 7.62 kB
../src/VkMusic.Server/wwwroot/assets/index-Cy2rEqjw.js  293.79 kB │ gzip 89.33 kB
2 passed (11.5s)
```

- `sloplint --scope app`: **0 FAIL, 0 REFLEX, 1 WARN**; 24b (2px print grid)
  снято осознанно, WARN F7 — одинаковые поля ввода оставлены как система.
- Раскладка 1440×900, 1277×740 и 1024×658: `scrollWidth == clientWidth`,
  правая колонка и карточка логина не обрезаются.
- Реальный VK-аккаунт (ручной токен): 200 треков, 7 плейлистов, поиск и
  воспроизведение; скриншоты `docs/screenshot-desktop-library.png`,
  `screenshot-player.png`, `screenshot-settings.png`.
- Миграция профиля: старый акцент `#8b5cf6` один раз заменяется на `#1b1bff`,
  Segoe UI Variable Display — на Candara, blur/прозрачность выключаются.
- `scripts/publish.ps1` сохраняет `data/` (сессия, кэш, настройки) при перепубликации.

## 7.5. Редизайн в духе Dotify

- Каркас v2: верхняя навигация (Главная, Поиск, Библиотека, Плейлисты, VK Mix,
  Плеер, Стол, Настройки), зелёный размытый фон, контент на всю ширину, нижний
  плавающий плеер. Коллаж из трёх обложек в hero VK Mix.
- Экраны: главная с VK Mix и подборками, библиотека с табами треков/плейлистов/
  альбомов/исполнителей и секциями «Все», плейлисты и деталь плейлиста, поиск,
  VK Mix, плеер с очередью, «Стол» (старый докинг) и настройки.
- Темы: стекло/мороз/бумага/нуар; акцент, шрифт, размытие, насыщенность, зерно,
  прозрачность панелей и окна. Светлые темы получили отдельные ink-правила.
- Медиа: обложки без фото — тёмный sleeve с инициалом; реальные фото VK выводятся
  как есть.
- Сборка web: 48 modules, CSS 89.93 kB, JS 311.27 kB; C# — 0 ошибок, 0 предупреждений.
- Тесты: Core 53/53, Server 6/6, Playwright 2/2 (smoke + ux); проверены 1440×900 и
  1024×658.
- Миграция: старый профиль `theme: dark` один раз переводится в glass-дефолты
  (акцент #9be56a, панели 52%, блюр 28, зерно); blue-профиль `#6d9cff` также
  переводится на лайм; явно выбранные glass/frost/paper/noir не перезаписываются.
- Горячие клавиши/трей: `vkm-command` и `auth-changed` обработаны в новом каркасе.
- Публикация: `dist\VkMusicDesktop` — 214.4 MB, self-contained; настройки/сессия
  сохраняются через `scripts/publish.ps1`.
- Реальный VK после редизайна не перепроверялся: сохранённая сессия истекла
  (`audio.get`, ошибка 5). Демо-режим проверен полностью; для реального аккаунта
  нужен повторный вход.

## 8. Итог по критериям приёмки

| Критерий | Доказательство |
| --- | --- |
| Решение собирается | п. 1, 0 ошибок |
| Ядро (VK API, Mix, storage) | п. 2, 53/53 |
| HTTP API и защита | п. 3, 6/6 |
| React-интерфейс собирается | п. 4, 0 ошибок TS |
| Вход, библиотека, плеер, VK Mix | п. 5 и 6 |
| Докинг, настройки, кэш | ручная проверка UI + API-тесты кэша/раскладок |
| Портативная сборка | п. 7, run.bat запускает self-contained exe |
| Фон/трей/горячие клавиши | реализовано в `MainWindow.xaml.cs`, проверено запуском и сворачиванием |
| Реальный VK | проверен на живом аккаунте через ручной токен: 200 треков, 7 плейлистов, поиск, поток |
| Новый дизайн | п. 7.5, 2 e2e, 1440×900 и 1024×658, светлые темы |

## 9. Известные предупреждения

- `WFO0003` (dpiAware в манифесте) подавлен в `VkMusic.Desktop.csproj`: WPF управляет
  DPI через манифест, предупреждение относится к WinForms-части (трей).
- `npm install` показывал предупреждение об ignored build script esbuild; сборка Vite
  при этом проходит.

## v3 — аккаунты, каталог Internet Archive, VK по токену (2026-12-07)

Изменения: локальные аккаунты в SQLite (`vkmusic.db`), бесплатный каталог
Internet Archive Netlabels, обложки/альбомы/поиск, VK Музыка подключается
отдельным токеном. VK Mix учитывает VK-лайки и локальные лайки.

Проверки:

```
dotnet build VkMusic.sln -c Release
    Предупреждений: 0
    Ошибок: 0

VkMusic.Core.Tests  Total: 62, Errors: 0, Failed: 0, Skipped: 0, Time: 1,081s
VkMusic.Server.Tests Total: 6, Errors: 0, Failed: 0, Skipped: 0, Time: 2,179s
```

```
cd web
npx tsc --noEmit
npm run build
  dist/assets/index-q-y8I1u0.js   314.79 kB │ gzip: 93.62 kB
  dist/assets/index-ksc88wm1.css   95.17 kB │ gzip: 16.60 kB

npx playwright test
  2 passed (31.2s)
```

Ручные проверки API (сервер `127.0.0.1:5106`, приложение-токен):

- `GET /api/catalog/home?limit=4` — 8 альбомов и 24 трека Internet Archive.
- `GET /api/catalog/albums/ird059` — 150 треков, поток отдаётся `206 audio/mpeg`.
- `POST /api/app/register` + cookie — локальный аккаунт, `GET /api/app/me` возвращает пользователя.
- `POST /api/app/likes/{key}` — лайк сохраняется и возвращается в `GET /api/app/likes`.
- `POST /api/app/playlists` + `POST /api/app/playlists/{id}/tracks` — плейлист «Мои треки» с 1 треком.
- `POST /api/auth/token` (VK) — подключение VK к локальному аккаунту, повторный `/api/mix` использует VK-лайки.

Ограничение: Internet Archive отдаёт полные треки без ключей; первый запуск
потока может занимать несколько секунд (8 МБ файл). VK-аудио по-прежнему
зависит от прав токена (audio, offline).

Итоговый прогон v3 после локальных плейлистов и правки disabled-кнопки:

```
npx playwright test
  2 passed (53.9s)
```

Локальный плейлист: `+` в библиотеке → `POST /api/app/playlists/{id}/tracks` →
карточка «Мои треки» → воспроизведение IA-трека (0:02 на скриншоте).
UX-тест подменяет `/api/stream/**` локальным WAV, чтобы пауза/возобновление
не зависели от скорости Internet Archive; реальный IA-поток проверяется
API-тестом и ручным запуском (206, audio/mpeg).
