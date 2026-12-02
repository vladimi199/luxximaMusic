# VK Music Desktop — спецификация

Статус: заморожен для итерации 1. Владелец: lead. Дата: 2026-12-03.

## Проблема и пользователь

Пользователь слушает музыку ВКонтакте в браузере: реклама, нет нормального микса,
нельзя собрать рабочий стол «под себя». Приложение — персональный десктопный клиент
для Windows 10/11: вход своим аккаунтом, библиотека/плейлисты/подборки, поиск,
проигрывание без рекламы, фоновая работа, кэш для офлайна и собственный VK Mix,
который учится на прослушиваниях, лайках и пропусках.

Успех одной фразой: пользователь запускает один `.exe`, входит по номеру/коду,
видит свои треки и плейлисты, жмёт «VK Mix» — играет осмысленная очередь,
а окно можно собрать из док-панелей со стеклянным фоном.

## Границы

Входит:
- Windows 10/11 x64, portable-сборка, запуск `.bat`/`.exe` без установленного .NET.
- Вход: (1) OAuth-окно VK внутри приложения (номер → SMS-код → 2FA-пароль на странице VK);
  (2) экспериментальный прямой пароль+SMS+2FA через KateMobile client_id;
  (3) ручной токен; (4) демо-режим без сети.
- Мои треки, плейлисты, подборки/рекомендации, поиск, лайк/дизлайк, очередь.
- Плеер: play/pause/next/prev, seek, громкость, repeat/shuffle, медиа-клавиши,
  фоновое воспроизведение при свёрнутом окне, трей.
- VK Mix: детерминированный алгоритм (seed) с ползунком новизны 50/50 по умолчанию.
- Кэш/офлайн: скачивание трека в локальный кэш, проигрывание из кэша без сети.
- Полный докинг панелей: drag&drop, стыковка в 4 стороны, вкладки, resize, floating,
  сохранение раскладок и несколько рабочих пространств.
- Кастомизация: прозрачность окна, акрил/DWM-блюр, тон/цвет, размытие панелей,
  шрифт и размер, плотность интерфейса; всё сохраняется.

НЕ входит в итерацию 1:
- macOS/Linux, мобильные версии.
- Загрузка/выгрузка видео, сообщения, клипы, подкасты.
- Обход капчи/платного VK API, встраивание чужих токенов, распространение аккаунтов.
- Эквалайзер, визуализатор спектра, скробблинг Last.fm (задел в архитектуре).
- Автообновление приложения.

## Архитектура

```
VkMusic.Desktop (net10.0-windows, WPF)
  └─ запускает in-process VkMusic.Server (Kestrel, 127.0.0.1:0)
       ├─ /api/*        JSON + cookie-сессия
       ├─ /api/stream/* аудио с Range, кэш на диск
       └─ wwwroot/*     React SPA (Vite build)
  └─ WebView2 (прозрачный фон) + DWM acrylic + трей + hotkeys + OAuth-окно
VkMusic.Core (net10.0): VK API, auth, mix, storage, cache, demo
```

Почему так: C#/ASP.NET Core по ТЗ; WebView2 даёт полноценный CSS-дизайн и докинг,
WPF-хост — нативные прозрачность, трей, горячие клавиши и одно окно без браузера.
Все сетевые вызовы VK — только на сервере, токен не попадает в JS.

## Интерфейсы

### HTTP API (все ответы JSON, ошибки `{error:{code,message}}`)

| Метод | Путь | Назначение |
|---|---|---|
| GET | `/api/health` | `{status,version,mode}`; без авторизации |
| GET | `/api/auth/status` | `{authenticated, demo, user, audioAvailable, provider, warning}` |
| POST | `/api/auth/demo` | вход в демо-профиль |
| POST | `/api/auth/password/start` | `{login,password}` → `{step, hint}`; step: `done\|sms\|2fa` |
| POST | `/api/auth/password/code` | `{code,password?}` → `{step}` |
| POST | `/api/auth/token` | `{token}` → проверка `users.get`+`audio.get`, сохранение |
| POST | `/api/auth/logout` | очистка сессии и токена |
| GET | `/api/library` | `{tracks,playlists,recommendations,counts}` (пагинация `?offset&count`) |
| GET | `/api/playlists/{id}` | плейлист с треками |
| POST | `/api/playlists/{id}/tracks` | `{trackIds:[...]}` добавить |
| DELETE | `/api/playlists/{id}/tracks/{trackId}` | убрать |
| GET | `/api/search?q=&offset=&count=` | треки VK |
| GET | `/api/mix/queue?count=&novelty=&seed=` | очередь VK Mix + причина выбора |
| POST | `/api/playback/event` | `{trackId,type:play\|pause\|complete\|skip\|like\|unlike,position}` |
| GET | `/api/stream/{key}` | аудио, `Range`; `key = ownerId_id` или `demo_id` |
| GET | `/api/cache` | список скачанного + размер |
| POST | `/api/cache/{key}` | скачать в кэш (идемпотентно) |
| DELETE | `/api/cache/{key}` | удалить из кэша |
| GET/PUT | `/api/settings` | настройки (тема, прозрачность, шрифт, докинг) |
| GET/PUT | `/api/layouts/{name}` | раскладка доков |
| GET | `/api/fonts` | установленные шрифты Windows |
| GET | `/openapi/v1.json` | OpenAPI (dev) |

