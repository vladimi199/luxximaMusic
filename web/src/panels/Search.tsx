import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { usePlayer } from '../store';
import { Icon } from '../icons';
import { TrackList } from '../components/TrackList';
import type { Track } from '../types';

export function SearchPanel(): React.JSX.Element {
  const player = usePlayer();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Track[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const needle = query.trim();
    if (needle.length < 2) {
      setResults([]);
      setTotal(0);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const timer = window.setTimeout(() => {
      api
        .search(needle, 0, 50)
        .then((data) => {
          if (cancelled) return;
          setResults(data.tracks);
          setTotal(data.total);
          setError(null);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          setResults([]);
          setTotal(0);
          if (err instanceof ApiError) setError(err.message);
          else setError('Поиск не удался');
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 320);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  return (
    <div className="panel">
      <header className="panel-header">
        <div className="panel-title">
          <Icon.search size={17} />
          <span>Поиск</span>
          {total > 0 && <span className="count-pill">{total}</span>}
        </div>
      </header>
      <div className="panel-toolbar">
        <label className="search-field grow">
          <Icon.search size={15} />
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Трек, артист или альбом…"
          />
          {query && (
            <button type="button" className="icon-btn tiny" onClick={() => setQuery('')} title="Очистить">
              <Icon.x size={13} />
            </button>
          )}
        </label>
      </div>
      <div className="panel-scroll">
        {loading && <div className="loading-line">Ищем во ВКонтакте…</div>}
        {error && <div className="notice warn">{error}</div>}
        {!loading && !error && query.trim().length >= 2 && results.length === 0 && (
          <div className="empty-state">Ничего не найдено</div>
        )}
        {!query && (
          <div className="empty-state">
            <Icon.search size={26} />
            <div>Введите минимум 2 символа</div>
            <div className="muted small">Поиск идёт по каталогу ВКонтакте, результаты можно слушать сразу.</div>
          </div>
        )}
        <TrackList
          tracks={results}
          activeKey={player.current?.key}
          playing={player.playing}
          onPlay={(_, index) => player.playQueue(results, index, `Поиск: ${query}`)}
          onAdd={(track) => player.enqueue([track])}
          emptyText=""
        />
      </div>
    </div>
  );
}
