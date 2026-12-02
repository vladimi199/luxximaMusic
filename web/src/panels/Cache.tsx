import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { useApp, usePlayer } from '../store';
import { Icon } from '../icons';
import { formatBytes } from '../format';
import { Cover } from '../components/TrackList';
import type { CacheInfo, Track } from '../types';

export function CachePanel(): React.JSX.Element {
  const { library, settings, toast, updateSettings } = useApp();
  const player = usePlayer();
  const [info, setInfo] = useState<CacheInfo | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setInfo(await api.cache());
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Не удалось прочитать кэш', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const tracks = new Map<string, Track>((library?.tracks ?? []).map((track) => [track.key, track]));
  const percent = info && info.limitBytes > 0 ? Math.min(100, (info.sizeBytes / info.limitBytes) * 100) : 0;
  const limitMb = Math.round(settings.cacheLimitMb);

  const remove = async (key: string): Promise<void> => {
    try {
      await api.removeCache(key);
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Не удалось удалить файл', 'error');
    }
  };

  return (
    <div className="panel">
      <header className="panel-header">
        <div className="panel-title">
          <Icon.download size={17} />
          <span>Офлайн-кэш</span>
        </div>
        <div className="panel-header-actions">
          <button type="button" className="icon-btn" onClick={() => void load()} title="Обновить">
            <Icon.refresh size={16} className={loading ? 'spin' : undefined} />
          </button>
        </div>
      </header>

      <div className="cache-summary">
        <div className="cache-meter">
          <span style={{ width: `${percent}%` }} />
        </div>
        <div className="cache-meta">
          <span>
            {formatBytes(info?.sizeBytes ?? 0)} из {formatBytes(info?.limitBytes ?? limitMb * 1024 * 1024)}
          </span>
          <span className="muted small">{info?.count ?? 0} файлов</span>
        </div>
        <label className="cache-limit">
          <span className="muted small">Лимит, МБ</span>
          <input
            type="number"
            min={128}
            max={20480}
            step={128}
            value={limitMb}
            onChange={(event) => {
              const value = Number(event.target.value);
              if (Number.isFinite(value) && value >= 128) void updateSettings({ cacheLimitMb: value });
            }}
          />
        </label>
      </div>

      <div className="panel-scroll">
        {!info || info.items.length === 0 ? (
          <div className="empty-state">
            <Icon.download size={26} />
            <div>Кэш пуст</div>
            <div className="muted small">Сохраняйте треки кнопкой «Скачать» в плеере или здесь.</div>
            {player.current && (
              <button
                type="button"
                className="btn primary sm"
                onClick={() => {
                  void api.cacheTrack(player.current?.key ?? '').then(() => load()).catch(() => toast('Не удалось сохранить трек', 'error'));
                }}
              >
                Сохранить текущий трек
              </button>
            )}
          </div>
        ) : (
          info.items.map((item) => {
            const track = tracks.get(item.key);
            return (
              <div key={item.key} className="cache-row">
                <Cover track={track ?? { photo: null, title: item.key, genre: null, artist: '', }} size={36} />
                <div className="track-main">
                  <div className="ellipsis">{track?.title ?? item.key}</div>
                  <div className="muted small ellipsis">
                    {track?.artist ?? 'Нет в библиотеке'} · {formatBytes(item.sizeBytes)}
                  </div>
                </div>
                <button type="button" className="icon-btn small danger" onClick={() => void remove(item.key)} title="Удалить из кэша">
                  <Icon.trash size={14} />
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