Авторизация локального API: сервер генерирует `appToken` при старте, пишет в
`<data>/.app-token`. `GET /?k=<token>` ставит HttpOnly cookie `vkm_session`;
`/api/*` без cookie/заголовка `X-VKM-Token` → 401. Native-хост передаёт заголовок.

### Доменные модели

`Track { key, id, ownerId, title, artist, album?, durationSec, genre?, year?, url?,
photo?, lyricsId?, isDemo, energy?, bpm?, available, cached }`

`Playlist { id, ownerId, title, description?, photo?, count, tracks? }`

`PlayEvent { trackKey, type, positionSec, atUtc }`

Настройки: `theme(dark|light), accent, windowOpacity(0.4..1), blurMode(off|blur|acrylic|mica),
blurStrength(0..40), tintColor, panelOpacity(0.2..1), fontFamily, fontSize(12..20),
density(compact|normal|comfortable), reduceMotion, novelty(0..1), crossfadeSec, cacheLimitMb`.

### VK-интеграция

API: `https://api.vk.com/method/{method}?v=5.199&access_token=...`, User-Agent клиента
передаётся обязательно. Методы: `users.get`, `audio.get`, `audio.getById`,
`audio.getPlaylists`, `audio.getPlaylistById`, `audio.getRecommendations`,
`audio.search`, `audio.add`, `audio.delete`.

Ошибки: `5` — токен невалиден (разлогин + сообщение), `6` — rate limit (retry 3× с
экспоненциальной задержкой), `200` — audio запрещён (показать диагностику и
предложить другой способ входа), `9`/`18` — 2FA.

Провайдеры входа, по приоритету:
1. **OAuth-окно (основной)**: WebView2 открывает
   `https://oauth.vk.com/authorize?client_id=2685278&scope=audio,offline&redirect_uri=https://oauth.vk.com/blank.html&display=page&response_type=token&revoke=1&v=5.199`;
   хост перехватывает `#access_token=...&user_id=...` и отправляет на сервер.
2. **Пароль (экспериментальный)**: `POST https://login.vk.com/?act=login` (KateMobile UA,
   `client_id=2685278`, `2fa_supported=1`, cookies), далее `auth.validatePhone` при
   `validation_sid`; состояние шага хранится на сервере 10 минут. При captcha/блокировке —
   понятная ошибка с предложением OAuth.
3. **Ручной токен**: вставка access_token, валидация.

Важно (факт): с сентября 2026 VK ввёл лимиты и платный API, Kate Mobile потерял доступ.
Поэтому OAuth-окно — основной путь; парольный и ручной оставлены как fallback.
Приложение не содержит рекламы VK и не проигрывает рекламные вставки.

### VK Mix

Вход: кандидаты (мои треки + рекомендации + плейлисты), история (play/skip/complete/like),
метаданные. Выход: очередь + причина. Формула скоринга (веса в `MixWeights`):

`score = affinity + noveltyBonus + similarity + recency + cooccurrence − skipPenalty`

- `affinity`: лайк +2.0, завершённое прослушивание +0.4, play +0.15, скип <30 c −1.2,
  повторный скип −2.4; нормализация по треку.
- `noveltyBonus`: новизна 0.5 → незнакомый трек +1.0, знакомый 0; линейно от ползунка.
- `similarity`: жанр/исполнитель/год к последним 5 сидам (жанр 0.6, артист 0.35, год 0.2).
- `recency`: exp(-часы/168) для последнего проигрывания.
- `cooccurrence`: треки из общих плейлистов +0.3.
- `skipPenalty`: доля скипов и «прокруток» за последние 30 событий.

Ограничения построения: без повтора трека в последних 20; артист не чаще 1 раза в 3;
не более 2 треков одного жанра в окне 6; сглаживание энергии (Δ ≤ 0.35); детерминизм от
`seed` (SHA-256 → PRNG). Пустая история → равномерная выборка с уклоном в популярность.

### UI

- Тёмное стекло по умолчанию: акрил, прозрачность 75 %, акцент `#8b5cf6`→`#22d3ee`.
- Кастомный titlebar, перетаскивание окна, кнопки min/max/close; resize через WindowChrome.
- Докинг: `group` (вкладки) и `split` (row/col) дерево; drop-зоны left/right/top/bottom/center;
  resize-сплиттеры; floating-панели; сохранение в `/api/layouts/default`; 3 рабочих
  пространства (Стандарт, Фокус, Микс).
