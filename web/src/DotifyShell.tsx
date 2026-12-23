import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { api } from './api';
import { Icon } from './icons';
import { cn, formatTime, plural } from './format';
import { useApp, usePlayer } from './store';
import { TrackList, Cover } from './components/TrackList';
import { DotMotionCanvas } from './components/DotMotionCanvas';
import { NowPlaying } from './components/NowPlaying';
import { ProfileView } from './panels/Profile';
import { VkProfileView } from './panels/VkProfile';
import { SettingsPanel } from './panels/Settings';
import { Dock } from './components/Dock';
import { loadLayout, saveLayout, type LayoutState } from './layout';
import { closeWindow, maximize, minimize, onHostMessage, openVkOAuth, startDrag } from './bridge';
import { GlassPanel, LiquidScrubber } from './components/LiquidGlass';
import { extractVkToken } from './lib/liquid-glass';
import type { CatalogAlbumDetail, MixItem, Playlist, Track } from './types';

type View = 'home' | 'search' | 'library' | 'playlists' | 'mix' | 'player' | 'album' | 'dock' | 'profile' | 'vk' | 'settings';

const NAV: { id: View; label: string; icon: keyof typeof Icon }[] = [
  { id: 'home', label: 'Главная', icon: 'music' },
  { id: 'search', label: 'Поиск', icon: 'search' },
  { id: 'library', label: 'Библиотека', icon: 'disc' },
  { id: 'playlists', label: 'Плейлисты', icon: 'queue' },
  { id: 'mix', label: 'VK Mix', icon: 'sparkles' },
  { id: 'player', label: 'Плеер', icon: 'play' }
];

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 6) return 'Доброй ночи';
  if (hour < 12) return 'Доброе утро';
  if (hour < 18) return 'Добрый день';
  return 'Добрый вечер';
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const list = map.get(k);
    if (list) list.push(item);
    else map.set(k, [item]);
  }
  return map;
}

