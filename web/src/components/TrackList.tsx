import { Icon } from '../icons';
import { cn, formatTime } from '../format';
import type { Track } from '../types';

export function Cover({
  track,
  size = 44,
  className
}: {
  track?: Pick<Track, 'photo' | 'title' | 'genre' | 'artist'> | null;
  size?: number;
  className?: string;
}): React.JSX.Element {
  return (
    <div
      className={cn('cover', className)}
      style={{
        width: size,
        height: size,
        backgroundImage: track?.photo ? `url("${track.photo}")` : undefined,
        backgroundSize: track?.photo ? 'cover' : undefined
      }}
      aria-hidden
    >
      {!track?.photo && (
        <span className="cover-initial" style={{ fontSize: Math.max(12, Math.round(size * 0.4)) }}>
          {track?.title?.trim().charAt(0).toUpperCase() || '♪'}
        </span>
      )}
    </div>
  );
}

export function TrackList({
  tracks,
  activeKey,
  playing,
  onPlay,
  onAdd,
  onLike,
  likedKeys,
  onRemove,
  compact,
  emptyText = 'Здесь пока нет треков'
}: {
  tracks: Track[];
  activeKey?: string | null;
  playing?: boolean;
  onPlay: (track: Track, index: number) => void;
  onAdd?: (track: Track) => void;
  onLike?: (track: Track) => void;
  likedKeys?: Set<string>;
  onRemove?: (track: Track) => void;
  compact?: boolean;
  emptyText?: string;
}): React.JSX.Element | null {
  if (tracks.length === 0) {
    return emptyText ? <div className="empty-state">{emptyText}</div> : null;
  }

  return (
    <div className={cn('track-list', compact && 'compact')}>
      {tracks.map((track, index) => {
        const active = activeKey === track.key;
        return (
          <div
            key={`${track.key}-${index}`}
            className={cn('track-row', active && 'is-active')}
            onClick={(event) => {
              if ((event.target as HTMLElement).closest('button, input, a')) return;
              onPlay(track, index);
            }}
          >
            <button
              type="button"
              className="track-play"
              onClick={() => onPlay(track, index)}
              title={active && playing ? 'Пауза' : 'Играть'}
            >
              {active && playing ? <Icon.pause size={15} /> : <Icon.play size={15} />}
            </button>
            <span className="track-index">{index + 1}</span>
            <Cover track={track} size={38} />
            <div className="track-main">
              <div className="track-title" title={track.title}>
                {track.title}
                {active && <span className="eq" aria-hidden><i /><i /><i /></span>}
              </div>
              <div className="track-artist" title={track.artist}>
                {track.artist}
                {track.genre && <span className="track-genre">{track.genre}</span>}
              </div>
            </div>
            {track.cached && <span className="badge cached" title="Сохранено офлайн">офлайн</span>}
            <span className="track-duration">{formatTime(track.durationSec)}</span>
            <div className="track-actions">
              {onLike && (
                <button
                  type="button"
                  className={cn('icon-btn small', likedKeys?.has(track.key) && 'is-liked')}
                  onClick={() => onLike(track)}
                  title="Нравится"
                >
                  <Icon.heart size={15} />
                </button>
              )}
              {onAdd && (
                <button type="button" className="icon-btn small" onClick={() => onAdd(track)} title="В очередь">
                  <Icon.plus size={15} />
                </button>
              )}
              {onRemove && (
                <button type="button" className="icon-btn small danger" onClick={() => onRemove(track)} title="Удалить из плейлиста">
                  <Icon.trash size={14} />
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
