import { useState } from 'react';
import { api } from '../api';
import { useApp, usePlayer } from '../store';
import { Icon } from '../icons';
import { cn, formatTime } from '../format';
import { Cover } from './TrackList';

export function NowPlaying({ onOpenPlayer }: { onOpenPlayer: () => void }): React.JSX.Element {
  const player = usePlayer();
  const { toast } = useApp();
  const [saving, setSaving] = useState(false);
  const current = player.current;
  const percent = player.duration > 0 ? Math.min(100, (player.position / player.duration) * 100) : 0;

  const save = async (): Promise<void> => {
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

  return (
    <footer className="now-bar">
      <div className="now-bar-track">
        {current ? (
          <>
            <button type="button" className="cover-button" onClick={onOpenPlayer} title="Открыть плеер">
              <Cover track={current} size={46} className="print" />
              <span className="cover-hover"><Icon.chevronDown size={16} style={{ transform: 'rotate(180deg)' }} /></span>
            </button>
            <div className="now-bar-meta">
              <div className="ellipsis strong">{current.title}</div>
              <div className="ellipsis muted small">{current.artist}</div>
            </div>
            <button
              type="button"
              className={cn('icon-btn small', current.cached && 'is-liked')}
              onClick={() => void save()}
              title="Сохранить офлайн"
            >
              <Icon.download size={15} />
            </button>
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
          <button type="button" className="icon-btn" onClick={player.prev} disabled={!current} title="Предыдущий">
            <Icon.prev size={16} />
          </button>
          <button type="button" className="play-round" onClick={player.toggle} disabled={!current} title={player.playing ? 'Пауза' : 'Играть'}>
            {player.playing ? <Icon.pause size={18} /> : <Icon.play size={18} />}
          </button>
          <button type="button" className="icon-btn" onClick={player.next} disabled={!current} title="Следующий">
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
        <span className="now-label ellipsis" title={player.contextLabel}>{player.contextLabel}</span>
        <Icon.volume size={15} />
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={player.volume}
          onChange={(event) => player.setVolume(Number(event.target.value))}
          className="volume-slider"
          aria-label="Громкость"
        />
        <button type="button" className="icon-btn" onClick={onOpenPlayer} title="Очередь">
          <Icon.queue size={16} />
        </button>
      </div>
    </footer>
  );
}
