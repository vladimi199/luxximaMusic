import { useState } from 'react';
import { useApp } from '../store';
import { Icon } from '../icons';
import { cn } from '../format';
import { setAlwaysOnTop } from '../bridge';
import {
  defaultLayout,
  deleteWorkspace,
  listWorkspaces,
  loadWorkspace,
  saveWorkspace,
  type PanelProps
} from '../layout';

const ACCENTS = ['#9be56a', '#2f6bff', '#4ade80', '#39d2b0', '#e0b15a', '#e06a4f', '#f4f1e9'];

const THEMES = [
  { id: 'glass', name: 'Жидкое стекло', hint: 'тёмный сланец, блюр', swatch: 'linear-gradient(135deg,#1b2740,#9be56a)', accent: '#9be56a', secondary: '#4ade80', font: 'Segoe UI Variable Display' },
  { id: 'frost', name: 'Мороз', hint: 'светлое стекло', swatch: 'linear-gradient(135deg,#f4f8ff,#7fb0ff)', accent: '#2f6bff', secondary: '#7d5cff', font: 'Candara' },
  { id: 'paper', name: 'Бумага', hint: 'печатный стиль', swatch: 'linear-gradient(135deg,#f4f1e9,#1b1bff)', accent: '#1b1bff', secondary: '#e8331f', font: 'Candara' },
  { id: 'noir', name: 'Нуар', hint: 'чёрный янтарь', swatch: 'linear-gradient(135deg,#111,#e0b15a)', accent: '#e0b15a', secondary: '#f06d4f', font: 'Segoe UI Variable Display' }
] as const;

