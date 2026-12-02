# PLAN — итерация 1

Правило: один пункт = один проверяемый результат. Владелец файлов указан, чтобы
параллельные работы не пересекались. Порядок задач — последовательный, кроме T7/T8
(web-модули) и T9 (native), которые можно вести параллельно после T6.

### T0. Контракт и репозиторий
- Цель: SPEC.md, PLAN.md, `.gitignore`, `Directory.Build.props`, `VkMusic.sln`, git init.
- Файлы: `SPEC.md`, `PLAN.md`, `.gitignore`, `Directory.Build.props`, `*.sln`.
- Зависит от: —
- Критерий: файлы есть, `git status` чистый после коммита «spec: freeze contract».
- Проверка: `git log --oneline -1`.

### T1. Скаффолд решения
- Цель: 4 проекта (Core, Server, Desktop, Tests×2) на net10.0; `dotnet build` зелёный.
- Файлы: `src/VkMusic.Core/*.csproj`, `src/VkMusic.Server/*.csproj`,
  `src/VkMusic.Desktop/*.csproj`, `tests/**/*.csproj`, `VkMusic.sln`.
- Зависит от: T0.
- Критерий: `dotnet build VkMusic.sln -c Release` → exit 0.
- Проверка: команда выше.

### T2. Core: домен, хранилища, кэш
- Цель: модели `Track/Playlist/PlayEvent/Settings`; `TokenVault` (DPAPI);
  `SettingsStore`, `HistoryStore`, `CacheStore` (лимит, LRU); `JsonStore` (atomic write).
- Файлы: `src/VkMusic.Core/Models/*`, `src/VkMusic.Core/Storage/*`.
- Зависит от: T1.
- Критерий: roundtrip настроек, DPAPI без plaintext, cache put/get/evict — тесты T-Core красные до кода.
- Проверка: `dotnet test tests/VkMusic.Core.Tests --filter "FullyQualifiedName~Storage"`.

### T3. Core: VK HTTP-инфраструктура и клиент
- Цель: `VkHttpClient` (rate limit 3 rps, retry error 6 ×3, UA, cookies), `VkApiClient`
  (`users.get`, `audio.get`, `getById`, `getPlaylists`, `getPlaylistById`,
  `getRecommendations`, `search`, `add`, `delete`), маппинг JSON → домен, `VkApiException`.
- Файлы: `src/VkMusic.Core/Vk/*`.
- Зависит от: T2.
- Критерий: mock-handler тесты: парсинг, retry, ошибки 5/200, отсутствие сети.
- Проверка: `dotnet test tests/VkMusic.Core.Tests --filter "FullyQualifiedName~VkApiClient"`.

### T4. Core: авторизация и сессия
- Цель: `VkAuthService` state machine (`password/start` → `sms|2fa|done`, `code`),
  `ImportTokenAsync`, `DemoLogin`, `ValidateAsync` (users.get + audio.get probe),
  `SessionStore` (current account), таймаут состояния 10 мин.
- Файлы: `src/VkMusic.Core/Auth/*`, `src/VkMusic.Core/Demo/*`.
- Зависит от: T3.
- Критерий: тесты сценариев login/sms/2fa/неверный код/импорт/scope warning.
- Проверка: `dotnet test tests/VkMusic.Core.Tests --filter "FullyQualifiedName~VkAuth"`.

### T5. Core: VK Mix
- Цель: `MixEngine.BuildQueue(candidates, history, options)` по SPEC; причина выбора;
  детерминизм; ограничения повторов/артиста/жанра/энергии.
- Файлы: `src/VkMusic.Core/Mix/*`.
- Зависит от: T2.
- Критерий: `MixEngineTests` (7 сценариев) зелёные.
- Проверка: `dotnet test tests/VkMusic.Core.Tests --filter "FullyQualifiedName~MixEngine"`.

