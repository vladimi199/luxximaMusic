import { useState } from 'react';
import { api } from '../api';
import { setAlwaysOnTop } from '../bridge';
import { cn } from '../format';
import { Icon } from '../icons';
import {
  defaultLayout,
  deleteWorkspace,
  listWorkspaces,
  loadWorkspace,
  saveWorkspace,
  type PanelProps
} from '../layout';
import { useApp } from '../store';
import type { ThemeName } from '../types';

const PALETTES = [
  { id: 'neutral', name: 'Neutral', darkAccent: '#ffffff', lightAccent: '#111114', secondary: '#a1a1aa', darkTint: '#0d0d10', lightTint: '#f5f5f7', bar: '#a1a1aa' },
  { id: 'amoled', name: 'AMOLED', darkAccent: '#ffffff', lightAccent: '#09090b', secondary: '#71717a', darkTint: '#000000', lightTint: '#ffffff', bar: '#18181b' },
  { id: 'crimson', name: 'Crimson', darkAccent: '#dc2626', lightAccent: '#dc2626', secondary: '#f87171', darkTint: '#12080a', lightTint: '#fdf2f2', bar: '#dc2626' },
  { id: 'nord', name: 'Nord', darkAccent: '#2563eb', lightAccent: '#2563eb', secondary: '#60a5fa', darkTint: '#0b1019', lightTint: '#f0f5ff', bar: '#3b82f6' },
  { id: 'violet', name: 'Violet', darkAccent: '#7c3aed', lightAccent: '#7c3aed', secondary: '#a78bfa', darkTint: '#0e0b16', lightTint: '#f6f3ff', bar: '#7c3aed' }
] as const;

type FontCategory = 'system' | 'modern' | 'serif' | 'mono';

const FONT_GROUPS: Record<FontCategory, { label: string; fonts: { name: string; value: string }[] }> = {
  system: {
    label: 'Система',
    fonts: [
      { name: 'Стандартный', value: 'Segoe UI Variable Display' },
      { name: 'Segoe UI', value: 'Segoe UI' },
      { name: 'Arial', value: 'Arial' },
      { name: 'Tahoma', value: 'Tahoma' }
    ]
  },
  modern: {
    label: 'Модерн',
    fonts: [
      { name: 'Bahnschrift', value: 'Bahnschrift' },
      { name: 'Calibri', value: 'Calibri' },
      { name: 'Verdana', value: 'Verdana' },
      { name: 'Trebuchet', value: 'Trebuchet MS' }
    ]
  },
  serif: {
    label: 'Засечки',
    fonts: [
      { name: 'Georgia', value: 'Georgia' },
      { name: 'Cambria', value: 'Cambria' },
      { name: 'Times New Roman', value: 'Times New Roman' },
      { name: 'Candara', value: 'Candara' }
    ]
  },
  mono: {
    label: 'Моно',
    fonts: [
      { name: 'Cascadia Code', value: 'Cascadia Code' },
      { name: 'Cascadia Mono', value: 'Cascadia Mono' },
      { name: 'Consolas', value: 'Consolas' }
    ]
  }
};

const FONT_SIZES = [
  { value: 12, label: '12' },
  { value: 14, label: '14' },
  { value: 16, label: '16 Авто' },
  { value: 18, label: '18' },
  { value: 20, label: '20' }
] as const;

function PillSlider({
  label,
  valueText,
  min,
  max,
  step,
  value,
  dataSetting,
  onChange
}: {
  label: string;
  valueText: string;
  min: number;
  max: number;
  step: number;
  value: number;
  dataSetting?: string;
  onChange: (next: number) => void;
}): React.JSX.Element {
  const pct = Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));
  return (
    <div className="pill-slider" style={{ '--pct': `${pct}%` } as React.CSSProperties}>
      <div className="pill-slider-fill" aria-hidden="true" />
      <div className="pill-slider-labels" aria-hidden="true">
        <span>{label}</span>
        <span>{valueText}</span>
      </div>
      <input
        type="range"
        aria-label={label}
        data-setting={dataSetting}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  );
}

