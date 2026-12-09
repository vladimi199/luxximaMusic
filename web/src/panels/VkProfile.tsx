import { useState } from 'react';
import { api } from '../api';
import { openVkOAuth } from '../bridge';
import { plural } from '../format';
import { Icon } from '../icons';
import { useApp } from '../store';

export function VkProfileView(): React.JSX.Element {
  const { auth, library, setAuth, refreshAuth, refreshLibrary, logout, toast } = useApp();
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);

  const connected = Boolean(auth?.authenticated && !auth.demo);
  const user = connected ? auth?.user : null;

  const connectToken = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    const trimmed = token.trim();
    if (!trimmed) return;
    setBusy(true);
    try {
      const info = await api.token(trimmed);
      setAuth(info);
      setToken('');
      await refreshLibrary();
      toast('VK-профиль подключён по токену', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Не удалось подключить токен VK', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRefresh = async (): Promise<void> => {
    setBusy(true);
    try {
      await refreshAuth();
      await refreshLibrary();
      toast('Данные VK обновлены', 'info');
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async (): Promise<void> => {
    setBusy(true);
    try {
      await logout();
      toast('VK-профиль отключён', 'info');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="vk-profile-view">
      <div className="vk-profile-card glass-surface">
        <div className="vk-profile-header">
          <div className="vk-profile-avatar">
            {user?.photo ? (
              <img src={user.photo} alt={user.fullName} />
            ) : (
              <span>{user?.firstName?.[0]?.toUpperCase() ?? 'VK'}</span>
            )}
          </div>
          <div className="vk-profile-meta">
            <div className="profile-badges">
              <span className={`profile-pill ${connected ? 'ok' : ''}`}>
                {connected ? 'Подключён к токену' : auth?.demo ? 'Демо-режим' : 'Не подключён'}
              </span>
              {connected && (
                <span className={`profile-pill ${auth?.audioAvailable ? 'ok' : 'warn'}`}>
                  {auth?.audioAvailable ? 'Аудио доступно' : 'Аудио ограничено'}
                </span>
              )}
            </div>
            <h1>{user?.fullName ?? 'VK-профиль не подключён'}</h1>
            <p className="muted small">
              {user
                ? `VK ID: ${user.id}${user.screenName ? ` · @${user.screenName}` : ''} · способ: ${
                    auth?.provider === 'oAuth'
                      ? 'OAuth'
                      : auth?.provider === 'manualToken'
                        ? 'Ручной токен'
                        : auth?.provider === 'password'
                          ? 'Пароль'
                          : 'Демо'
                  }`
                : 'Подключите ваш аккаунт ВКонтакте по access_token или через OAuth, чтобы видеть треки и плейлисты.'}
            </p>
          </div>
          {connected && (
            <div className="vk-profile-top-actions">
              <button type="button" className="btn ghost sm" onClick={() => void handleRefresh()} disabled={busy}>
                <Icon.refresh size={14} /> Обновить
              </button>
              <button type="button" className="btn ghost sm danger" onClick={() => void handleDisconnect()} disabled={busy}>
                <Icon.logout size={14} /> Отключить
              </button>
            </div>
          )}
        </div>

        {auth?.warning && (
          <div className="vk-profile-warning" role="alert">
            {auth.warning}
          </div>
        )}

        {connected && (
          <div className="vk-profile-counters">
            <div className="vk-counter">
              <strong>{library?.totalTracks ?? 0}</strong>
              <span className="muted small">{plural(library?.totalTracks ?? 0, 'трек', 'трека', 'треков')} VK</span>
            </div>
            <div className="vk-counter">
              <strong>{library?.totalPlaylists ?? 0}</strong>
              <span className="muted small">
                {plural(library?.totalPlaylists ?? 0, 'плейлист', 'плейлиста', 'плейлистов')} VK
              </span>
            </div>
            <div className="vk-counter">
              <strong>DPAPI</strong>
              <span className="muted small">Токен зашифрован локально</span>
            </div>
          </div>
        )}

        <form className="vk-profile-token-form" onSubmit={(e) => void connectToken(e)}>
          <label className="vk-token-label">
            <span>{connected ? 'Сменить access_token VK' : 'Подключить по access_token VK'}</span>
            <span className="muted tiny">Токен шифруется через Windows DPAPI и не попадает в JavaScript.</span>
          </label>
          <div className="vk-profile-token-row">
            <input
              type="password"
              value={token}
              onChange={(event) => setToken(event.target.value)}
              placeholder="Вставьте access_token с правами audio, offline…"
              autoComplete="off"
            />
            <button type="submit" className="btn primary" disabled={busy || !token.trim()}>
              {busy ? 'Проверка…' : connected ? 'Обновить токен' : 'Подключить'}
            </button>
            <button type="button" className="btn ghost" onClick={openVkOAuth} disabled={busy}>
              OAuth VK
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
