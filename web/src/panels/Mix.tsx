import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { useApp, usePlayer } from '../store';
import { Icon } from '../icons';
import { cn, formatTime } from '../format';
import { Cover } from '../components/TrackList';
import type { MixItem } from '../types';

const NOVELTY_PRESETS = [
  { value: 0.2, label: 'Знакомое' },
  { value: 0.5, label: 'Баланс' },
  { value: 0.8, label: 'Новое' }
];

export function MixPanel(): React.JSX.Element {
  const { settings, updateSettings, toast } = useApp();
  const player = usePlayer();
  const [novelty, setNovelty] = useState(settings.novelty);
  const [count, setCount] = useState(40);
  const [queue, setQueue] = useState<MixItem[]>([]);
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 100000));
  const [loading, setLoading] = useState(false);
  const [candidates, setCandidates] = useState(0);

  const build = useCallback(
    async (nextSeed = seed, nextNovelty = novelty, nextCount = count) => {
      setLoading(true);
      try {
        const data = await api.mix(nextCount, nextNovelty, nextSeed);
        setQueue(data.queue);
        setCandidates(data.candidates);
        setSeed(data.seed);
      } catch (error) {
        toast(error instanceof Error ? error.message : 'Не удалось собрать микс', 'error');
      } finally {
        setLoading(false);
      }
    },
    [seed, novelty, count, toast]
  );

  useEffect(() => {
    void build(seed, settings.novelty, count);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tracks = queue.map((item) => item.track);

  return (
    <div className="panel mix-panel">
      <header className="panel-header">
        <div className="panel-title">
          <Icon.sparkles size={17} />
          <span>VK Mix</span>
          <span className="count-pill">{queue.length}</span>
        </div>
        <div className="panel-header-actions">
          <button
            type="button"
            className="icon-btn"
            onClick={() => {
              const next = Math.floor(Math.random() * 100000);
              void build(next, novelty, count);
            }}
            title="Другой микс"
          >
            <Icon.refresh size={16} className={cn(loading && 'spin')} />
          </button>
          <button
            type="button"
            className="btn primary sm"
            disabled={queue.length === 0}
            onClick={() => player.playQueue(tracks, 0, 'VK Mix')}
          >
            <Icon.play size={14} /> Играть
          </button>
        </div>
      </header>

      <div className="mix-controls">
        <div className="mix-slider-row">
          <span className="muted small">Знакомое</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={novelty}
            onChange={(event) => setNovelty(Number(event.target.value))}
            onPointerUp={() => {
              void updateSettings({ novelty });
              void build(seed, novelty, count);
            }}
            onKeyUp={() => {
              void updateSettings({ novelty });
              void build(seed, novelty, count);
            }}
            aria-label="Новизна микса"
          />
          <span className="muted small">Новое</span>
          <span className="novelty-value">{Math.round(novelty * 100)}%</span>
        </div>
        <div className="mix-presets">
          {NOVELTY_PRESETS.map((preset) => (
            <button
              key={preset.value}
              type="button"
              className={cn('chip', Math.abs(novelty - preset.value) < 0.01 && 'active')}
              onClick={() => {
                setNovelty(preset.value);
                void updateSettings({ novelty: preset.value });
                void build(seed, preset.value, count);
              }}
            >
              {preset.label}
            </button>
          ))}
          <span className="spacer" />
          {[20, 40, 60].map((value) => (
            <button
              key={value}
              type="button"
              className={cn('chip', count === value && 'active')}
              onClick={() => {
                setCount(value);
                void build(seed, novelty, value);
              }}
            >
              {value}
            </button>
          ))}
        </div>
      </div>

      <div className="mix-hint">
        {loading
          ? 'Подбираем треки под ваш вкус…'
          : `Из ${candidates} кандидатов · seed ${seed}`}
      </div>

      <div className="panel-scroll">
        {!loading && queue.length === 0 && (
          <div className="empty-state">Недостаточно треков для микса. Добавьте музыку в библиотеку.</div>
        )}
        {queue.map((item, index) => {
          const active = player.current?.key === item.track.key;
          return (
            <div
              key={item.track.key}
              className={cn('mix-row', active && 'is-active')}
              onDoubleClick={() => player.playQueue(tracks, index, 'VK Mix')}
            >
              <button type="button" className="track-play" onClick={() => player.playQueue(tracks, index, 'VK Mix')}>
                {active && player.playing ? <Icon.pause size={14} /> : <Icon.play size={14} />}
              </button>
              <Cover track={item.track} size={40} />
              <div className="mix-main">
                <div className="track-title ellipsis">{item.track.title}</div>
                <div className="track-artist ellipsis">{item.track.artist}</div>
                <div className="mix-reason" title={item.reason}>
                  {item.reason}
                </div>
              </div>
              <div className="mix-score" title={`Оценка ${item.score.toFixed(2)}`}>
                <span style={{ width: `${Math.min(100, Math.max(8, item.score * 14))}%` }} />
              </div>
              <span className="track-duration">{formatTime(item.track.durationSec)}</span>
              <button
                type="button"
                className="icon-btn small"
                onClick={() => player.enqueue([item.track])}
                title="В очередь"
              >
                <Icon.plus size={14} />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
