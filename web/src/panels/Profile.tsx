import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { TrackList } from '../components/TrackList';
import { formatBytes, plural } from '../format';
import { Icon } from '../icons';
import { useApp, usePlayer } from '../store';
import type { AppProfile, Track } from '../types';

export function ProfileView({
  onOpenVk,
  onOpenSettings,
  onOpenDock,
  onPlayLikesMix
}: {
  onOpenVk: () => void;
  onOpenSettings: () => void;
  onOpenDock: () => void;
  onPlayLikesMix: () => void;
}): React.JSX.Element {
  const { me, auth, library, catalog, likes, toggleLike, logoutApp, toast } = useApp();
  const player = usePlayer();
  const [profile, setProfile] = useState<AppProfile | null>(null);
  const [loading, setLoading] = useState(true);

  const savedTracks = useMemo<Track[]>(() => {
    const pool = [...(library?.tracks ?? []), ...(catalog?.tracks ?? [])];
    const seen = new Set<string>();
    const list: Track[] = [];
    for (const track of pool) {
      if (likes.has(track.key) && !seen.has(track.key)) {
        seen.add(track.key);
        list.push(track);
      }
    }
    return list;
  }, [library?.tracks, catalog?.tracks, likes]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api
      .profile()
      .then((data) => {
        if (alive) setProfile(data);
      })
      .catch((error: unknown) => {
        if (alive) {
          toast(error instanceof Error ? error.message : 'Не удалось загрузить профиль', 'error');
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [toast, likes.size, auth?.authenticated]);

  const user = profile?.user ?? me?.user;
  const initials = (user?.displayName || user?.email || 'U')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  const createdDate = user?.createdAt
    ? new Date(user.createdAt).toLocaleDateString('ru-RU', {
        day: 'numeric',
        month: 'long',
        year: 'numeric'
      })
    : '—';

  const vkConnected = Boolean(auth?.authenticated && !auth.demo);

  return (
    <div className="profile-view">
      <div className="profile-hero glass-surface">
        <div className="profile-avatar" aria-hidden="true">
          <span>{initials || 'U'}</span>
        </div>
        <div className="profile-identity">
          <div className="profile-badges">
            <span className="profile-pill">
              {profile?.isDemo || user?.email === 'demo@vk.local' ? 'Демо-аккаунт' : 'Локальный аккаунт'}
            </span>
            <span className={`profile-pill ${vkConnected ? 'ok' : ''}`}>
              {vkConnected ? 'VK подключён' : 'VK не подключён'}
            </span>
          </div>
          <h1>{user?.displayName ?? 'Пользователь'}</h1>
          <p className="muted">{user?.email ?? '—'}</p>
          <p className="muted small">В приложении с {createdDate}</p>
        </div>
        <div className="profile-actions">
          <button type="button" className="btn primary" onClick={onOpenVk}>
            <Icon.link size={15} /> VK-профиль
          </button>
          <button type="button" className="btn ghost" onClick={onOpenDock}>
            <Icon.layout size={15} /> Стол
          </button>
          <button type="button" className="btn ghost" onClick={onOpenSettings}>
            <Icon.settings size={15} /> Настройки
          </button>
          <button type="button" className="btn ghost danger" onClick={() => void logoutApp()}>
            <Icon.logout size={15} /> Выйти
          </button>
        </div>
      </div>

      <section className="profile-stats" aria-label="Статистика профиля">
        <div className="profile-stat-card glass-surface">
          <div className="profile-stat-head">
            <Icon.heart size={16} />
            <span>Лайки</span>
          </div>
          <div className="profile-stat-value">{loading ? '…' : profile?.stats.likesCount ?? likes.size}</div>
          <div className="muted small">
            {plural(profile?.stats.likesCount ?? likes.size, 'трек', 'трека', 'треков')} в избранном
          </div>
        </div>

        <div className="profile-stat-card glass-surface">
          <div className="profile-stat-head">
            <Icon.queue size={16} />
            <span>Плейлисты</span>
          </div>
          <div className="profile-stat-value">{loading ? '…' : profile?.stats.playlistsCount ?? 0}</div>
          <div className="muted small">
            {plural(profile?.stats.playlistsCount ?? 0, 'локальный плейлист', 'локальных плейлиста', 'локальных плейлистов')}
          </div>
        </div>

        <div className="profile-stat-card glass-surface">
          <div className="profile-stat-head">
            <Icon.download size={16} />
            <span>Офлайн-кэш</span>
          </div>
          <div className="profile-stat-value">{loading ? '…' : profile?.stats.cachedCount ?? 0}</div>
          <div className="muted small">{formatBytes(profile?.stats.cachedBytes ?? 0)} на диске</div>
        </div>

        <div className="profile-stat-card glass-surface">
          <div className="profile-stat-head">
            <Icon.play size={16} />
            <span>Прослушивания</span>
          </div>
          <div className="profile-stat-value">{loading ? '…' : profile?.stats.playsCount ?? 0}</div>
          <div className="muted small">
            Дослушано: {profile?.stats.completedCount ?? 0} · пропуски: {profile?.stats.skipsCount ?? 0}
          </div>
        </div>
      </section>

      <section className="profile-saved-section glass-surface">
        <div className="profile-saved-head">
          <div>
            <div className="eyebrow">Сохранённые треки профиля</div>
            <h2>Избранное ({savedTracks.length})</h2>
            <p className="muted small">
              Нажмите ❤️ на любом треке или в нижней панели, чтобы сохранить его в профиль и обучать персональный микс.
            </p>
          </div>
          <div className="profile-actions">
            <button
              type="button"
              className="btn primary"
              disabled={savedTracks.length === 0}
              onClick={() => player.playQueue(savedTracks, 0, 'Избранное профиля')}
            >
              <Icon.play size={15} /> Слушать избранное
            </button>
            <button type="button" className="btn ghost" onClick={onPlayLikesMix}>
              <Icon.sparkles size={15} /> Микс по моим лайкам
            </button>
          </div>
        </div>
        <TrackList
          tracks={savedTracks}
          activeKey={player.current?.key}
          playing={player.playing}
          onPlay={(_, index) => player.playQueue(savedTracks, index, 'Избранное профиля')}
          onLike={(track) => void toggleLike(track.key)}
          likedKeys={likes}
          emptyText="Пока нет сохранённых треков. Нажмите ❤️ в плеере или библиотеке."
        />
      </section>

      <section className="profile-vk-summary glass-surface">
        <div>
          <div className="eyebrow">Интеграция ВКонтакте</div>
          <h2>{vkConnected ? auth?.user?.fullName ?? 'VK подключён' : 'VK Музыка не подключена'}</h2>
          <p className="muted small">
            {vkConnected
              ? `ID ${auth?.user?.id ?? '—'} · ${auth?.audioAvailable ? 'Доступ к аудио активен' : 'Доступ к аудио ограничен'}`
              : 'Подключите токен VK на отдельной странице, чтобы загружать вашу библиотеку, плейлисты и собирать VK Mix.'}
          </p>
        </div>
        <button type="button" className="btn" onClick={onOpenVk}>
          {vkConnected ? 'Открыть VK-профиль' : 'Подключить VK'}
        </button>
      </section>
    </div>
  );
}