- Панели: Библиотека, Плейлисты, Поиск, VK Mix, Очередь, Плеер/Сейчас играет, Настройки.
- Плеер: обложка, прогресс, громкость, режимы; `MediaSession` + нативные хоткеи;
  при сворачивании игра не останавливается.
- Настройки: тема, акцент, прозрачность, режим блюра, сила размытия панелей, тон,
  шрифт (из `/api/fonts`), размер, плотность, новизна микса, лимит кэша.
- Ошибки VK показываются человеческим текстом + кнопка «Другой способ входа».

## Критерии приёмки

Каждый пункт — проверяемая команда; доказательство пишется в `TESTLOG.md`.

1. Решение собирается: `dotnet build VkMusic.sln -c Release` → exit 0.
2. Core-тесты зелёные: `dotnet test tests/VkMusic.Core.Tests -c Release` → 0 failed.
3. Server-тесты зелёные: `dotnet test tests/VkMusic.Server.Tests -c Release` → 0 failed.
4. Frontend собирается и типизируется: `cd web; npm run build; npm run typecheck` → exit 0.
5. E2E: `cd web; npx playwright test` → все сценарии passed.
6. VK Mix: 40 треков, 50/50 новизна, нет повторов в окне 20, артист-гэп 3,
   детерминизм (два прогона с seed равны), скип понижает трек — тест `MixEngineTests`.
7. VK client: парсинг `audio.get`, retry на error 6, `VkApiException` на 5/200 —
   тест `VkApiClientTests`; в тестах нет сети.
8. Auth: пароль-флоу (done/sms/2fa), неверный код, импорт токена, отсутствие `audio`
   scope → warning — тест `VkAuthTests`.
9. Токен на диске только в DPAPI-конверте; plaintext отсутствует — тест `TokenVaultTests`.
10. Кэш: put/get/Range/evict по лимиту — тест `CacheStoreTests`.
11. API: `/api/health` 200; без cookie `/api/library` 401; demo-вход → библиотека,
    плейлисты, поиск, mix, настройки — `ServerApiTests`.
12. Stream: `Range: bytes=0-99` → 206, `Content-Range`, 100 байт — `StreamTests`.
13. E2E-докинг: перетащить панель во вкладки, расщепить, изменить размер, перезагрузить —
    раскладка сохранилась (сценарий `docking.spec.ts`).
14. E2E-прозрачность: смена прозрачности/блюра/шрифта меняет CSS-переменные и сохраняется
    после reload (`appearance.spec.ts`).
15. E2E-плеер: demo-трек играет (`currentTime > 1`), пауза останавливает, next меняет трек
    (`player.spec.ts`).
16. Публикация: `scripts/publish.ps1` → `dist/VkMusicDesktop/VkMusicDesktop.exe` + `run.bat`,
    запуск без установленного .NET, окно открывается, скриншот приложен.

## Ограничения и запреты

- Только Windows 10 19041+ / Windows 11 x64. WebView2 Runtime обязателен (встроен в Win11).
- Не логировать токены, пароли, cookies, содержимое SMS. Логи — только коды ошибок и id.
- Не обходить captcha и платные лимиты VK; при блокировке API — честная диагностика.
- Тесты детерминированные, без сети; сетевые тесты только в ручном smoke.
- Нельзя ослаблять/удалять тесты ради зелёного.
- Никаких секретов в репозитории; `data/`, `dist/`, `node_modules/` — в `.gitignore`.

## ASSUMPTIONS (требуют подтверждения)

A1. VK разрешит OAuth implicit для client_id 2685278 со scope `audio`; если нет — останутся
    ручной токен и демо, приложение покажет точную ошибку VK. Проверяет пользователь.
A2. Аккаунт пользователя имеет доступ к аудио и не находится под региональными лимитами.
A3. WebView2 Runtime установлен (Win11 — да; для Win10 проверяем и показываем ссылку).
A4. Прозрачность окна реализуется системным acrylic; радиус системного блюра Windows не
    регулируется, поэтому «сила размытия» дополнительно управляет CSS backdrop-blur панелей.

## Риски

- R1. VK закрыл сторонний audio API → реальный вход может не дать треков. Митигация:
  диагностика, fallback-провайдеры, демо-режим, изоляция VK-клиента за интерфейсом.
- R2. Неофициальный API нарушает ToS VK; приложение персональное, без перепродажи.
- R3. WebView2 + прозрачность/WPF — airspace-артефакты. Митигация: режимы blur off/acrylic,
  визуальная проверка скриншотом, отключаемая прозрачность.
- R4. VK-обложки/стримы могут требовать Referer/UA. Митигация: серверный прокси стрима
  и изображений с корректными заголовками.