export function SettingsPanel({ layout, setLayout }: PanelProps): React.JSX.Element {
  const { settings, updateSettings, uploadBackground, clearBackground, auth, logout, toast } = useApp();
  const [workspaces, setWorkspaces] = useState<string[]>(listWorkspaces());
  const [name, setName] = useState('');
  const [bgBusy, setBgBusy] = useState(false);
  const [fontCategory, setFontCategory] = useState<FontCategory>('system');

  const isLight =
    settings.theme === 'light' ||
    (settings.theme === 'system' && window.matchMedia?.('(prefers-color-scheme: light)').matches);

  const selectTheme = (theme: ThemeName): void => {
    const nextLight =
      theme === 'light' ||
      (theme === 'system' && window.matchMedia?.('(prefers-color-scheme: light)').matches);
    const isNeutralAccent =
      settings.accent.toLowerCase() === '#ffffff' || settings.accent.toLowerCase() === '#111114' || settings.accent.toLowerCase() === '#09090b';
    void updateSettings({
      theme,
      tintColor: nextLight ? '#f5f5f7' : '#0a0a0c',
      ...(isNeutralAccent ? { accent: nextLight ? '#111114' : '#ffffff' } : {})
    });
  };

  const selectPalette = (palette: (typeof PALETTES)[number]): void => {
    void updateSettings({
      accent: isLight ? palette.lightAccent : palette.darkAccent,
      accentSecondary: palette.secondary,
      tintColor: isLight ? palette.lightTint : palette.darkTint
    });
  };

  const saveWorkspaceNow = (): void => {
    const clean = name.trim();
    if (!clean) return;
    setWorkspaces(saveWorkspace(clean, layout));
    setName('');
    toast(`Рабочее пространство «${clean}» сохранено`, 'success');
  };

  const hasCustomBg = Boolean(
    settings.backgroundFileName &&
      (settings.backgroundKind === 'image' || settings.backgroundKind === 'video')
  );

  return (
    <div className="panel settings-panel appearance-settings">
      <div className="panel-scroll">
        {/* 1. Тема, Цвет и Прозрачность (как в референсе) */}
        <section className="settings-section glass-surface">
          <div className="appearance-row">
            <div>
              <h3>Тема</h3>
              <p className="muted small">Тёмная, светлая или как в системе</p>
            </div>
            <div className="theme-pills" role="group" aria-label="Тема оформления">
              {(
                [
                  ['dark', 'Тёмная'],
                  ['light', 'Светлая'],
                  ['system', 'Системная']
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  data-theme-choice={id}
                  className={cn('pill-choice', settings.theme === id && 'active')}
                  onClick={() => selectTheme(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="appearance-block">
            <div className="appearance-block-head">
              <div>
                <h4>Цвет</h4>
                <p className="muted small">Готовые палитры или свой акцент</p>
              </div>
              <label className="custom-color-chip" title="Свой цвет акцента">
                <span className="custom-color-dot" style={{ background: settings.accent }} />
                <span>Свой цвет</span>
                <input
                  type="color"
                  value={settings.accent}
                  onChange={(event) => void updateSettings({ accent: event.target.value })}
                />
              </label>
            </div>
            <div className="palette-grid">
              {PALETTES.map((palette) => {
                const targetAccent = isLight ? palette.lightAccent : palette.darkAccent;
                const active = settings.accent.toLowerCase() === targetAccent.toLowerCase() &&
                  settings.tintColor.toLowerCase() === (isLight ? palette.lightTint : palette.darkTint).toLowerCase();
                return (
                  <button
                    key={palette.id}
                    type="button"
                    className={cn('palette-card', active && 'active')}
                    onClick={() => selectPalette(palette)}
                  >
                    <span className="palette-preview" style={{ background: isLight ? palette.lightTint : palette.darkTint }}>
                      <span className="palette-bar" style={{ background: palette.bar }} />
                      <span className="palette-bar short" />
                    </span>
                    <span>{palette.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="appearance-block">
            <div className="appearance-block-head">
              <div>
                <h4>Прозрачность</h4>
                <p className="muted small">Насколько плотные панели над фоном и размытие стекла</p>
              </div>
              {hasCustomBg && settings.backgroundFileName && (
                <div className="bg-mini-thumb" title="Текущий фон">
                  {settings.backgroundKind === 'video' ? (
                    <video src={api.backgroundUrl(settings.backgroundFileName)} muted loop autoPlay playsInline />
                  ) : (
                    <img src={api.backgroundUrl(settings.backgroundFileName)} alt="" />
                  )}
                </div>
              )}
            </div>

            <div className="pill-sliders-stack">
              <PillSlider
                label="Непрозрачность панелей"
                valueText={`${Math.round(Math.max(0.2, settings.panelOpacity) * 100)}%`}
                min={0.2}
                max={1}
                step={0.01}
                value={Math.max(0.2, settings.panelOpacity)}
                dataSetting="panelOpacity"
                onChange={(value) => void updateSettings({ panelOpacity: Math.max(0.2, value) })}
              />
              <PillSlider
                label="Размытие стекла"
                valueText={`${Math.round(settings.blurStrength)}px`}
                min={0}
                max={60}
                step={1}
                value={settings.blurStrength}
                dataSetting="blurStrength"
                onChange={(value) => void updateSettings({ blurStrength: value })}
              />
              <PillSlider
                label="Прозрачность окна (просвет)"
                valueText={`${Math.round(Math.max(0.2, settings.windowOpacity) * 100)}%`}
                min={0.2}
                max={1}
                step={0.01}
                value={Math.max(0.2, settings.windowOpacity)}
                dataSetting="windowOpacity"
                onChange={(value) => void updateSettings({ windowOpacity: Math.max(0.2, value) })}
              />
            </div>

            <div className="appearance-subrow">
              <span className="muted small">Подложка Windows</span>
              <div className="theme-pills" role="group" aria-label="Режим подложки окна">
                {(
                  [
                    ['acrylic', 'Акрил'],
                    ['blur', 'Блюр'],
                    ['mica', 'Mica'],
                    ['off', 'Плотно']
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    data-blur-mode={mode}
                    className={cn('pill-choice sm', settings.blurMode === mode && 'active')}
                    onClick={() => void updateSettings({ blurMode: mode })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Свой фон (GIF / фото / видео) + Прозрачность основного фона */}
          <div className="bg-upload-block">
            <div className="appearance-block-head">
              <div>
                <h4>Основной фон и просвет</h4>
                <p className="muted small">
                  {settings.backgroundFileName
                    ? `Активен: ${settings.backgroundKind === 'video' ? 'видео-фон' : 'изображение/GIF'}`
                    : settings.blurMode !== 'off' && settings.windowOpacity < 0.99
                      ? `Прозрачный фон включён (${Math.round(Math.max(0.2, settings.windowOpacity) * 100)}%) — видно рабочий стол и окна позади`
                      : 'Поставьте свой GIF/фото/видео или сделайте фон прозрачным с просветом на Windows'}
                </p>
              </div>
              <div className="bg-upload-row">
                <button
                  type="button"
                  data-action="toggleTransparentBg"
                  className={cn(
                    'btn sm',
                    settings.blurMode !== 'off' && settings.windowOpacity < 0.99 ? 'primary' : 'ghost'
                  )}
                  onClick={() => {
                    const isCurrentlyTransparent = settings.blurMode !== 'off' && settings.windowOpacity < 0.99;
                    if (isCurrentlyTransparent) {
                      void updateSettings({ blurMode: 'off', windowOpacity: 1 });
                    } else {
                      void updateSettings({
                        blurMode: settings.blurMode === 'off' ? 'acrylic' : settings.blurMode,
                        windowOpacity: Math.min(0.45, Math.max(0.2, settings.windowOpacity >= 0.95 ? 0.35 : settings.windowOpacity)),
                        panelOpacity: Math.min(0.55, Math.max(0.2, settings.panelOpacity))
                      });
                    }
                  }}
                >
                  <Icon.sparkles size={14} />
                  <span>
                    {settings.blurMode !== 'off' && settings.windowOpacity < 0.99
                      ? 'Прозрачный фон: вкл'
                      : 'Прозрачный фон'}
                  </span>
                </button>
                <label className="btn sm primary bg-upload-btn">
                  <Icon.download size={14} />
                  <span>{bgBusy ? 'Загрузка…' : settings.backgroundFileName ? 'Заменить' : 'Выбрать файл'}</span>
                  <input
                    type="file"
                    data-setting="backgroundFile"
                    accept=".gif,.png,.jpg,.jpeg,.webp,.mp4,.webm,image/*,video/mp4,video/webm"
                    disabled={bgBusy}
                    hidden
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = '';
                      if (!file) return;
                      setBgBusy(true);
                      void uploadBackground(file).finally(() => setBgBusy(false));
                    }}
                  />
                </label>
                {settings.backgroundFileName && (
                  <button
                    type="button"
                    className="btn ghost sm danger"
                    data-action="clearBackground"
                    disabled={bgBusy}
                    onClick={() => {
                      setBgBusy(true);
                      void clearBackground().finally(() => setBgBusy(false));
                    }}
                  >
                    <Icon.trash size={13} /> Сбросить
                  </button>
                )}
              </div>
            </div>

            {settings.blurMode !== 'off' && settings.windowOpacity < 0.99 && (
              <div className="pill-sliders-stack">
                <PillSlider
                  label="Прозрачность основного фона (просвет)"
                  valueText={`${Math.round(Math.max(0.2, settings.windowOpacity) * 100)}%`}
                  min={0.2}
                  max={0.95}
                  step={0.01}
                  value={Math.min(0.95, Math.max(0.2, settings.windowOpacity))}
                  dataSetting="mainBackgroundOpacity"
                  onChange={(value) => void updateSettings({ windowOpacity: Math.max(0.2, value) })}
                />
              </div>
            )}

            {hasCustomBg && (
              <div className="pill-sliders-stack">
                <PillSlider
                  label="Прозрачность своего фона"
                  valueText={`${Math.round((settings.backgroundOpacity ?? 0.65) * 100)}%`}
                  min={0}
                  max={1}
                  step={0.01}
                  value={settings.backgroundOpacity ?? 0.65}
                  dataSetting="backgroundOpacity"
                  onChange={(value) => void updateSettings({ backgroundOpacity: value })}
                />
                <PillSlider
                  label="Размытие своего фона"
                  valueText={`${Math.round(settings.backgroundBlur ?? 6)}px`}
                  min={0}
                  max={40}
                  step={1}
                  value={settings.backgroundBlur ?? 6}
                  dataSetting="backgroundBlur"
                  onChange={(value) => void updateSettings({ backgroundBlur: value })}
                />
              </div>
            )}
          </div>
        </section>

        {/* 2. Текст: категории шрифтов + Aa карточки + размер */}
        <section className="settings-section glass-surface">
          <h3>Текст</h3>
          <div className="appearance-block">
            <div className="appearance-block-head">
              <div>
                <h4>Шрифт</h4>
                <p className="muted small">Каким шрифтом написано всё приложение</p>
              </div>
              <div className="theme-pills" role="group" aria-label="Категория шрифта">
                {(Object.keys(FONT_GROUPS) as FontCategory[]).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    className={cn('pill-choice sm', fontCategory === cat && 'active')}
                    onClick={() => setFontCategory(cat)}
                  >
                    {FONT_GROUPS[cat].label}
                  </button>
                ))}
              </div>
            </div>
            <div className="font-cards-grid">
              {FONT_GROUPS[fontCategory].fonts.map((font) => (
                <button
                  key={font.value}
                  type="button"
                  className={cn('font-card', settings.fontFamily === font.value && 'active')}
                  style={{ fontFamily: `"${font.value}", sans-serif` }}
                  onClick={() => void updateSettings({ fontFamily: font.value })}
                >
                  <span className="font-card-aa">Aa</span>
                  <span className="font-card-name">{font.name}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="appearance-row">
            <div>
              <h4>Размер шрифта</h4>
              <p className="muted small">Текст и элементы станут крупнее или мельче</p>
            </div>
            <div className="theme-pills" role="group" aria-label="Размер шрифта">
              {FONT_SIZES.map((sz) => (
                <button
                  key={sz.value}
                  type="button"
                  className={cn('pill-choice sm', Math.round(settings.fontSize) === sz.value && 'active')}
                  onClick={() => void updateSettings({ fontSize: sz.value })}
                >
                  {sz.label}
                </button>
              ))}
            </div>
          </div>

          <label className="toggle">
            <input
              type="checkbox"
              checked={settings.reduceMotion}
              onChange={(event) => void updateSettings({ reduceMotion: event.target.checked })}
            />
            <span>Меньше анимаций</span>
          </label>
        </section>

        {/* 3. Микс, кэш и окно */}
        <section className="settings-section glass-surface">
          <h3>Микс, кэш и окно</h3>
          <PillSlider
            label="Новизна микса по умолчанию"
            valueText={`${Math.round(settings.novelty * 100)}%`}
            min={0}
            max={1}
            step={0.05}
            value={settings.novelty}
            onChange={(value) => void updateSettings({ novelty: value })}
          />
          <div className="field-row">
            <div className="field grow">
              <label>Лимит кэша, МБ</label>
              <input
                type="number"
                min={128}
                max={20480}
                step={128}
                value={settings.cacheLimitMb}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  if (value >= 128) void updateSettings({ cacheLimitMb: value });
                }}
              />
            </div>
            <div className="field narrow">
              <label>Кроссфейд, с</label>
              <input
                type="number"
                min={0}
                max={12}
                value={settings.crossfadeSec}
                onChange={(event) => void updateSettings({ crossfadeSec: Number(event.target.value) })}
              />
            </div>
          </div>
          <label className="toggle">
            <input
              type="checkbox"
              checked={settings.alwaysOnTop}
              onChange={(event) => {
                void updateSettings({ alwaysOnTop: event.target.checked });
                setAlwaysOnTop(event.target.checked);
              }}
            />
            <span>Поверх всех окон</span>
          </label>
          <label className="toggle">
            <input
              type="checkbox"
              checked={settings.startMinimized}
              onChange={(event) => void updateSettings({ startMinimized: event.target.checked })}
            />
            <span>Запускать свёрнутым в трей</span>
          </label>
        </section>

        {/* 4. Рабочие пространства и аккаунт */}
        <section className="settings-section glass-surface">
          <h3>Рабочие пространства</h3>
          <div className="workspace-save">
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Название раскладки"
              onKeyDown={(event) => {
                if (event.key === 'Enter') saveWorkspaceNow();
              }}
            />
            <button type="button" className="btn sm" onClick={saveWorkspaceNow} disabled={!name.trim()}>
              Сохранить
            </button>
          </div>
          <div className="workspace-list">
            {workspaces.length === 0 && <div className="muted small">Сохранённых раскладок пока нет</div>}
            {workspaces.map((workspace) => (
              <div key={workspace} className="workspace-row">
                <Icon.layout size={15} />
                <span className="ellipsis">{workspace}</span>
                <button
                  type="button"
                  className="icon-btn tiny"
                  title="Загрузить"
                  onClick={() => {
                    const loaded = loadWorkspace(workspace);
                    if (loaded) {
                      setLayout(() => loaded);
                      toast(`Раскладка «${workspace}» загружена`, 'success');
                    }
                  }}
                >
                  <Icon.play size={12} />
                </button>
                <button
                  type="button"
                  className="icon-btn tiny danger"
                  title="Удалить"
                  onClick={() => setWorkspaces(deleteWorkspace(workspace))}
                >
                  <Icon.trash size={13} />
                </button>
              </div>
            ))}
          </div>
          <div className="appearance-subrow">
            <button
              type="button"
              className="btn ghost sm"
              onClick={() => {
                setLayout(() => defaultLayout());
                toast('Раскладка сброшена', 'info');
              }}
            >
              <Icon.refresh size={14} /> Сбросить раскладку
            </button>
            <button type="button" className="btn ghost sm" onClick={() => void logout()}>
              <Icon.logout size={14} /> Отключить VK ({auth?.user?.fullName ?? 'нет'})
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
