import { useState } from 'react';
import { api } from './api';
import { useApp } from './store';
import { Icon } from './icons';

export function AccountGate(): React.JSX.Element {
  const { refreshAuth, refreshMe, refreshLibrary, refreshCatalog, toast } = useApp();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const enter = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      if (mode === 'register') await api.appRegister(email.trim(), password, name.trim() || email.split('@')[0]);
      else await api.appLogin(email.trim(), password);
      await refreshAuth();
      await refreshMe();
      await refreshCatalog();
      await refreshLibrary();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось войти');
    } finally {
      setBusy(false);
    }
  };

  const demo = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await api.appDemo();
      await refreshAuth();
      await refreshMe();
      await refreshCatalog();
      await refreshLibrary();
      toast('Демо-аккаунт: каталог Internet Archive и VK-демо', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось включить демо');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="account-gate">
      <div className="account-gate-bg" />
      <div className="account-gate-inner">
        <div className="account-gate-copy">
          <span className="account-gate-logo" style={{ background: 'transparent' }}>
            <img src="/logo.png" alt="luxxima" width={46} height={46} />
          </span>
          <h1>luxxima —<br />музыка, которая ваша.</h1>
          <p>Локальный аккаунт, каталог Internet Archive и VK Музыка — по желанию, отдельным токеном.</p>
          <ul>
            <li>Альбомы и треки без ключей и рекламы</li>
            <li>Свои лайки и плейлисты</li>
            <li>VK Mix из VK-лайков и локальных предпочтений</li>
          </ul>
        </div>

        <section className="account-card">
          <h2>{mode === 'login' ? 'Вход в приложение' : 'Новый аккаунт'}</h2>
          <p className="account-hint">Аккаунт хранится только на этом компьютере. VK подключается позже в настройках.</p>

          <div className="account-tabs">
            <button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => setMode('login')}>Вход</button>
            <button type="button" className={mode === 'register' ? 'active' : ''} onClick={() => setMode('register')}>Регистрация</button>
          </div>

          {mode === 'register' && (
            <label className="account-field">
              <span>Имя</span>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Как к вам обращаться" autoComplete="nickname" />
            </label>
          )}

          <label className="account-field">
            <span>E-mail</span>
            <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" type="email" autoComplete="email" />
          </label>

          <label className="account-field">
            <span>Пароль</span>
            <input value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Минимум 8 символов" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} onKeyDown={(e) => { if (e.key === 'Enter') void enter(); }} />
          </label>

          {error && <div className="account-error">{error}</div>}

          <button type="button" className="btn primary account-submit" disabled={busy || !email.includes('@') || password.length < 8} onClick={() => void enter()}>
            {busy ? 'Подождите…' : mode === 'login' ? 'Войти' : 'Создать аккаунт'}
          </button>

          <div className="account-or"><span>или</span></div>

          <button type="button" className="btn account-demo" disabled={busy} onClick={() => void demo()}>
            <Icon.play size={14} /> Попробовать демо
          </button>
        </section>
      </div>
    </div>
  );
}
