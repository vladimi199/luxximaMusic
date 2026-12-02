## 7.2. Исправление переполнения раскладки

При входе в реальный VK на узком окне (CSS-viewport ~1024 px, масштаб Windows 125%)
панели уходили за правый край: `.app-shell` был grid без явной колонки, и колонка
растягивалась по max-content детей до 1140 px при окне 1024 px, а `overflow: hidden`
просто обрезал интерфейс.

Исправление в `web/src/styles.css`:

```css
.app-shell { grid-template-columns: minmax(0, 1fr); }
.app-shell > * { min-width: 0; }
```

Проверка (Playwright, Edge, viewport 1024×658):

```
shell.cols = 1022px (было 1140px)
dock.width = 1006px
now-bar.width = 1022px
scrollWidth = clientWidth = 1024
```

Скриншот: `docs/layout-1024-fixed.png`. Сброс пользовательской раскладки доступен
в меню панелей (иконка сетки в заголовке) → «Сбросить раскладку».
