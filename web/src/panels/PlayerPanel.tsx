import { useState } from 'react';
import { api } from '../api';
import { useApp, usePlayer } from '../store';
import { Icon } from '../icons';
import { cn, formatTime } from '../format';
import { Cover } from '../components/TrackList';

export function PlayerPanel(): React.JSX.Element {
  const player = usePlayer();
  const { toast } = useApp();
  const [saving, setSaving] = useState(false);
  const current = player.current;

  const saveOffline = async (): Promise<void> => {
    if (!current) return;
    setSaving(true);
    try {
      const result = await api.cacheTrack(current.key);
      toast(result.cached ? 'Трек сохранён офлайн' : 'Не удалось сохранить трек', result.cached ? 'success' : 'error');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Ошибка кэширования', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="panel player-panel">
      <header className="panel-header">
        <div className="panel-title">
          <Icon.disc size={17} />
          <span>Сейчас играет</span>
        </div>
        <div className="panel-header-actions">
          <button type="button" className="icon-btn" onClick={() => void saveOffline()} disabled={!current || saving} title="Сохранить офлайн">
            <Icon.download size={16} className={cn(saving && 'pulse')} />
          </button>
        </div>
      </header>

      {!current ? (
        <div className="empty-state">Выберите трек в библиотеке или соберите VK Mix</div>
      ) : (
        <>
          <div className="now-playing">
            <Cover track={current} size={168} className="now-cover" />
            <div className="now-meta">
              <div className="now-title">{current.title}</div>
              <div className="now-artist">{current.artist}</div>
              {current.album && <div className="muted small">{current.album}</div>}
              <div className="now-chips">
                {current.genre && <span className="chip static">{current.genre}</span>}
                {current.year && <span className="chip static">{current.year}</span>}
                {current.cached && <span className="chip static">офлайн</span>}
              </div>
            </div>
          </div>

          <div className="seek-row">
            <span className="muted small">{formatTime(player.position)}</span>
            <input
              type="range"
              min={0}
              max={Math.max(player.duration, 1)}
              step={0.5}
              value={Math.min(player.position, player.duration || player.position)}
              onChange={(event) => player.seek(Number(event.target.value))}
              aria-label="Позиция"
            />
            <span className="muted small">{formatTime(player.duration)}</span>
          </div>

          <div className="player-controls">
            <button type="button" className="icon-btn" onClick={player.prev} title="Предыдущий">
              <Icon.prev size={18} />
            </button>
            <button type="button" className="play-big" onClick={player.toggle} title={player.playing ? 'Пауза' : 'Играть'}>
              {player.playing ? <Icon.pause size={22} /> : <Icon.play size={22} />}
            </button>
            <button type="button" className="icon-btn" onClick={player.next} title="Следующий">
              <Icon.next size={18} />
            </button>
          </div>

          <div className="volume-row">
            <Icon.volume size={16} />
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={player.volume}
              onChange={(event) => player.setVolume(Number(event.target.value))}
              aria-label="Громкость"
            />
            <span className="muted small">{Math.round(player.volume * 100)}%</span>
          </div>

          <div className="queue-header">
            <span>Очередь · {player.contextLabel}</span>
            <span className="muted small">{player.queue.length} треков</span>
          </div>
          <div className="queue-list">
            {player.queue.map((track, index) => (
              <button
                key={`${track.key}-${index}`}
                type="button"
                className={cn('queue-row', index === player.index && 'is-active')}
                onClick={() => player.playQueue(player.queue, index, player.contextLabel)}
              >
                <span className="queue-index">{index === player.index && player.playing ? '▶' : index + 1}</span>
                <Cover track={track} size={30} />
                <span className="queue-text">
                  <span className="ellipsis">{track.title}</span>
                  <span className="muted small ellipsis">{track.artist}</span>
                </span>
                <span className="muted small">{formatTime(track.durationSec)}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
