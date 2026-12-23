import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react';
import { api, ApiError, streamUrl } from './api';
import { setAlwaysOnTop, setWindowAppearance } from './bridge';
import { glass } from './lib/liquid-glass';
import type { AppMe, AuthInfo, CatalogHome, LibraryResponse, Settings, Track } from './types';

interface Toast {
  id: number;
  message: string;
  kind: 'info' | 'error' | 'success';
}

interface AppContextValue {
  auth: AuthInfo | null;
  me: AppMe | null;
  loading: boolean;
  settings: Settings;
  fonts: string[];
  library: LibraryResponse | null;
  catalog: CatalogHome | null;
  likes: Set<string>;
  toasts: Toast[];
  refreshAuth: () => Promise<void>;
  refreshMe: () => Promise<void>;
  refreshLibrary: () => Promise<void>;
  refreshCatalog: () => Promise<void>;
  toggleLike: (trackKey: string) => Promise<void>;
  setAuth: (auth: AuthInfo) => void;
  logout: () => Promise<void>;
  logoutApp: () => Promise<void>;
  updateSettings: (patch: Partial<Settings>) => Promise<void>;
  uploadBackground: (file: File) => Promise<void>;
  clearBackground: () => Promise<void>;
  toast: (message: string, kind?: Toast['kind']) => void;
  dismissToast: (id: number) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export const DEFAULT_SETTINGS: Settings = {
  theme: 'dark',
  accent: '#ffffff',
  accentSecondary: '#a1a1aa',
  windowOpacity: 0.72,
  panelOpacity: 0.52,
  blurMode: 'acrylic',
  blurStrength: 28,
  glassSaturation: 1.2,
  texture: true,
  tintColor: '#0a0a0c',
  fontFamily: 'Segoe UI Variable Display',
  fontSize: 15,
  density: 'normal',
  reduceMotion: false,
  novelty: 0.5,
  crossfadeSec: 0,
  cacheLimitMb: 2048,
  startMinimized: false,
  alwaysOnTop: false,
  language: 'ru',
  backgroundFileName: null,
  backgroundKind: 'none',
  backgroundOpacity: 0.65,
  backgroundBlur: 6,
  transparentPanels: false
};

export function resolveTheme(theme: Settings['theme']): 'dark' | 'light' {
  if (theme === 'light') return 'light';
  if (theme === 'system') {
    return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  return 'dark';
}

export function computeAccentInk(hex: string): string {
  const clean = (hex || '').trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return '#ffffff';
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const lin = (c: number): number => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return lum > 0.42 ? '#09090b' : '#ffffff';
}

export function applySettings(settings: Settings): void {
  const root = document.documentElement;
  const resolvedTheme = resolveTheme(settings.theme);
  const safeWindowOpacity = Math.min(1, Math.max(0.2, settings.windowOpacity ?? 0.72));
  const safePanelOpacity = Math.min(1, Math.max(0.2, settings.panelOpacity ?? 0.52));
  const safeBlur = Math.min(40, Math.max(0, settings.blurStrength ?? 14));
  const safeSat = Math.min(2, Math.max(1, settings.glassSaturation ?? 1.45));
  const safeBgOpacity = Math.min(1, Math.max(0, settings.backgroundOpacity ?? 0.65));
  const safeBgBlur = Math.min(40, Math.max(0, settings.backgroundBlur ?? 6));
  const accentInk = computeAccentInk(settings.accent);
  const isTransparentBg = settings.blurMode !== 'off';

  root.style.setProperty('--accent', settings.accent);
  root.style.setProperty('--accent-2', settings.accentSecondary);
  root.style.setProperty('--accent-ink', accentInk);
  root.style.setProperty('--window-opacity', String(safeWindowOpacity));
  root.style.setProperty('--panel-opacity', String(safePanelOpacity));
  root.style.setProperty('--blur', `${safeBlur}px`);
  root.style.setProperty('--glass-sat', String(safeSat));
  // Bind live @millkivey/liquid-glass optical CSS variables
  root.style.setProperty('--glass-blur', String(Math.round(safeBlur * 0.45)));
  root.style.setProperty('--glass-saturate', String(safeSat));
  root.style.setProperty('--glass-accent', settings.accent);
  root.style.setProperty('--glass-tone', resolvedTheme);
  root.style.setProperty('--bg-media-opacity', String(safeBgOpacity));
  root.style.setProperty('--bg-media-blur', `${safeBgBlur}px`);
  root.style.setProperty('--texture-opacity', settings.texture ? '1' : '0');
  root.style.setProperty('--tint', settings.tintColor);
  root.style.setProperty('--ui-size', `${settings.fontSize}px`);
  root.style.setProperty('--font-ui', `"${settings.fontFamily}", "Segoe UI", sans-serif`);
  root.dataset.theme = resolvedTheme;
  root.dataset.density = settings.density;
  root.dataset.reduceMotion = settings.reduceMotion ? 'true' : 'false';
  root.dataset.texture = settings.texture ? 'on' : 'off';
  root.dataset.blur = settings.blurMode;
  root.dataset.transparentBg = isTransparentBg ? 'on' : 'off';
  root.dataset.transparentPanels = settings.transparentPanels ? 'on' : 'off';
  root.dataset.platform = navigator.userAgent.includes('WebView2') ? 'webview' : 'browser';

  // Refresh live Liquid Glass filters immediately when blur, theme, or accent changes
  requestAnimationFrame(() => {
    document
      .querySelectorAll('.lg-surface, .lg-tabs-bar, .lg-slider-control, .lg-scrubber-control, .lg-switch-control')
      .forEach((node) => {
        glass.get(node)?.refresh();
      });
  });

  setWindowAppearance({
    opacity: safeWindowOpacity,
    blurStrength: safeBlur,
    blurMode: settings.blurMode,
    tintColor: settings.tintColor,
    theme: resolvedTheme
  });
  setAlwaysOnTop(Boolean(settings.alwaysOnTop));
}

export function AppProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const [auth, setAuth] = useState<AuthInfo | null>(null);
  const [me, setMe] = useState<AppMe | null>(null);
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [fonts, setFonts] = useState<string[]>(['Segoe UI Variable Display', 'Segoe UI']);
  const [library, setLibrary] = useState<LibraryResponse | null>(null);
  const [catalog, setCatalog] = useState<CatalogHome | null>(null);
  const [likes, setLikes] = useState<Set<string>>(new Set());
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastSeq = useRef(0);

  const toast = useCallback((message: string, kind: Toast['kind'] = 'info') => {
    const id = ++toastSeq.current;
    setToasts((prev) => [...prev, { id, message, kind }].slice(-4));
    window.setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4600);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshAuth = useCallback(async () => {
    try {
      const info = await api.status();
      setAuth(info);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        // Cookie ещё не установлен: нативный хост откроет страницу с ?k=...
      }
      setAuth({ authenticated: false, demo: false, audioAvailable: false, provider: 'demo' });
    }
  }, []);

  const refreshMe = useCallback(async () => {
    try {
      const info = await api.me();
      if (!info.user) {
        setMe(null);
        setLikes(new Set());
        return;
      }
      setMe(info);
      try {
        const liked = await api.likes();
        setLikes(new Set(liked.keys));
      } catch {
        setLikes(new Set());
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) setMe(null);
    }
  }, []);

  const refreshCatalog = useCallback(async () => {
    try {
      setCatalog(await api.catalogHome(12));
    } catch {
      setCatalog(null);
    }
  }, []);

  const refreshLibrary = useCallback(async () => {
    try {
      if (auth?.authenticated) {
        setLibrary(await api.library());
        return;
      }
      const home = await api.catalogHome(24);
      setCatalog(home);
      setLibrary({
        tracks: home.tracks,
        playlists: [],
        recommendations: home.tracks,
        totalTracks: home.tracks.length,
        totalPlaylists: 0,
        counts: { tracks: home.tracks.length, playlists: 0, cached: 0 },
        albums: home.albums
      });
    } catch {
      setLibrary(null);
    }
  }, [auth?.authenticated]);

  const toggleLike = useCallback(async (trackKey: string) => {
    try {
      const result = await api.toggleLike(trackKey);
      setLikes((current) => {
        const next = new Set(current);
        if (result.liked) next.add(trackKey);
        else next.delete(trackKey);
        return next;
      });
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Не удалось сохранить лайк', 'error');
    }
  }, [toast]);

  useEffect(() => {
    void (async () => {
      try {
        const [settingsResult, fontsResult] = await Promise.allSettled([api.settings(), api.fonts()]);
        if (settingsResult.status === 'fulfilled') {
          setSettings(settingsResult.value);
          try { applySettings(settingsResult.value); } catch { /* ignore host bridge errors */ }
        } else {
          try { applySettings(DEFAULT_SETTINGS); } catch { /* ignore */ }
        }
        if (fontsResult.status === 'fulfilled') setFonts(fontsResult.value.fonts);
        await refreshAuth();
        await refreshMe();
        await refreshCatalog();
      } finally {
        setLoading(false);
      }
    })();
  }, [refreshAuth, refreshMe, refreshCatalog]);

  useEffect(() => {
    void refreshLibrary();
  }, [auth?.authenticated, me?.user.id, refreshLibrary]);

  useEffect(() => {
    if (!me) setLibrary(null);
  }, [me]);

  const logout = useCallback(async () => {
    await api.logout();
    setAuth({ authenticated: false, demo: false, audioAvailable: false, provider: 'demo' });
  }, []);

  const logoutApp = useCallback(async () => {
    await api.appLogout();
    setMe(null);
    setAuth({ authenticated: false, demo: false, audioAvailable: false, provider: 'demo' });
    setLibrary(null);
  }, []);

  const updateSettings = useCallback(
    async (patch: Partial<Settings>) => {
      setSettings((prev) => {
        const next = { ...prev, ...patch };
        applySettings(next);
        return next;
      });
      try {
        const saved = await api.saveSettings(patch);
        setSettings(saved);
        applySettings(saved);
      } catch (error) {
        toast(error instanceof Error ? error.message : 'Не удалось сохранить настройки', 'error');
      }
    },
    [toast]
  );

  const uploadBackground = useCallback(
    async (file: File) => {
      try {
        const saved = await api.uploadBackground(file);
        setSettings(saved);
        applySettings(saved);
        toast('Пользовательский фон установлен', 'success');
      } catch (error) {
        toast(error instanceof Error ? error.message : 'Не удалось загрузить фон', 'error');
      }
    },
    [toast]
  );

  const clearBackground = useCallback(async () => {
    try {
      const saved = await api.deleteBackground();
      setSettings(saved);
      applySettings(saved);
      toast('Пользовательский фон сброшен', 'info');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Не удалось сбросить фон', 'error');
    }
  }, [toast]);

  const value = useMemo<AppContextValue>(
    () => ({
      auth,
      me,
      loading,
      settings,
      fonts,
      library,
      catalog,
      likes,
      toasts,
      refreshAuth,
      refreshMe,
      refreshLibrary,
      refreshCatalog,
      toggleLike,
      setAuth,
      logout,
      logoutApp,
      updateSettings,
      uploadBackground,
      clearBackground,
      toast,
      dismissToast
    }),
    [auth, me, loading, settings, fonts, library, catalog, likes, toasts, refreshAuth, refreshMe, refreshLibrary, refreshCatalog, toggleLike, logout, logoutApp, updateSettings, uploadBackground, clearBackground, toast, dismissToast]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

interface PlayerContextValue {
  queue: Track[];
  index: number;
  current: Track | null;
  playing: boolean;
  position: number;
  duration: number;
  volume: number;
  contextLabel: string;
  playQueue: (tracks: Track[], start?: number, label?: string) => void;
  playTrack: (track: Track) => void;
  toggle: () => void;
  next: () => void;
  prev: () => void;
  seek: (seconds: number) => void;
  setVolume: (value: number) => void;
  enqueue: (tracks: Track[]) => void;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

export function PlayerProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [queue, setQueue] = useState<Track[]>([]);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(() => Number(localStorage.getItem('vkm.volume') ?? 0.8));
  const [contextLabel, setContextLabel] = useState('VK Mix');
  const current = queue[index] ?? null;
  const reportedPlay = useRef<string>('');
  const indexRef = useRef(0);
  const queueRef = useRef<Track[]>([]);
  queueRef.current = queue;
  indexRef.current = index;

  const audio = useCallback((): HTMLAudioElement => {
    if (!audioRef.current) {
      const element = new Audio();
      element.preload = 'auto';
      element.volume = Number(localStorage.getItem('vkm.volume') ?? 0.8);
      audioRef.current = element;
    }
    return audioRef.current;
  }, []);

  useEffect(() => {
    const element = audio();
    const onTime = () => setPosition(element.currentTime);
    const onMeta = () => setDuration(Number.isFinite(element.duration) ? element.duration : 0);
    const onEnd = () => {
      const track = queueRef.current[indexRef.current];
      if (track) void api.playEvent(track.key, 'complete', element.duration);
      const nextIndex = indexRef.current + 1;
      if (nextIndex < queueRef.current.length) {
        setIndex(nextIndex);
        setPlaying(true);
      } else {
        setPlaying(false);
      }
    };
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    element.addEventListener('timeupdate', onTime);
    element.addEventListener('loadedmetadata', onMeta);
    element.addEventListener('ended', onEnd);
    element.addEventListener('play', onPlay);
    element.addEventListener('pause', onPause);
    return () => {
      element.removeEventListener('timeupdate', onTime);
      element.removeEventListener('loadedmetadata', onMeta);
      element.removeEventListener('ended', onEnd);
      element.removeEventListener('play', onPlay);
      element.removeEventListener('pause', onPause);
    };
  }, [audio]);

  useEffect(() => {
    const element = audio();
    if (!current) {
      element.pause();
      element.removeAttribute('src');
      return;
    }
    element.src = streamUrl(current.key);
    setDuration(current.durationSec);
    // Источник меняем только при смене трека. Если менять его при каждом
    // изменении playing, пауза сбрасывает src и воспроизведение начинается
    // заново с нуля.
  }, [current, audio]);

  useEffect(() => {
    const element = audio();
    if (!current) return;
    if (playing) {
      void element.play().catch(() => setPlaying(false));
    } else {
      element.pause();
    }
  }, [playing, current, audio]);

  useEffect(() => {
    if (!current) return;
    if (reportedPlay.current !== current.key && playing) {
      reportedPlay.current = current.key;
      void api.playEvent(current.key, 'play', 0);
    }
  }, [current, playing]);

  useEffect(() => {
    if (!('mediaSession' in navigator) || !current) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: current.title,
      artist: current.artist,
      album: current.album ?? 'VK Music',
      artwork: current.photo ? [{ src: current.photo }] : []
    });
  }, [current]);

  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.setActionHandler('play', () => setPlaying(true));
    navigator.mediaSession.setActionHandler('pause', () => setPlaying(false));
    navigator.mediaSession.setActionHandler('nexttrack', () => nextRef.current());
    navigator.mediaSession.setActionHandler('previoustrack', () => prevRef.current());
    return () => {
      navigator.mediaSession.setActionHandler('play', null);
      navigator.mediaSession.setActionHandler('pause', null);
      navigator.mediaSession.setActionHandler('nexttrack', null);
      navigator.mediaSession.setActionHandler('previoustrack', null);
    };
  }, []);

  const playQueue = useCallback((tracks: Track[], start = 0, label = 'Очередь') => {
    if (tracks.length === 0) return;
    reportedPlay.current = '';
    setQueue(tracks);
    setIndex(Math.min(Math.max(start, 0), tracks.length - 1));
    setContextLabel(label);
    setPlaying(true);
  }, []);

  const playTrack = useCallback((track: Track) => {
    playQueue([track], 0, 'Сейчас играет');
  }, [playQueue]);

  const toggle = useCallback(() => {
    const element = audio();
    if (!current) return;
    if (element.paused) {
      void element.play().catch(() => setPlaying(false));
    } else {
      element.pause();
    }
  }, [audio, current]);

  const reportSkip = useCallback(() => {
    const element = audio();
    const track = queueRef.current[indexRef.current];
    if (track && element.currentTime > 2 && element.currentTime < (element.duration || track.durationSec) * 0.8) {
      void api.playEvent(track.key, 'skip', element.currentTime);
    }
  }, [audio]);

  const next = useCallback(() => {
    reportSkip();
    setIndex((i) => Math.min(i + 1, Math.max(queueRef.current.length - 1, 0)));
    setPlaying(true);
  }, [reportSkip]);

  const prev = useCallback(() => {
    const element = audio();
    if (element.currentTime > 5) {
      element.currentTime = 0;
      return;
    }
    reportSkip();
    setIndex((i) => Math.max(i - 1, 0));
    setPlaying(true);
  }, [reportSkip]);

  useEffect(() => {
    nextRef.current = next;
    prevRef.current = prev;
  }, [next, prev]);

  const seek = useCallback((seconds: number) => {
    const element = audio();
    element.currentTime = seconds;
    setPosition(seconds);
  }, [audio]);

  const setVolume = useCallback((value: number) => {
    const clamped = Math.min(1, Math.max(0, value));
    audio().volume = clamped;
    localStorage.setItem('vkm.volume', String(clamped));
    setVolumeState(clamped);
  }, [audio]);

  const enqueue = useCallback((tracks: Track[]) => {
    setQueue((prev) => [...prev, ...tracks]);
  }, []);

  const value = useMemo<PlayerContextValue>(
    () => ({
      queue,
      index,
      current,
      playing,
      position,
      duration,
      volume,
      contextLabel,
      playQueue,
      playTrack,
      toggle,
      next,
      prev,
      seek,
      setVolume,
      enqueue
    }),
    [queue, index, current, playing, position, duration, volume, contextLabel, playQueue, playTrack, toggle, next, prev, seek, setVolume, enqueue]
  );

  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}

const nextRef = { current: () => {} };
const prevRef = { current: () => {} };

export function usePlayer(): PlayerContextValue {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer must be used inside PlayerProvider');
  return ctx;
}
