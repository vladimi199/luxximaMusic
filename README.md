# VK Music Desktop

Десктопный плеер для музыки ВКонтакте: библиотека, плейлисты, поиск, офлайн-кэш и
персональный **VK Mix**. Оболочка — WPF + WebView2, внутри работает локальный
ASP.NET Core-сервер, интерфейс — React. Токен не попадает в JavaScript.

![Библиотека](docs/screenshot-desktop-library.png)

## Возможности

- **Вход в VK**: OAuth-окно ВКонтакте, вход по телефону/паролю (экспериментально,
  с кодом подтверждения и 2FA), ручной токен, демо-режим.
- **Моя музыка**: треки, плейлисты и подборки, фильтр и сортировка.
- **VK Mix**: микс по лайкам, прослушиваниям, пропускам, похожим артистам и
  жанрам. Ползунок «знакомое ↔ новое», пересборка с новым seed.
- **Плеер**: очередь, перемотка, громкость, сохранение офлайн, медиа-клавиши,
  интеграция с системным медиа-оверлеем (MediaSession).
- **Докинг**: перетаскивание панелей, стыковка по краям, вкладки, плавающие окна,
  сохранение раскладок и рабочих пространств.
- **Фон и трей**: приложение работает в фоне, сворачивается в трей, глобальные
  горячие клавиши `Ctrl+Alt+Space` / `Ctrl+Alt+→` / `Ctrl+Alt+←`.
- **Оформление**: тёмное стекло на CSS (градиенты, blur панелей), настраиваемая
  прозрачность панелей, акцент, шрифт, плотность. Системный acrylic отключён:
  прозрачное WPF-окно делает WebView2 «click-through».
- **Офлайн-кэш** с LRU-лимитом и отдачей через HTTP Range.

## Скриншоты

| Вход | Библиотека и VK Mix |
| --- | --- |
| ![Вход](docs/screenshot-desktop-login.png) | ![Библиотека](docs/screenshot-desktop-library.png) |

## Архитектура

```
VkMusic.Desktop (WPF, net10.0-windows)
  └─ in-process VkMusic.Server (Kestrel, 127.0.0.1:0)
       ├─ REST API + статика React (wwwroot)
       ├─ VkMusic.Core: VK API, авторизация, VK Mix, хранилище, кэш, демо
       └─ WebView2 (тёмное окно, прозрачный фон страницы) ← HTML/CSS/JS из wwwroot
```

- Локальный API защищён случайным `appToken`: `/ ?k=<token>` ставит HttpOnly-cookie
  `vkm_session`; без cookie или `X-VKM-Token` API отвечает `401`.
- Токен VK хранится на диске зашифрованным через **DPAPI** (CurrentUser) и никогда
  не отдаётся фронтенду.
- Демо-режим работает без сети: 10 синтезированных треков (26 секунд) и 3 плейлиста.

## Стек

- .NET 10, ASP.NET Core Minimal API, WPF, WebView2
- React 19, TypeScript 5.9, Vite 7
- xUnit v3, Playwright (Edge)
- Serilog, OpenAPI, System.Text.Json

## Быстрый старт (готовый билд)

```powershell
powershell -ExecutionPolicy Bypass -File scripts/publish.ps1
dist\VkMusicDesktop\run.bat
```

`run.bat` запускает портативную сборку: данные лежат в `dist\VkMusicDesktop\data`.

> Для WebView2 нужен установленный **Microsoft Edge WebView2 Runtime**
> (в Windows 11 он уже есть). Self-contained publish не требует установленного .NET.

## Ручной запуск для разработки

```powershell
# терминал 1 — сервер + API
dotnet run --project src/VkMusic.Server -c Release --urls http://127.0.0.1:5099

# терминал 2 — фронтенд с hot reload
cd web
npm install
npm run dev
```

При первом запуске сервер создаёт `.data/.app-token` (рядом с рабочим каталогом).
Откройте `http://127.0.0.1:5099/?k=<токен>`.

## Проверки

```powershell
dotnet build VkMusic.sln -c Release

dotnet run --project tests/VkMusic.Core.Tests/VkMusic.Core.Tests.csproj -c Release
dotnet run --project tests/VkMusic.Server.Tests/VkMusic.Server.Tests.csproj -c Release

cd web
npm run build
npm run e2e
```

Тестовые проекты используют **xUnit v3** и запускаются как обычные exe: классический
`dotnet test`/testhost в этой среде блокируется песочницей (OpenProcess).

## Вход в VK

1. **Войти через ВКонтакте** — OAuth-окно `client_id=2685278`, `scope=audio,offline`.
   Это основной рекомендуемый путь.
2. **Телефон и пароль** — запрос к `login.vk.com` с мобильным User-Agent. VK может
   потребовать код из SMS или пароль 2FA — приложение поддерживает оба шага. VK
   вправе ограничить или заблокировать такой вход; это экспериментальный режим.
3. **Токен** — вставьте access token с правами `audio`.
4. **Демо** — без сети, для проверки интерфейса и VK Mix.

Ограничения VK API (ошибка 200 «audio недоступен») показываются предупреждением,
без разлогина. Приложение не обходит рекламу через взлом API и не распространяет
чужие токены: это клиент к вашему аккаунту.

## Где лежат данные

| Что | Путь |
| --- | --- |
| Портативный режим | `data/` рядом с `run.bat` (`VKMUSIC_DATA_DIR`) |
| Обычный запуск | `%LOCALAPPDATA%\VKMusicDesktop` (fallback: профиль, папка exe, temp) |
| Настройки | `settings.json` |
| Сессия VK | `session.dat` (DPAPI) |
| История для VK Mix | `history.json` |
| Кэш треков | `cache/` + `index.json` |
| Раскладки | `layouts.json` |
| Локальный токен API | `.app-token` |

## Структура

```
src/VkMusic.Core/      VK API, авторизация, Mix, хранилище, демо
src/VkMusic.Server/    Kestrel, REST API, статика SPA
src/VkMusic.Desktop/   WPF-хост, WebView2, трей, горячие клавиши, OAuth-окно
web/                   React-интерфейс, Playwright-тест
tests/                 xUnit v3 тесты ядра и API
scripts/               publish.ps1, screenshot.ps1
docs/                  скриншоты, TESTLOG.md
```

## Известные ограничения

- Реальный вход в VK нужно проверить на живом аккаунте: у VK меняются требования к
  клиентам и доступности `audio`. Демо-режим и весь UI работают без VK.
- OAuth-окно может требовать капчу/подтверждение — это решает VK на своей странице.
- Системный acrylic/прозрачность окна отключены намеренно: WPF `AllowsTransparency`
  делает окно layered, и клики по области WebView2 проходят сквозь него (окно
  «уходит на задний план»). Визуальный стиль задан CSS.
- Демо-треки синтезированы (26 секунд), это не музыка из VK.

## Лицензия

Учебный/личный проект. Использование VK API регулируется условиями ВКонтакте;
не используйте приложение для нарушения прав правообладателей.
