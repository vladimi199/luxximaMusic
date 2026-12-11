import { useState } from 'react';
import { api } from '../api';
import { useApp, usePlayer } from '../store';
import { Icon } from '../icons';
import { cn, formatTime } from '../format';
import { Cover } from './TrackList';

export function NowPlaying({ onOpenPlayer }: { onOpenPlayer: () => void }): React.JSX.Element {
  const player = usePlayer();
  const { likes, toggleLike, toast } = useApp();
  const [saving, setSaving] = useState(false);
  const current = player.current;
  const percent = player.duration > 0 ? Math.min(100, (player.position / player.duration) * 100) : 0;
  const volPercent = Math.round(Math.min(1, Math.max(0, player.volume)) * 100);
  const liked = current ? likes.has(current.key) : false;

  const saveOffline = async (): Promise<void> => {
    if (!current || saving) return;
    setSaving(true);
    try {
      const result = await api.cacheTrack(current.key);
      toast(result.cached ? 'Трек доступен офлайн' : 'Кэширование недоступно', result.cached ? 'success' : 'error');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Не удалось сохранить трек', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleLike = async (): Promise<void> => {
    if (!current) return;
    const wasLiked = likes.has(current.key);
    await toggleLike(current.key);
    toast(wasLiked ? 'Убрано из профиля' : 'Сохранено в профиль приложения', 'success');
  };

  return (
    <footer className="now-bar">
      <div className="now-bar-track">
        {current ? (
          <>
            <button type="button" className="cover-button" onClick={onOpenPlayer} title="Открыть плеер">
              <Cover track={current} size={46} />
              <span className="cover-hover">
                <Icon.chevronDown size={16} style={{ transform: 'rotate(180deg)' }} />
              </span>
            </button>
            <div className="now-bar-meta">
              <div className="ellipsis strong">{current.title}</div>
              <div className="ellipsis muted small">{current.artist}</div>
            </div>
            <div className="now-bar-track-actions">
              <button
                type="button"
                className={cn('icon-btn small now-like-btn', liked && 'is-liked')}
                onClick={() => void handleToggleLike()}
                title={liked ? 'Убрать из профиля' : 'Сохранить в профиль приложения'}
                aria-label={liked ? 'Убрать из профиля' : 'Сохранить в профиль приложения'}
              >
                <Icon.heart size={15} fill={liked ? 'currentColor' : 'none'} />
              </button>
              <button
                type="button"
                className={cn('icon-btn small', current.cached && 'is-liked')}
                onClick={() => void saveOffline()}
                title="Сохранить офлайн"
                aria-label="Сохранить офлайн"
              >
                <Icon.download size={15} />
              </button>
            </div>
          </>
        ) : (
          <div className="now-bar-idle">
            <Icon.music size={18} />
            <span>Выберите трек или соберите VK Mix</span>
          </div>
        )}
      </div>

      <div className="now-bar-center">
        <div className="now-bar-controls">
          <button type="button" className="icon-btn now-ctrl" onClick={player.prev} disabled={!current} title="Предыдущий">
            <Icon.prev size={16} />
          </button>
          <button
            type="button"
            className="play-round"
            onClick={player.toggle}
            disabled={!current}
            title={player.playing ? 'Пауза' : 'Играть'}
            aria-label={player.playing ? 'Пауза' : 'Играть'}
          >
            {player.playing ? <Icon.pause size={18} /> : <Icon.play size={18} />}
          </button>
          <button type="button" className="icon-btn now-ctrl" onClick={player.next} disabled={!current} title="Следующий">
            <Icon.next size={16} />
          </button>
        </div>

        <div className="now-bar-progress">
          <span className="time">{formatTime(player.position)}</span>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${percent}%` }} />
            <input
              type="range"
              min={0}
              max={Math.max(player.duration, 1)}
              step={0.5}
              value={Math.min(player.position, player.duration || 0)}
              onChange={(event) => player.seek(Number(event.target.value))}
              disabled={!current}
              aria-label="Позиция воспроизведения"
            />
          </div>
          <span className="time">{formatTime(player.duration)}</span>
        </div>
      </div>

      <div className="now-bar-right">
        <span className="now-label ellipsis" title={player.contextLabel}>
          {player.contextLabel}
        </span>
        <div className="now-volume-wrap">
          <Icon.volume size={15} />
          <div className="now-vol-pill" style={{ '--pct': `${volPercent}%` } as React.CSSProperties}>
            <div className="now-vol-fill" aria-hidden="true" />
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={player.volume}
              onChange={(event) => player.setVolume(Number(event.target.value))}
              aria-label="Громкость"
            />
          </div>
        </div>
        <button type="button" className="icon-btn now-ctrl" onClick={onOpenPlayer} title="Открыть плеер и очередь">
          <Icon.queue size={16} />
        </button>
      </div>
    </footer>
  );
}