export function SettingsPanel({ layout, setLayout }: PanelProps): React.JSX.Element {
  const { settings, fonts, updateSettings, uploadBackground, clearBackground, auth, logout, toast } = useApp();
  const [workspaces, setWorkspaces] = useState<string[]>(listWorkspaces());
  const [name, setName] = useState('');
  const [bgBusy, setBgBusy] = useState(false);

  const saveWorkspaceNow = (): void => {
    const clean = name.trim();
    if (!clean) return;
    setWorkspaces(saveWorkspace(clean, layout));
    setName('');
    toast(`Рабочее пространство «${clean}» сохранено`, 'success');
  };

  return (
    <div className="panel settings-panel">
      <header className="panel-header">
        <div className="panel-title">
          <Icon.settings size={17} />
          <span>Настройки</span>
        </div>
      </header>

      <div className="panel-scroll">
        <div className="settings-specimen">
          <span className="specimen-a" aria-hidden>Aa</span>
          <span className="specimen-meta">
            <span>{settings.fontFamily}</span>
            <span>{settings.fontSize} px</span>
          </span>
          <span className="specimen-accent" style={{ background: settings.accent }} aria-hidden />
        </div>

        <div className="settings-themes" role="group" aria-label="Тема оформления">
          {THEMES.map((theme) => (
            <button
              key={theme.id}
              type="button"
              className={cn('theme-card', settings.theme === theme.id && 'active')}
              onClick={() => void updateSettings({ theme: theme.id, accent: theme.accent, accentSecondary: theme.secondary, fontFamily: theme.font })}
            >
              <span className="theme-card-swatch" style={{ background: theme.swatch }} />
              <span>{theme.name}</span>
              <small>{theme.hint}</small>
            </button>
          ))}
        </div>

        <section className="settings-section">
          <h3>Оформление</h3>
          <div className="field">
            <label>Акцент</label>
            <div className="swatches">
              {ACCENTS.map((color) => (
                <button
                  key={color}
                  type="button"
                  className={cn('swatch', settings.accent === color && 'active')}
                  style={{ background: color }}
                  onClick={() => void updateSettings({ accent: color })}
                  title={color}
                />
              ))}
              <input
                type="color"
                value={settings.accent}
                onChange={(event) => void updateSettings({ accent: event.target.value })}
                title="Свой цвет"
              />
            </div>
          </div>

          <div className="field">
            <label>
              Размытие стекла <span className="muted">{Math.round(settings.blurStrength)} px</span>
            </label>
            <input
              type="range"
              min={0}
              max={60}
              step={1}
              value={settings.blurStrength}
              onChange={(event) => void updateSettings({ blurStrength: Number(event.target.value) })}
            />
          </div>

          <div className="field">
            <label>
              Прозрачность панелей <span className="muted">{Math.round(settings.panelOpacity * 100)}%</span>
            </label>
            <input
              type="range"
              min={0.12}
              max={1}
              step={0.01}
              value={settings.panelOpacity}
              onChange={(event) => void updateSettings({ panelOpacity: Number(event.target.value) })}
            />
          </div>

          <div className="field">
            <label>
              Прозрачность матового фона окна <span className="muted">{Math.round(Math.max(0.2, settings.windowOpacity) * 100)}%</span>
            </label>
            <input
              type="range"
              data-setting="windowOpacity"
              min={0.2}
              max={1}
              step={0.01}
              value={Math.max(0.2, settings.windowOpacity)}
              onChange={(event) => void updateSettings({ windowOpacity: Math.max(0.2, Number(event.target.value)) })}
            />
            <div className="muted tiny">
              Меняет плотность матового стекла и просвет окон позади (минимум 20%, текст всегда чёткий).
            </div>
          </div>

          <div className="field">
            <label>Режим подложки окна</label>
            <div className="segmented" role="group" aria-label="Режим подложки окна">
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
                  className={cn(settings.blurMode === mode && 'active')}
                  onClick={() => void updateSettings({ blurMode: mode })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-upload-block">
            <div className="field">
              <label>Свой фон (GIF, фото или видео)</label>
              <div className="bg-upload-row">
                <label className="btn sm bg-upload-btn">
                  <Icon.download size={14} />
                  <span>{bgBusy ? 'Загрузка…' : settings.backgroundFileName ? 'Заменить файл' : 'Выбрать GIF / фото / видео'}</span>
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
                    <Icon.trash size={13} /> Сбросить фон
                  </button>
                )}
              </div>
              <div className="muted tiny">
                {settings.backgroundFileName
                  ? `Активен: ${settings.backgroundKind === 'video' ? 'видео-фон' : 'изображение/GIF'} (${settings.backgroundFileName})`
                  : 'Поддерживаются GIF, PNG, JPG, WebP, MP4 и WebM (до 50 МБ).'}
              </div>
            </div>

            <div className="field">
              <label>
                Прозрачность своего фона <span className="muted">{Math.round((settings.backgroundOpacity ?? 0.65) * 100)}%</span>
              </label>
              <input
                type="range"
                data-setting="backgroundOpacity"
                min={0}
                max={1}
                step={0.01}
                value={settings.backgroundOpacity ?? 0.65}
                onChange={(event) => void updateSettings({ backgroundOpacity: Number(event.target.value) })}
              />
              <div className="muted tiny">
                Уменьшите значение, чтобы сквозь GIF/фото просвечивал рабочий стол и окна позади.
              </div>
            </div>

            <div className="field">
              <label>
                Размытие своего фона <span className="muted">{Math.round(settings.backgroundBlur ?? 6)} px</span>
              </label>
              <input
                type="range"
                data-setting="backgroundBlur"
                min={0}
                max={40}
                step={1}
                value={settings.backgroundBlur ?? 6}
                onChange={(event) => void updateSettings({ backgroundBlur: Number(event.target.value) })}
              />
            </div>
          </div>

          <div className="field">
            <label>
              Насыщенность стекла <span className="muted">{Math.round(settings.glassSaturation * 100)}%</span>
            </label>
            <input
              type="range"
              min={1}
              max={2}
              step={0.05}
              value={settings.glassSaturation}
              onChange={(event) => void updateSettings({ glassSaturation: Number(event.target.value) })}
            />
          </div>

          <label className="toggle">
            <input
              type="checkbox"
              checked={settings.texture}
              onChange={(event) => void updateSettings({ texture: event.target.checked })}
            />
            <span>Зерно и текстура стекла</span>
          </label>

          <div className="field-row">
            <div className="field grow">
              <label>Шрифт</label>
              <select value={settings.fontFamily} onChange={(event) => void updateSettings({ fontFamily: event.target.value })}>
                {fonts.map((font) => (
                  <option key={font} value={font}>
                    {font}
                  </option>
                ))}
              </select>
            </div>
            <div className="field narrow">
              <label>Размер</label>
              <input
                type="number"
                min={12}
                max={22}
                value={settings.fontSize}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  if (value >= 12 && value <= 22) void updateSettings({ fontSize: value });
                }}
              />
            </div>
          </div>

          <div className="field-row">
            <div className="field grow">
              <label>Плотность</label>
              <div className="segmented">
                {(['compact', 'normal', 'comfortable'] as const).map((density) => (
                  <button
                    key={density}
                    type="button"
                    className={cn(settings.density === density && 'active')}
                    onClick={() => void updateSettings({ density })}
                  >
                    {density === 'compact' ? 'Плотно' : density === 'normal' ? 'Обычно' : 'Просторно'}
                  </button>
                ))}
              </div>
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

        <section className="settings-section">
          <h3>Микс и кэш</h3>
          <div className="field">
            <label>
              Новизна микса по умолчанию <span className="muted">{Math.round(settings.novelty * 100)}%</span>
            </label>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.novelty}
              onChange={(event) => void updateSettings({ novelty: Number(event.target.value) })}
            />
          </div>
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
        </section>

        <section className="settings-section">
          <h3>Окно</h3>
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
          <p className="muted small">
            Приложение продолжает играть в фоне при закрытии окна, плеер остаётся в трее.
          </p>
        </section>

        <section className="settings-section">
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
        </section>

        <section className="settings-section">
          <h3>Аккаунт</h3>
          <div className="account-row">
            <div>
              <div className="strong">{auth?.user?.fullName ?? 'Не выполнен вход'}</div>
              <div className="muted small">
                {auth?.demo ? 'Демо-режим' : auth?.provider === 'oAuth' ? 'VK OAuth' : auth?.provider === 'password' ? 'VK по телефону' : auth?.provider === 'manualToken' ? 'Ручной токен' : 'неизвестно'}
              </div>
            </div>
            <button type="button" className="btn ghost sm" onClick={() => void logout()}>
              <Icon.logout size={14} /> Выйти
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
