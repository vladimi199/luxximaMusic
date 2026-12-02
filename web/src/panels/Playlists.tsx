import { useEffect, useState } from 'react';
import { api } from '../api';
import { useApp, usePlayer } from '../store';
import { Icon } from '../icons';
import { cn, plural } from '../format';
import { Cover, TrackList } from '../components/TrackList';
import type { Playlist } from '../types';

export function PlaylistsPanel(): React.JSX.Element {
  const { library, toast } = useApp();
  const player = usePlayer();
  const [selected, setSelected] = useState<string | null>(null);
  const [playlist, setPlaylist] = useState<Playlist | null>(null);
  const [loading, setLoading] = useState(false);

  const playlists = library?.playlists ?? [];

  useEffect(() => {
    if (!selected) {
      setPlaylist(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    api
      .playlist(selected)
      .then((data) => {
        if (!cancelled) setPlaylist(data);
      })
      .catch((error: unknown) => {
        if (!cancelled) toast(error instanceof Error ? error.message : 'Не удалось открыть плейлист', 'error');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selected, toast]);

  const open = (item: Playlist): void => {
    setSelected(item.key);
  };

  const removeTrack = async (trackKey: string): Promise<void> => {
    if (!playlist) return;
    try {
      const updated = await api.removeTrack(playlist.key, trackKey);
      setPlaylist(updated);
      toast('Трек удалён из плейлиста', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Не удалось удалить трек', 'error');
    }
  };

  const addCurrent = async (): Promise<void> => {
    if (!playlist || !player.current) return;
    try {
      const updated = await api.addTracks(playlist.key, [player.current.key]);
      setPlaylist(updated);
      toast('Трек добавлен в плейлист', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Не удалось добавить трек', 'error');
    }
  };

  if (selected) {
    return (
      <div className="panel">
        <header className="panel-header">
          <button type="button" className="icon-btn" onClick={() => setSelected(null)} title="Назад">
            <Icon.chevronDown size={17} style={{ transform: 'rotate(90deg)' }} />
          </button>
          <div className="panel-title">
            <span className="ellipsis">{playlist?.title ?? 'Плейлист'}</span>
            {playlist && <span className="count-pill">{playlist.tracks?.length ?? playlist.count}</span>}
          </div>
          <div className="panel-header-actions">
            <button type="button" className="icon-btn" onClick={() => void addCurrent()} title="Добавить текущий трек" disabled={!player.current || !playlist}>
              <Icon.plus size={16} />
            </button>
            <button
              type="button"
              className="btn primary sm"
              disabled={!playlist || (playlist.tracks?.length ?? 0) === 0}
              onClick={() => playlist && player.playQueue(playlist.tracks ?? [], 0, playlist.title)}
            >
              <Icon.play size={14} /> Играть
            </button>
          </div>
        </header>
        <div className="panel-scroll">
          {loading && <div className="loading-line">Загружаем плейлист…</div>}
          {playlist && (
            <div className="playlist-hero">
              <Cover track={{ photo: playlist.photo ?? undefined, title: playlist.title, genre: null, artist: playlist.title }} size={84} />
              <div>
                <h2>{playlist.title}</h2>
                <p>{playlist.description || 'Плейлист ВКонтакте'}</p>
                <span className="muted">
                  {playlist.tracks?.length ?? 0} {plural(playlist.tracks?.length ?? 0, 'трек', 'трека', 'треков')}
                </span>
              </div>
            </div>
          )}
          {playlist && (
            <TrackList
              tracks={playlist.tracks ?? []}
              activeKey={player.current?.key}
              playing={player.playing}
              onPlay={(_, index) => player.playQueue(playlist.tracks ?? [], index, playlist.title)}
              onAdd={(track) => player.enqueue([track])}
              onRemove={(track) => void removeTrack(track.key)}
              emptyText="В плейлисте пока нет треков"
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="panel">
      <header className="panel-header">
        <div className="panel-title">
          <Icon.queue size={17} />
          <span>Плейлисты</span>
          <span className="count-pill">{playlists.length}</span>
        </div>
      </header>
      <div className="panel-scroll">
        {playlists.length === 0 && <div className="empty-state">Плейлисты не найдены</div>}
        <div className="playlist-grid">
          {playlists.map((item) => (
            <button key={item.key} type="button" className="playlist-card" onClick={() => open(item)}>
              <Cover
                track={{ photo: item.photo ?? undefined, title: item.title, genre: null, artist: item.title }}
                size={64}
                className="playlist-cover"
              />
              <div className="playlist-card-body">
                <div className="ellipsis strong">{item.title}</div>
                {item.description && <div className="muted ellipsis">{item.description}</div>}
                <div className="muted small">
                  {item.count} {plural(item.count, 'трек', 'трека', 'треков')}
                </div>
              </div>
              <span className={cn('playlist-open')}>
                <Icon.play size={13} />
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
