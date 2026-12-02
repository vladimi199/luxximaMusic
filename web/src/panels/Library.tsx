import { useMemo, useState } from 'react';
import { api } from '../api';
import { useApp, usePlayer } from '../store';
import { Icon } from '../icons';
import { cn } from '../format';
import { TrackList } from '../components/TrackList';
import type { Track } from '../types';

export function LibraryPanel(): React.JSX.Element {
  const { library, refreshLibrary, toast, auth } = useApp();
  const player = usePlayer();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'default' | 'title' | 'artist'>('default');
  const [liked, setLiked] = useState<Set<string>>(new Set());
  const [refreshing, setRefreshing] = useState(false);

  const tracks = useMemo(() => {
    const list = library?.tracks ?? [];
    const needle = query.trim().toLowerCase();
    const filtered = needle
      ? list.filter(
          (track) =>
            track.title.toLowerCase().includes(needle) ||
            track.artist.toLowerCase().includes(needle) ||
            (track.album ?? '').toLowerCase().includes(needle)
        )
      : list;
    if (sort === 'title') return [...filtered].sort((a, b) => a.title.localeCompare(b.title, 'ru'));
    if (sort === 'artist') return [...filtered].sort((a, b) => a.artist.localeCompare(b.artist, 'ru'));
    return filtered;
  }, [library, query, sort]);

  const refresh = async (): Promise<void> => {
    setRefreshing(true);
    await refreshLibrary();
    setRefreshing(false);
    toast('Библиотека обновлена', 'success');
  };

  const toggleLike = (track: Track): void => {
    const isLiked = liked.has(track.key);
    setLiked((prev) => {
      const next = new Set(prev);
      if (isLiked) next.delete(track.key);
      else next.add(track.key);
      return next;
    });
    void api.playEvent(track.key, isLiked ? 'unlike' : 'like');
  };

  return (
    <div className="panel">
      <header className="panel-header">
        <div className="panel-title">
          <Icon.music size={17} />
          <span>Моя музыка</span>
          <span className="count-pill">{library?.tracks.length ?? 0}</span>
        </div>
        <div className="panel-header-actions">
          <button type="button" className="icon-btn" onClick={() => void refresh()} title="Обновить" disabled={refreshing}>
            <Icon.refresh size={16} className={cn(refreshing && 'spin')} />
          </button>
          <button
            type="button"
            className="btn primary sm"
            onClick={() => player.playQueue(tracks, 0, 'Моя музыка')}
            disabled={tracks.length === 0}
          >
            <Icon.play size={14} /> Слушать всё
          </button>
        </div>
      </header>

      <div className="panel-toolbar">
        <label className="search-field">
          <Icon.search size={15} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Фильтр по трекам…"
          />
          {query && (
            <button type="button" className="icon-btn tiny" onClick={() => setQuery('')} title="Очистить">
              <Icon.x size={13} />
            </button>
          )}
        </label>
        <div className="segmented">
          {(['default', 'title', 'artist'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              className={cn(sort === mode && 'active')}
              onClick={() => setSort(mode)}
            >
              {mode === 'default' ? 'Как в VK' : mode === 'title' ? 'По названию' : 'По артисту'}
            </button>
          ))}
        </div>
      </div>

      {!auth?.audioAvailable && auth?.authenticated && auth.warning && (
        <div className="notice warn">{auth.warning}</div>
      )}

      <div className="panel-scroll">
        <TrackList
          tracks={tracks}
          activeKey={player.current?.key}
          playing={player.playing}
          onPlay={(_, index) => player.playQueue(tracks, index, 'Моя музыка')}
          onAdd={(track) => {
            player.enqueue([track]);
            toast(`«${track.title}» добавлен в очередь`, 'success');
          }}
          onLike={toggleLike}
          likedKeys={liked}
          emptyText={query ? 'Ничего не найдено' : 'Библиотека пуста. Войдите в VK или включите демо-режим.'}
        />
      </div>
    </div>
  );
}