export function DotifyShell(): React.JSX.Element {
  const { auth, me, library, catalog, settings, refreshAuth, toast, toggleLike } = useApp();
  const player = usePlayer();
  const [view, setView] = useState<View>('home');
  const [selectedPlaylist, setSelectedPlaylist] = useState<string | null>(null);
  const [playlist, setPlaylist] = useState<Playlist | null>(null);
  const [playlistLoading, setPlaylistLoading] = useState(false);
  const [playlistError, setPlaylistError] = useState<string | null>(null);
  const [layout, setLayout] = useState<LayoutState>(() => loadLayout());
  const [mix, setMix] = useState<MixItem[]>([]);
  const [mixLoading, setMixLoading] = useState(false);
  const [mixSource, setMixSource] = useState<'mixed' | 'likes' | 'vk'>('mixed');
  const [album] = useState<CatalogAlbumDetail | null>(null);

  const art = player.current?.photo
    ?? playlist?.photo
    ?? library?.playlists.find((p) => p.photo)?.photo
    ?? null;

  useEffect(() => {
    if (!library && !catalog) return;
    let alive = true;
    api.mix(16, settings.novelty)
      .then((result) => { if (alive) setMix(result.queue); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [library, catalog, settings.novelty]);

  useEffect(() => {
    if (!selectedPlaylist) {
      setPlaylist(null);
      setPlaylistLoading(false);
      setPlaylistError(null);
      return;
    }
    let alive = true;
    setPlaylist(null);
    setPlaylistLoading(true);
    setPlaylistError(null);
    api.playlist(selectedPlaylist)
      .then((data) => {
        if (alive) {
          setPlaylist(data);
          setPlaylistLoading(false);
        }
      })
      .catch((error: unknown) => {
        if (alive) {
          const message = error instanceof Error ? error.message : 'Не удалось открыть плейлист';
          setPlaylistError(message);
          setPlaylistLoading(false);
          toast(message, 'error');
        }
      });
    return () => { alive = false; };
  }, [selectedPlaylist, toast]);

  useEffect(() => {
    const timer = window.setTimeout(() => saveLayout(layout), 500);
    return () => window.clearTimeout(timer);
  }, [layout]);

  useEffect(() => {
    const off = onHostMessage((data) => {
      if ((data as { type?: string })?.type === 'auth-changed') {
        void refreshAuth();
      }
    });
    const onCommand = (event: Event): void => {
      const action = (event as CustomEvent<string>).detail;
      if (action === 'toggle') player.toggle();
      else if (action === 'next') player.next();
      else if (action === 'prev') player.prev();
    };
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, button, [contenteditable="true"]')) return;
      if (event.code === 'Space') {
        event.preventDefault();
        player.toggle();
      }
    };
    document.addEventListener('vkm-command', onCommand);
    document.addEventListener('keydown', onKey);
    return () => {
      off();
      document.removeEventListener('vkm-command', onCommand);
      document.removeEventListener('keydown', onKey);
    };
  }, [player, refreshAuth]);

  const openPlaylist = useCallback((key: string) => {
    setSelectedPlaylist(key);
    setView('playlists');
  }, []);

  const addToLocal = useCallback(async (track: Track) => {
    try {
      let list = (await api.appPlaylists()).playlists;
      if (list.length === 0) {
        await api.appCreatePlaylist('Мои треки');
        list = (await api.appPlaylists()).playlists;
      }
      await api.appAddToPlaylist(list[0].id, track.key);
      toast(`Добавлено в «${list[0].title}»`, 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Не удалось добавить трек', 'error');
    }
  }, [toast]);

  const play = useCallback((tracks: Track[], index = 0, label = 'Моя музыка') => {
    player.playQueue(tracks, index, label);
  }, [player]);

  const buildMix = useCallback(async (novelty: number, source: 'mixed' | 'likes' | 'vk' = mixSource) => {
    setMixSource(source);
    setMixLoading(true);
    try {
      const result = await api.mix(40, novelty, Math.floor(Math.random() * 100000), source);
      setMix(result.queue);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Не удалось собрать микс', 'error');
    } finally {
      setMixLoading(false);
    }
  }, [mixSource, toast]);

  const hasCustomBg = Boolean(
    settings.backgroundFileName &&
      (settings.backgroundKind === 'image' || settings.backgroundKind === 'video')
  );

  return (
    <div className={cn('dotify-shell', hasCustomBg && 'has-custom-bg')}>
      {hasCustomBg && settings.backgroundFileName ? (
        <div className="dotify-custom-bg" aria-hidden="true">
          {settings.backgroundKind === 'video' ? (
            <video
              key={settings.backgroundFileName}
              src={api.backgroundUrl(settings.backgroundFileName)}
              autoPlay
              loop
              muted
              playsInline
            />
          ) : (
            <img
              key={settings.backgroundFileName}
              src={api.backgroundUrl(settings.backgroundFileName)}
              alt=""
            />
          )}
        </div>
      ) : (
        <div className="dotify-bg" style={art ? { backgroundImage: `url("${art}")` } : undefined} />
      )}
      <div className="dotify-bg-tint" />

      <GlassPanel
        as="header"
        className="dotify-nav"
        options={{ bezel: 16, depth: 18, gap: 8, blur: Math.round((settings.blurStrength ?? 14) * 0.35), shine: 0.28, shade: 0.08 }}
        onMouseDown={(event) => {
          if (event.button !== 0) return;
          if ((event.target as HTMLElement).closest('button, input, a, select')) return;
          startDrag();
        }}
        onDoubleClick={(event) => {
          if ((event.target as HTMLElement).closest('button, input, a, select')) return;
          maximize();
        }}
      >
        <div className="nav-brand">
          <img src="/logo.png" alt="luxxima" className="nav-brand-logo" width={22} height={22} />
          <span>luxxima</span>
        </div>
        <nav className="top-nav" aria-label="Разделы">
          {NAV.map((item) => {
            const PanelIcon = Icon[item.icon];
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={cn('nav-btn', active && 'active')}
                title={item.label}
                aria-label={item.label}
                aria-current={active ? 'page' : undefined}
                onClick={() => {
                  if (item.id === 'playlists') setSelectedPlaylist(null);
                  setView(item.id);
                }}
              >
                {active && (
                  <motion.span
                    layoutId="top-nav-glass-pill"
                    className="nav-glass-pill"
                    transition={{ type: 'spring', stiffness: 460, damping: 34, mass: 0.7 }}
                    aria-hidden="true"
                  />
                )}
                <span className="nav-btn-content">
                  <PanelIcon size={17} />
                  <span>{item.label}</span>
                </span>
              </button>
            );
          })}
        </nav>
        <div className="nav-right">
          <button
            type="button"
            className={cn('dotify-status', view === 'vk' && 'active')}
            onClick={() => setView('vk')}
            title="VK-профиль"
            aria-label="VK"
          >
            {auth?.authenticated && !auth.demo ? 'VK online' : auth?.demo ? 'демо' : 'VK'}
          </button>
          <button
            type="button"
            className={cn('nav-avatar', view === 'profile' && 'active')}
            onClick={() => setView('profile')}
            title="Профиль приложения"
            aria-label="Профиль"
          >
            {auth?.user?.photo ? (
              <img src={auth.user.photo} alt="" />
            ) : (
              <span>{(me?.user?.displayName?.[0] ?? auth?.user?.firstName?.[0] ?? 'V').toUpperCase()}</span>
            )}
          </button>
          <button
            type="button"
            className={cn('nav-icon-pill', view === 'settings' && 'active')}
            onClick={() => setView('settings')}
            title="Настройки"
            aria-label="Настройки"
          >
            <Icon.settings size={16} />
          </button>
          <div className="dotify-caption">
            <button type="button" onClick={minimize} title="Свернуть"><Icon.minimize size={14} /></button>
            <button type="button" onClick={maximize} title="Развернуть"><Icon.maximize size={14} /></button>
            <button type="button" onClick={closeWindow} aria-label="Закрыть"><Icon.x size={14} /></button>
          </div>
        </div>
      </GlassPanel>

      <main className="dotify-main">
        <AnimatePresence mode="wait">
          <motion.section
            key={`${view}-${selectedPlaylist ?? ''}`}
            className="dotify-view"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          >
          {view === 'home' && (
            <HomeView
              mix={mix}
              onPlay={play}
              onOpenPlaylist={openPlaylist}
              onOpenMix={() => setView('mix')}
              onOpenLibrary={() => setView('library')}
            />
          )}

          {view === 'library' && (
            <LibraryView
              onPlay={play}
              onOpenPlaylist={openPlaylist}
              onLike={(track) => void toggleLike(track.key)}
              onAdd={(track) => void addToLocal(track)}
            />
          )}

          {view === 'playlists' && (
            selectedPlaylist ? (
              <PlaylistView
                playlist={playlist}
                loading={playlistLoading}
                error={playlistError}
                onBack={() => { setSelectedPlaylist(null); setPlaylist(null); setPlaylistError(null); }}
                onPlay={play}
              />
            ) : (
              <PlaylistsView onOpen={openPlaylist} />
            )
          )}

          {view === 'album' && (
            <AlbumView album={album} loading={!album} onBack={() => setView('home')} onPlay={play} />
          )}

          {view === 'search' && <SearchView onPlay={play} />}

          {view === 'mix' && (
            <MixView
              queue={mix}
              loading={mixLoading}
              source={mixSource}
              onChangeSource={(src) => void buildMix(settings.novelty, src)}
              onPlay={play}
              onRefresh={() => void buildMix(settings.novelty, mixSource)}
            />
          )}

          {view === 'player' && (
            <PlayerView onOpenMix={() => setView('mix')} />
          )}

          {view === 'dock' && (
            <div className="dotify-dock">
              <Dock layout={layout} setLayout={setLayout} />
            </div>
          )}

          {view === 'profile' && (
            <ProfileView
              onOpenVk={() => setView('vk')}
              onOpenSettings={() => setView('settings')}
              onOpenDock={() => setView('dock')}
              onPlayLikesMix={() => {
                setView('mix');
                void buildMix(settings.novelty, 'likes');
              }}
            />
          )}

          {view === 'vk' && <VkProfileView />}

          {view === 'settings' && (
            <div className="dotify-embed">
              <h1 className="dotify-embed-title">Настройки</h1>
              <VkConnect />
              <SettingsPanel layout={layout} setLayout={setLayout} />
            </div>
          )}
          </motion.section>
        </AnimatePresence>
      </main>

      <NowPlaying onOpenPlayer={() => setView('player')} />
    </div>
  );
}

function HomeView({
  mix,
  onPlay,
  onOpenPlaylist,
  onOpenMix,
  onOpenLibrary
}: {
  mix: MixItem[];
  onPlay: (tracks: Track[], index?: number, label?: string) => void;
  onOpenPlaylist: (key: string) => void;
  onOpenMix: () => void;
  onOpenLibrary: () => void;
}): React.JSX.Element {
  const { library, auth, catalog, me } = useApp();
  const baseTracks = library?.tracks?.length ? library.tracks : catalog?.tracks ?? [];
  const tracks = mix.map((item) => item.track);
  const hero = tracks[0] ?? baseTracks[0] ?? null;
  const picks = tracks.length ? tracks.slice(0, 6) : baseTracks.slice(0, 6);
  const fresh = baseTracks.slice(0, 6);
  const playlists = (library?.playlists ?? []).slice(0, 6);

  return (
    <div className="home-view">
      <div className="home-intro-row">
        <div className="home-intro">
          <p className="home-greeting">{greeting()}, {me?.user?.displayName ?? auth?.user?.firstName ?? 'слушатель'}</p>
          <h2>Звуки для вашего дня</h2>
          <p className="home-sub">Микс под ваш вкус, любимые плейлисты и новинки из VK Музыки.</p>
        </div>
        <div className="home-motion-wrap">
          <DotMotionCanvas />
        </div>
      </div>

      <div className="home-hero" onClick={hero ? () => onPlay(tracks, 0, 'VK Mix') : onOpenMix}>
        <div className="home-hero-art hero-mosaic">
          {tracks.slice(0, 3).map((track, index) => (
            <div key={track.key} className={cn('hero-tile', `tile-${index}`)}>
              <Cover track={track} size={172} />
            </div>
          ))}
          {tracks.length === 0 && <Icon.sparkles size={56} />}
        </div>
        <div className="home-hero-copy">
          <h3>VK Mix</h3>
          <p>{tracks.length ? `${tracks.length} треков, собранных по вашим лайкам, пропускам и любимым артистам` : 'Соберите первый микс из своей библиотеки'}</p>
          <div className="home-hero-actions">
            <button
              type="button"
              className="btn primary"
              onClick={(event) => { event.stopPropagation(); hero ? onPlay(tracks, 0, 'VK Mix') : onOpenMix(); }}
            >
              <Icon.play size={16} /> {hero ? 'Слушать' : 'Собрать'}
            </button>
            <button type="button" className="btn ghost" onClick={(event) => { event.stopPropagation(); onOpenMix(); }}>
              Обновить
            </button>
          </div>
        </div>
      </div>

      <section className="home-section">
        <div className="home-section-head">
          <h3>Для вас</h3>
          <button type="button" className="text-link" onClick={onOpenMix}>Открыть VK Mix <Icon.next size={13} /></button>
        </div>
        <div className="card-grid">
          {picks.map((track, index) => (
            <TrackCard
              key={track.key}
              track={track}
              label="VK Mix"
              onClick={() => onPlay(tracks, index, 'VK Mix')}
            />
          ))}
          {picks.length === 0 && [0, 1, 2, 3].map((i) => <div key={i} className="dotify-skeleton" />)}
        </div>
      </section>


      <section className="home-section">
        <div className="home-section-head">
          <h3>Недавно в библиотеке</h3>
          <button type="button" className="text-link" onClick={onOpenLibrary}>Вся музыка <Icon.next size={13} /></button>
        </div>
        <div className="card-grid">
          {fresh.map((track, index) => (
            <TrackCard
              key={track.key}
              track={track}
              label="Моя музыка"
              onClick={() => onPlay(library?.tracks ?? [], index, 'Моя музыка')}
            />
          ))}
        </div>
      </section>

      {playlists.length > 0 && (
        <section className="home-section">
          <div className="home-section-head">
            <h3>Плейлисты</h3>
            <button type="button" className="text-link" onClick={() => onOpenPlaylist(playlists[0].key)}>
              Все <Icon.next size={13} />
            </button>
          </div>
          <div className="playlist-grid">
            {playlists.map((item) => (
              <button
                key={item.key}
                type="button"
                className="playlist-card dotify-playlist"
                onClick={() => onOpenPlaylist(item.key)}
              >
                <PlaylistArt playlist={item} />
                <div className="playlist-card-body">
                  <strong>{item.title}</strong>
                  <span>{item.count} треков</span>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}


function VkConnect(): React.JSX.Element {
  const { auth, me, refreshAuth, refreshMe, refreshLibrary, logoutApp, toast } = useApp();
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);

  const handleTokenInput = (raw: string): void => {
    const extracted = extractVkToken(raw);
    if (raw.includes('access_token=') && extracted && extracted !== raw.trim()) {
      setToken(extracted);
      toast('Токен автоматически вырезан из ссылки VK', 'info');
      return;
    }
    setToken(raw);
  };

  const connect = async (): Promise<void> => {
    const clean = extractVkToken(token);
    if (!clean) return;
    setBusy(true);
    try {
      await api.token(clean);
      await refreshAuth();
      await refreshMe();
      await refreshLibrary();
      setToken('');
      toast('VK Музыка подключена: микс учитывает ваши лайки', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Не удалось подключить VK', 'error');
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async (): Promise<void> => {
    setBusy(true);
    try {
      await api.logout();
      await refreshAuth();
      await refreshLibrary();
      toast('VK отключена, каталог остаётся доступным', 'info');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
    <GlassPanel as="section" className="vk-connect" options={{ bezel: 18, depth: 20, gap: 8, shine: 0.24 }}>
      <div>
        <span className="dotify-kicker">VK Музыка</span>
        <h2>{auth?.authenticated ? 'Подключено' : 'Подключить VK ID или токен'}</h2>
        <p>
          {auth?.authenticated
            ? `${auth.demo ? 'Демо-аккаунт VK' : auth.user?.fullName ?? 'VK'} · лайки и плейлисты попадают в VK Mix`
            : 'Войдите через VK ID (токен перехватится сам) или вставьте ссылку/токен — лишнее обрежется автоматически.'}
        </p>
      </div>
      {auth?.authenticated ? (
        <button type="button" className="btn ghost" disabled={busy} onClick={() => void disconnect()}>Отключить VK</button>
      ) : (
        <div className="vk-connect-form">
          <input
            value={token}
            onChange={(e) => handleTokenInput(e.target.value)}
            placeholder="Вставьте ссылку blank.html#access_token=… или токен"
            type="password"
          />
          <button type="button" className="btn primary" disabled={busy || extractVkToken(token).length < 10} onClick={() => void connect()}>
            {busy ? 'Проверяем…' : 'Подключить'}
          </button>
          <button type="button" className="btn ghost" disabled={busy} onClick={openVkOAuth}>
            Войти через VK ID
          </button>
        </div>
      )}
    </GlassPanel>
    {me && (
      <button type="button" className="text-link account-logout" onClick={() => void logoutApp()}>
        Выйти из аккаунта {me.user.displayName}
      </button>
    )}
    </>
  );
}


function AlbumView({ album, loading, onBack, onPlay }: {
  album: CatalogAlbumDetail | null;
  loading: boolean;
  onBack: () => void;
  onPlay: (tracks: Track[], index?: number, label?: string) => void;
}): React.JSX.Element {
  const tracks = album?.tracks ?? [];
  const { likes, toggleLike } = useApp();
  return (
    <div className="view-stack">
      <button type="button" className="text-link back-link" onClick={onBack}><Icon.prev size={14} /> На главную</button>
      {loading ? <div className="dotify-skeleton tall" /> : album ? (
        <>
          <div className="playlist-hero">
            <span className="album-cover hero-cover" style={album.album.cover ? { backgroundImage: `url("${album.album.cover}")` } : undefined}>
              {!album.album.cover && <Icon.disc size={54} />}
            </span>
            <div>
              <span className="dotify-kicker">Альбом · Internet Archive</span>
              <h2>{album.album.title}</h2>
              <p>{album.album.creator ?? album.album.artist}{album.album.year ? ` · ${album.album.year}` : ''} · {tracks.length} треков</p>
              <button type="button" className="btn primary" disabled={tracks.length === 0} onClick={() => onPlay(tracks, 0, album.album.title)}><Icon.play size={16} /> Слушать</button>
            </div>
          </div>
          <TrackList tracks={tracks} onPlay={(_, index) => onPlay(tracks, index, album.album.title)} onLike={(t) => void toggleLike(t.key)} likedKeys={likes} emptyText="В альбоме нет треков" />
        </>
      ) : <div className="empty-state">Альбом не загрузился</div>}
    </div>
  );
}

function TrackCard({ track, label, onClick }: { track: Track; label: string; onClick: () => void }): React.JSX.Element {
  return (
    <button type="button" className="track-card" onClick={onClick}>
      <Cover track={track} size={168} />
      <span className="track-card-play"><Icon.play size={18} /></span>
      <strong title={track.title}>{track.title}</strong>
      <span title={`${track.artist} · ${label}`}>{track.artist}</span>
    </button>
  );
}

function PlaylistArt({ playlist }: { playlist: Playlist }): React.JSX.Element {
  return (
    <div
      className="playlist-art"
      style={playlist.photo ? { backgroundImage: `url("${playlist.photo}")` } : undefined}
    >
      {!playlist.photo && <span className="playlist-initial">{playlist.title.trim().charAt(0).toUpperCase() || '♪'}</span>}
    </div>
  );
}

function LibraryView({
  onPlay,
  onOpenPlaylist,
  onLike,
  onAdd
}: {
  onPlay: (tracks: Track[], index?: number, label?: string) => void;
  onOpenPlaylist: (key: string) => void;
  onLike: (track: Track) => void;
  onAdd: (track: Track) => void;
}): React.JSX.Element {
  const { library, likes, catalog } = useApp();
  const player = usePlayer();
  const [tab, setTab] = useState<'all' | 'tracks' | 'playlists' | 'albums' | 'artists'>('all');
  const tracks = library?.tracks?.length ? library.tracks : catalog?.tracks ?? [];
  const albums = useMemo(
    () => [...groupBy(tracks, (t) => t.album || 'Синглы').entries()],
    [tracks]
  );
  const artists = useMemo(
    () => [...groupBy(tracks, (t) => t.artist).entries()],
    [tracks]
  );

  return (
    <div className="view-stack">
      <div className="view-head">
        <h2>Библиотека</h2>
        <p>{tracks.length} треков, {library?.playlists.length ?? 0} плейлистов</p>
      </div>
      <div className="segmented-tabs" role="tablist">
        {([
          ['all', 'Все'],
          ['tracks', 'Треки'],
          ['playlists', 'Плейлисты'],
          ['albums', 'Альбомы'],
          ['artists', 'Исполнители']
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={cn('seg-tab', tab === id && 'active')}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'all' && (
        <div className="library-overview">
          <section className="library-block">
            <div className="library-block-head"><h3>Треки</h3><span>{tracks.length}</span></div>
            <TrackList
              tracks={tracks.slice(0, 6)}
              activeKey={player.current?.key}
              playing={player.playing}
              onPlay={(_, index) => onPlay(tracks, index, 'Моя музыка')}
              onLike={onLike}
              onAdd={onAdd}
              likedKeys={likes}
            />
          </section>

          <section className="library-block">
            <div className="library-block-head"><h3>Плейлисты</h3><span>{library?.playlists.length ?? 0}</span></div>
            <div className="playlist-grid">
              {(library?.playlists ?? []).slice(0, 6).map((item) => (
                <button key={item.key} type="button" className="playlist-card dotify-playlist" onClick={() => onOpenPlaylist(item.key)}>
                  <PlaylistArt playlist={item} />
                  <div className="playlist-card-body">
                    <strong>{item.title}</strong>
                    <span>{item.count} треков</span>
                  </div>
                </button>
              ))}
            </div>
          </section>

          <section className="library-block">
            <div className="library-block-head"><h3>Альбомы</h3><span>{albums.length}</span></div>
            <div className="card-grid">
              {albums.slice(0, 6).map(([album, list]) => (
                <button key={album} type="button" className="track-card" onClick={() => onPlay(list, 0, album)}>
                  <Cover track={list[0]} size={168} />
                  <span className="track-card-play"><Icon.play size={18} /></span>
                  <strong>{album}</strong>
                  <span>{list[0].artist}, {list.length} треков</span>
                </button>
              ))}
            </div>
          </section>

          <section className="library-block">
            <div className="library-block-head"><h3>Исполнители</h3><span>{artists.length}</span></div>
            <div className="artist-grid">
              {artists.slice(0, 8).map(([artist, list]) => (
                <button key={artist} type="button" className="artist-card" onClick={() => onPlay(list, 0, artist)}>
                  <Cover track={list[0]} size={92} className="round" />
                  <strong>{artist}</strong>
                  <span>{list.length} треков</span>
                </button>
              ))}
            </div>
          </section>
        </div>
      )}

      {tab === 'tracks' && (
        <TrackList
          tracks={tracks}
          activeKey={player.current?.key}
          playing={player.playing}
          onPlay={(_, index) => onPlay(tracks, index, 'Моя музыка')}
          onLike={onLike}
          onAdd={onAdd}
          likedKeys={likes}
          emptyText="В библиотеке пока нет треков"
        />
      )}

      {tab === 'playlists' && (
        <div className="playlist-grid">
          {(library?.playlists ?? []).map((item) => (
            <button
              key={item.key}
              type="button"
              className="playlist-card dotify-playlist"
              onClick={() => onOpenPlaylist(item.key)}
            >
              <PlaylistArt playlist={item} />
              <div className="playlist-card-body">
                <strong>{item.title}</strong>
                <span>{item.count} треков</span>
              </div>
            </button>
          ))}
        </div>
      )}

      {tab === 'albums' && (
        <div className="card-grid">
          {albums.map(([album, list]) => (
            <button key={album} type="button" className="track-card" onClick={() => onPlay(list, 0, album)}>
              <Cover track={list[0]} size={168} />
              <span className="track-card-play"><Icon.play size={18} /></span>
              <strong>{album}</strong>
              <span>{list[0].artist} · {list.length} треков</span>
            </button>
          ))}
        </div>
      )}

      {tab === 'artists' && (
        <div className="artist-grid">
          {artists.map(([artist, list]) => (
            <button key={artist} type="button" className="artist-card" onClick={() => onPlay(list, 0, artist)}>
              <Cover track={list[0]} size={92} className="round" />
              <strong>{artist}</strong>
              <span>{list.length} треков</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function PlaylistsView({ onOpen }: { onOpen: (key: string) => void }): React.JSX.Element {
  const { library, catalog, refreshLibrary, toast } = useApp();
  const { playQueue } = usePlayer();
  const playlists = library?.playlists ?? [];
  const [local, setLocal] = useState<{ id: number; key: string; title: string; count: number; tracks: string[] }[]>([]);
  const [title, setTitle] = useState('');

  const loadLocal = useCallback(async () => {
    try { setLocal((await api.appPlaylists()).playlists); } catch { setLocal([]); }
  }, []);

  useEffect(() => { void loadLocal(); }, [loadLocal]);

  const playLocal = (item: { title: string; tracks: string[] }): void => {
    const pool = [...(library?.tracks ?? []), ...(catalog?.tracks ?? [])];
    const byKey = new Map(pool.map((track) => [track.key, track]));
    const tracks = item.tracks.map((key) => byKey.get(key)).filter((track): track is Track => Boolean(track));
    if (tracks.length === 0) {
      toast('В плейлисте пока нет треков', 'info');
      return;
    }
    playQueue(tracks, 0, item.title);
  };

  const create = async (): Promise<void> => {
    const name = title.trim();
    if (!name) return;
    try {
      await api.appCreatePlaylist(name);
      setTitle('');
      await loadLocal();
      toast('Плейлист создан', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Не удалось создать плейлист', 'error');
    }
  };
  return (
    <div className="view-stack">
      <div className="view-head playlists-head">
        <div>
          <h2>Плейлисты</h2>
          <p>{playlists.length} {plural(playlists.length, 'плейлист', 'плейлиста', 'плейлистов')} из VK Музыки</p>
        </div>
        <button
          type="button"
          className="text-link"
          onClick={() => void refreshLibrary().then(() => toast('Библиотека обновлена', 'success'))}
        >
          <Icon.refresh size={14} /> Обновить
        </button>
      </div>
      <div className="local-playlist-head">
        <h3>Мои плейлисты</h3>
        <div className="local-playlist-create">
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Название плейлиста" onKeyDown={(e) => { if (e.key === 'Enter') void create(); }} />
          <button type="button" className="btn ghost" onClick={() => void create()}>Создать</button>
        </div>
      </div>
      <div className="playlist-grid">
        {local.map((item) => (
          <button key={item.key} type="button" className="playlist-card dotify-playlist" onClick={() => playLocal(item)}>
            <span className="playlist-art"><span className="playlist-initial">{item.title[0]?.toUpperCase() ?? '♫'}</span></span>
            <div className="playlist-card-body">
              <strong>{item.title}</strong>
              <span>{item.tracks.length} треков · локальный</span>
            </div>
          </button>
        ))}
        {local.length === 0 && <p className="muted small">Пока нет локальных плейлистов. Добавляйте треки кнопкой «+» в библиотеке.</p>}
      </div>
      <div className="playlist-grid">
        {playlists.map((item) => (
          <button key={item.key} type="button" className="playlist-card dotify-playlist" onClick={() => onOpen(item.key)}>
            <PlaylistArt playlist={item} />
            <div className="playlist-card-body">
              <strong>{item.title}</strong>
              <span>{item.count} треков</span>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

function PlaylistView({
  playlist,
  loading,
  error,
  onBack,
  onPlay
}: {
  playlist: Playlist | null;
  loading: boolean;
  error: string | null;
  onBack: () => void;
  onPlay: (tracks: Track[], index?: number, label?: string) => void;
}): React.JSX.Element {
  const { likes, toggleLike } = useApp();
  const player = usePlayer();
  const tracks = playlist?.tracks ?? [];
  return (
    <div className="view-stack">
      <button type="button" className="text-link back-link" onClick={onBack}>
        <Icon.prev size={14} /> Назад к плейлистам
      </button>
      {loading ? (
        <div className="dotify-skeleton tall" />
      ) : playlist ? (
        <>
          <div className="playlist-hero">
            <PlaylistArt playlist={playlist} />
            <div>
              <h2>{playlist.title}</h2>
              <p>{playlist.description || `${tracks.length || playlist.count} треков`}</p>
              <button
                type="button"
                className="btn primary"
                disabled={tracks.length === 0}
                onClick={() => onPlay(tracks, 0, playlist.title)}
              >
                <Icon.play size={16} /> Слушать
              </button>
            </div>
          </div>
          <TrackList
            tracks={tracks}
            activeKey={player.current?.key}
            playing={player.playing}
            onPlay={(_, index) => onPlay(tracks, index, playlist.title)}
            onLike={(track) => void toggleLike(track.key)}
            likedKeys={likes}
            emptyText="В этом плейлисте нет доступных треков"
          />
        </>
      ) : (
        <div className="empty-state">{error || 'Плейлист не загрузился'}</div>
      )}
    </div>
  );
}

function SearchView({ onPlay }: { onPlay: (tracks: Track[], index?: number, label?: string) => void }): React.JSX.Element {
  const { toast, auth, likes } = useApp();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Track[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const clean = query.trim();
    if (clean.length < 2) { setResults([]); return; }
    let alive = true;
    setLoading(true);
    const timer = window.setTimeout(() => {
      (auth?.authenticated ? api.search(clean, 0, 60) : api.catalogSearch(clean, 60))
        .then((data) => { if (alive) setResults(data.tracks); })
        .catch((error: unknown) => {
          if (alive) toast(error instanceof Error ? error.message : 'Поиск не удался', 'error');
        })
        .finally(() => { if (alive) setLoading(false); });
    }, 320);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [query, toast, auth?.authenticated]);

  return (
    <div className="view-stack">
      <div className="view-head">
        <h2>Поиск</h2>
        <p>Треки и альбомы из каталога Internet Archive и VK Музыки</p>
      </div>
      <div className="dotify-search">
        <Icon.search size={18} />
        <input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Что послушаем?"
          aria-label="Поиск"
        />
        {loading && <Icon.refresh size={16} className="spin" />}
      </div>
      {query.trim().length >= 2 ? (
        <TrackList
          tracks={results}
          onPlay={(_, index) => onPlay(results, index, `Поиск: ${query.trim()}`)}
          likedKeys={likes}
          emptyText={loading ? 'Ищем…' : 'Ничего не нашлось'}
        />
      ) : (
        <div className="empty-state">Введите минимум два символа</div>
      )}
    </div>
  );
}

function MixView({
  queue,
  loading,
  source,
  onChangeSource,
  onPlay,
  onRefresh
}: {
  queue: MixItem[];
  loading: boolean;
  source: 'mixed' | 'likes' | 'vk';
  onChangeSource: (src: 'mixed' | 'likes' | 'vk') => void;
  onPlay: (tracks: Track[], index?: number, label?: string) => void;
  onRefresh: () => void;
}): React.JSX.Element {
  const tracks = queue.map((item) => item.track);
  const label =
    source === 'likes'
      ? 'Микс по лайкам профиля'
      : source === 'vk'
        ? 'VK Mix (только VK)'
        : 'VK Mix';
  return (
    <div className="view-stack">
      <div className="mix-hero">
        <div>
          <h2>{label}</h2>
          <p>{queue.length} треков: подбор по лайкам профиля, трекам VK, похожим артистам и новизне.</p>
          <div className="theme-pills mix-source-pills" role="group" aria-label="Источник микса">
            {(
              [
                ['mixed', 'Профиль + VK'],
                ['likes', 'По лайкам профиля'],
                ['vk', 'Только VK']
              ] as const
            ).map(([id, text]) => (
              <button
                key={id}
                type="button"
                className={cn('pill-choice sm', source === id && 'active')}
                onClick={() => onChangeSource(id)}
              >
                {text}
              </button>
            ))}
          </div>
        </div>
        <div className="mix-hero-actions">
          <button type="button" className="btn primary" disabled={!tracks.length} onClick={() => onPlay(tracks, 0, label)}>
            <Icon.play size={16} /> Играть
          </button>
          <button type="button" className="btn ghost" onClick={onRefresh}>
            <Icon.refresh size={15} className={cn(loading && 'spin')} /> Новый микс
          </button>
        </div>
      </div>
      <div className="mix-list-dotify">
        {queue.map((item, index) => (
          <button
            key={item.track.key}
            type="button"
            className="mix-card-row"
            onClick={() => onPlay(tracks, index, 'VK Mix')}
          >
            <span className="mix-index">{String(index + 1).padStart(2, '0')}</span>
            <Cover track={item.track} size={44} />
            <span className="mix-card-main">
              <strong>{item.track.title}</strong>
              <small>{item.track.artist}</small>
            </span>
            <span className="mix-reason">{item.reason}</span>
            <span className="mix-duration">{formatTime(item.track.durationSec)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function PlayerView({ onOpenMix }: { onOpenMix: () => void }): React.JSX.Element {
  const player = usePlayer();
  const current = player.current;
  const queue = player.queue;
  if (!current) {
    return (
      <div className="player-empty">
        <Icon.music size={44} />
        <h2>Тишина</h2>
        <p>Выберите трек в библиотеке или соберите VK Mix.</p>
        <button type="button" className="btn primary" onClick={onOpenMix}><Icon.sparkles size={16} /> Собрать микс</button>
      </div>
    );
  }

  return (
    <div className="player-view">
      <div className="player-stage">
        <Cover track={current} size={288} />
        <div className="player-meta">
          <span className="dotify-kicker">Сейчас играет</span>
          <h2>{current.title}</h2>
          <p>{current.artist}{current.album ? ` · ${current.album}` : ''}</p>
          <div className="player-time">
            <span>{formatTime(player.position)}</span>
            <LiquidScrubber
              min={0}
              max={Math.max(1, player.duration)}
              step={0.5}
              value={Math.min(player.position, player.duration || 1)}
              onChange={(val) => player.seek(val)}
              ariaLabel="Позиция"
              className="player-scrubber"
            />
            <span>{formatTime(player.duration)}</span>
          </div>
          <div className="player-controls">
            <button type="button" className="icon-btn" onClick={player.prev} title="Предыдущий"><Icon.prev size={20} /></button>
            <button type="button" className="player-play" onClick={player.toggle} title={player.playing ? 'Пауза' : 'Играть'}>
              {player.playing ? <Icon.pause size={24} /> : <Icon.play size={24} />}
            </button>
            <button type="button" className="icon-btn" onClick={player.next} title="Следующий"><Icon.next size={20} /></button>
          </div>
          <div className="player-volume">
            <Icon.volume size={16} />
            <LiquidScrubber
              min={0}
              max={1}
              step={0.01}
              value={player.volume}
              onChange={(val) => player.setVolume(val)}
              ariaLabel="Громкость"
              className="player-vol-scrubber"
            />
          </div>
        </div>
      </div>

      <aside className="player-queue">
        <div className="player-queue-head">
          <h3>Очередь</h3>
          <span>{queue.length} треков</span>
        </div>
        <div className="player-queue-list">
          {queue.map((track, index) => (
            <button
              key={`${track.key}-${index}`}
              type="button"
              className={cn('queue-row', index === player.index && 'active')}
              onClick={() => player.playQueue(queue, index, player.contextLabel)}
            >
              <span className="queue-index">{index === player.index ? <Icon.volume size={13} /> : index + 1}</span>
              <Cover track={track} size={34} />
              <span className="queue-main">
                <strong>{track.title}</strong>
                <small>{track.artist}</small>
              </span>
              <span className="queue-duration">{formatTime(track.durationSec)}</span>
            </button>
          ))}
        </div>
      </aside>
    </div>
  );
}