### T6. Server: API, сессия, стрим, статика
- Цель: minimal API по таблице SPEC, `AppTokenMiddleware`, `StreamEndpoint` с Range и
  кэшем, `DemoSeed` (10 треков + плейлисты), OpenAPI, Serilog, `/api/health`.
- Файлы: `src/VkMusic.Server/*` (кроме wwwroot).
- Зависит от: T2–T5.
- Критерий: `ServerApiTests` + `StreamTests` зелёные; 401 без cookie; 206 на Range.
- Проверка: `dotnet test tests/VkMusic.Server.Tests -c Release`.

### T7. Web: каркас, дизайн, докинг
- Цель: Vite+React+TS; дизайн-система (CSS vars, стекло, акцент, шрифты); API-клиент;
  store; titlebar; докинг-движок (split/group/tabs/drag/resize/floating/persist);
  настройки внешнего вида с live-применением.
- Файлы: `web/src/app/*`, `web/src/dock/*`, `web/src/styles/*`, `web/src/api/*`,
  `web/index.html`, `web/vite.config.ts`.
- Зависит от: T6 (контракт API заморожен).
- Критерий: `npm run build`, `npm run typecheck` exit 0; E2E `docking`/`appearance` зелёные.
- Проверка: `cd web; npm run build; npx playwright test e2e/docking.spec.ts e2e/appearance.spec.ts`.

### T8. Web: панели и плеер
- Цель: Login (demo/password/token + OAuth-кнопка), Библиотека, Плейлисты, Поиск, VK Mix,
  Очередь, Player, Settings; `<audio>` плеер, MediaSession, прогресс, громкость,
  кэш/офлайн-индикаторы, обработка ошибок VK.
- Файлы: `web/src/panels/*`, `web/src/player/*`.
- Зависит от: T7.
- Критерий: E2E `player`/`library`/`mix` зелёные; demo-трек играет.
- Проверка: `cd web; npx playwright test e2e/player.spec.ts e2e/library.spec.ts`.

### T9. Desktop: WPF + WebView2
- Цель: in-process Kestrel (port 0), WebView2, кастомный titlebar bridge, DWM acrylic,
  режимы блюра, трей, media hotkeys, single instance, OAuth-окно, graceful shutdown.
- Файлы: `src/VkMusic.Desktop/*`.
- Зависит от: T6.
- Критерий: приложение запускается, страница грузится без JS-ошибок, трей и хоткеи работают,
  окно прозрачное (скриншот).
- Проверка: `scripts/run-dev.ps1` + скриншот `docs/screenshots/app.png`.

### T10. Сборка и доказательства
- Цель: `scripts/publish.ps1`, `run.bat`, `README.md`, `TESTLOG.md`, скриншоты,
  smoke-скрипт проверки exe.
- Файлы: `scripts/*`, `README.md`, `TESTLOG.md`, `docs/*`.
- Зависит от: T8, T9.
- Критерий: `dist/VkMusicDesktop/VkMusicDesktop.exe` существует и запускается; скриншот.
- Проверка: `powershell -ExecutionPolicy Bypass -File scripts/publish.ps1`.

### T11. Ревью
- Цель: независимая проверка diff на соответствие SPEC, ослабленные тесты, секреты,
  мусор; прогон всех проверок после ревью.
- Файлы: без правок кода (отчёт).
- Зависит от: T10.
- Критерий: список замечаний пуст или исправлен; `TESTLOG.md` полный.
- Проверка: `dotnet test VkMusic.sln -c Release` + `cd web; npx playwright test`.

## Параллельность

- T2→T3→T4 последовательны (общие модели).
- T5 может идти параллельно T3/T4 после T2 (файлы `Mix/*` не пересекаются).
- T7 и T9 параллельны после T6 (разные каталоги), T8 после T7.
- Слияние — по одной задаче с полным прогоном; в этой итерации исполнитель один
  (lead), поэтому worktree не создаются; параллель только там, где реально выгодна.
