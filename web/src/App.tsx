import { useCallback, useEffect, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { useApp, usePlayer, PlayerProvider } from './store';
import { Icon } from './icons';
import { cn } from './format';
import { AccountGate } from './AccountGate';
import { DotifyShell } from './DotifyShell';
import { SplashShapesCanvas } from './components/SplashShapesCanvas';
import { Dock } from './components/Dock';
import { NowPlaying } from './components/NowPlaying';
import { PANELS, PANEL_ORDER } from './panels';
import {
  addPanelToGroup,
  closePanel,
  defaultLayout,
  findPanel,
  focusFloat,
  listGroups,
  listWorkspaces,
  loadLayout,
  loadWorkspace,
  saveLayout,
  type LayoutState,
  type PanelId
} from './layout';
import { closeWindow, maximize, minimize, onHostMessage, setWindowOpacity, startDrag } from './bridge';

export function App(): React.JSX.Element {
  const { me, loading } = useApp();

  if (loading) {
    return (
      <div className="splash">
        <SplashShapesCanvas />
        <div className="splash-content">
          <img src="/logo.png" alt="" width={48} height={48} className="splash-logo" />
          <div className="splash-text">luxxima</div>
          <div className="splash-sub">Запускаем локальный сервер…</div>
        </div>
      </div>
    );
  }

  if (!me) {
    return (
      <MotionConfig reducedMotion="user">
        <AccountGate />
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <PlayerProvider>
        <DotifyShell />
      </PlayerProvider>
    </MotionConfig>
  );
}

export function Shell(): React.JSX.Element {
  const { auth, settings, toast, refreshAuth, toasts, dismissToast } = useApp();
  const player = usePlayer();
  const [layout, setLayoutState] = useState<LayoutState>(() => loadLayout());
  const [menuOpen, setMenuOpen] = useState(false);
  const [workspaces, setWorkspaces] = useState<string[]>(listWorkspaces());
  const [workspace, setWorkspace] = useState('');

  const setLayout = useCallback((updater: (current: LayoutState) => LayoutState) => {
    setLayoutState((current) => updater(current));
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => saveLayout(layout), 450);
    return () => window.clearTimeout(timer);
  }, [layout]);

  useEffect(() => {
    setWindowOpacity(settings.windowOpacity);
  }, [settings.windowOpacity]);

  useEffect(() => {
    const update = (): void => setWorkspaces(listWorkspaces());
    window.addEventListener('vkm-workspaces', update);
    return () => window.removeEventListener('vkm-workspaces', update);
  }, []);

  useEffect(() => {
    return onHostMessage((data) => {
      if (!data || typeof data !== 'object') return;
      const message = data as { type?: string; action?: string };
      if (message.type === 'auth-changed') void refreshAuth();
      if (message.type === 'workspace') setWorkspaces(listWorkspaces());
      if (message.type === 'command') {
        if (message.action === 'toggle') player.toggle();
        if (message.action === 'next') player.next();
        if (message.action === 'prev') player.prev();
      }
    });
  }, [refreshAuth, player]);

  const addPanel = useCallback(
    (panel: PanelId) => {
      setLayout((current) => {
        const docked = findPanel(current.root, panel);
        if (docked) {
          return {
            ...current,
            root: addPanelToGroup(current.root, docked.id, panel)
          };
        }
        const floating = current.floats.find((float) => float.panel === panel);
        if (floating) return focusFloat(current, floating.id);
        const target =
          findPanel(current.root, 'library')?.id ?? listGroups(current.root)[0]?.id;
        if (!target) return current;
        return { ...current, root: addPanelToGroup(current.root, target, panel) };
      });
      setMenuOpen(false);
    },
    [setLayout]
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      if (target && (target.closest('input, textarea, select, [contenteditable="true"]') || target.isContentEditable)) return;
      if (event.code === 'Space') {
        event.preventDefault();
        player.toggle();
      }
      if (event.ctrlKey && event.code === 'ArrowRight') {
        event.preventDefault();
        player.next();
      }
      if (event.ctrlKey && event.code === 'ArrowLeft') {
        event.preventDefault();
        player.prev();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [player]);

  const openPlayer = (): void => addPanel('player');
  const openSettings = (): void => addPanel('settings');

  const loadNamed = (name: string): void => {
    setWorkspace(name);
    if (!name) return;
    const saved = loadWorkspace(name);
    if (saved) {
      setLayout(() => saved);
      toast(`Раскладка «${name}» загружена`, 'success');
    }
  };

  const avatar = auth?.user?.photo;

  return (
    <div className={cn('app-shell', settings.blurMode === 'off' && 'no-blur')}>
      <header
        className="app-bar"
        onPointerDown={(event) => {
          if ((event.target as HTMLElement).closest('button, input, select, .panel-menu, .no-drag')) return;
          startDrag();
        }}
        onDoubleClick={(event) => {
          if ((event.target as HTMLElement).closest('button, input, select')) return;
          maximize();
        }}
      >
        <div className="bar-brand">
          <span className="mini-disc" />
          <span className="mini-name">VK Music</span>
        </div>

        <div className="bar-tools no-drag">
          <select
            className="workspace-select"
            value={workspace}
            onChange={(event) => loadNamed(event.target.value)}
            title="Рабочие пространства"
          >
            <option value="">Раскладка по умолчанию</option>
            {workspaces.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>

          <div className="panel-menu">
            <button type="button" className="icon-btn" onClick={() => setMenuOpen((open) => !open)} title="Добавить панель">
              <Icon.layout size={16} />
            </button>
            {menuOpen && (
              <>
                <div className="menu-backdrop" onClick={() => setMenuOpen(false)} />
                <div className="menu">
                  {PANEL_ORDER.map((panel) => {
                    const open = Boolean(findPanel(layout.root, panel)) || layout.floats.some((f) => f.panel === panel);
                    const PanelIcon = Icon[PANELS[panel].icon];
                    return (
                      <button
                        key={panel}
                        type="button"
                        className="menu-item"
                        onClick={() => addPanel(panel)}
                      >
                        <span className="menu-icon"><PanelIcon size={15} /></span>
                        <span className="menu-text">
                          <span>{PANELS[panel].title}</span>
                          <small>{PANELS[panel].hint}</small>
                        </span>
                        {open && <Icon.x size={13} />}
                      </button>
                    );
                  })}
                  <div className="menu-separator" />
                  <button
                    type="button"
                    className="menu-item"
                    onClick={() => {
                      setLayout(() => defaultLayout());
                      setMenuOpen(false);
                    }}
                  >
                    <span className="menu-icon"><Icon.refresh size={15} /></span>
                    <span className="menu-text"><span>Сбросить раскладку</span></span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        <div className="bar-spacer" />

        <div className="bar-status">
          <span className="status-tag">{auth?.demo ? 'демо' : 'online'}</span>
          <span>{auth?.demo ? 'Слушатель' : auth?.user?.firstName ?? 'VK'}</span>
        </div>

        <button type="button" className="avatar no-drag" onClick={openSettings} title="Аккаунт и настройки">
          {avatar ? <img src={avatar} alt="" /> : <span>{auth?.user?.firstName?.[0] ?? 'V'}</span>}
        </button>

        <div className="app-caption no-drag">
          <button type="button" onClick={minimize} title="Свернуть">
            <Icon.minimize size={15} />
          </button>
          <button type="button" onClick={maximize} title="Развернуть">
            <Icon.maximize size={13} />
          </button>
          <button type="button" className="close" onClick={closeWindow} title="Закрыть (свернётся в трей)">
            <Icon.x size={15} />
          </button>
        </div>
      </header>

      <main className="workspace">
        <Dock layout={layout} setLayout={setLayout} />
      </main>

      <NowPlaying onOpenPlayer={openPlayer} />

      <div className="toasts">
        {toasts.map((item) => (
          <div key={item.id} className={cn('toast', item.kind)} onClick={() => dismissToast(item.id)}>
            {item.kind === 'error' ? <Icon.x size={15} /> : item.kind === 'success' ? <Icon.play size={13} /> : <Icon.radio size={15} />}
            <span>{item.message}</span>
          </div>
        ))}
      </div>

      <CloseFloatShortcut layout={layout} setLayout={setLayout} />
    </div>
  );
}

function CloseFloatShortcut({ layout, setLayout }: { layout: LayoutState; setLayout: (updater: (current: LayoutState) => LayoutState) => void }): null {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      const target = event.target as HTMLElement | null;
      if (target && (target.closest('input, textarea, select') || target.isContentEditable)) return;
      const top = [...layout.floats].sort((a, b) => b.z - a.z)[0];
      if (top) setLayout((current) => closePanel(current, top.panel));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [layout.floats, setLayout]);
  return null;
}
