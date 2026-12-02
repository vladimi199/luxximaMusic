import { useState } from 'react';
import { api, ApiError } from './api';
import { useApp } from './store';
import { Icon } from './icons';
import { cn } from './format';
import { closeWindow, minimize, openVkOAuth, startDrag } from './bridge';

type Mode = 'password' | 'token';
type Step = 'credentials' | 'sms' | '2fa';

export function Login(): React.JSX.Element {
  const { setAuth, refreshAuth, toast, loading } = useApp();
  const [mode, setMode] = useState<Mode>('password');
  const [step, setStep] = useState<Step>('credentials');
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [twoFactor, setTwoFactor] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);

  const runDemo = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const info = await api.demo();
      setAuth(info);
      toast('Демо-режим включён: 10 треков и 3 плейлиста', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось включить демо');
    } finally {
      setBusy(false);
    }
  };

  const startPassword = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    setHint(null);
    try {
      const result = await api.passwordStart(login.trim(), password);
      if (result.step === 'done') {
        await finish();
      } else if (result.step === 'sms') {
        setStep('sms');
        setHint(result.hint ?? 'Введите код из SMS или push-уведомления');
      } else if (result.step === '2fa') {
        setStep('2fa');
        setHint(result.hint ?? 'Введите код и пароль двухфакторной аутентификации');
      } else {
        setError(result.message ?? 'Не удалось войти');
      }
    } catch (err) {
      setError(describe(err));
    } finally {
      setBusy(false);
    }
  };

  const submitCode = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const result = await api.passwordCode(code.trim(), step === '2fa' ? twoFactor : undefined);
      if (result.step === 'done') {
        await finish();
      } else if (result.step === '2fa') {
        setStep('2fa');
        setHint(result.hint ?? 'Введите пароль двухфакторной аутентификации');
      } else {
        setError(result.message ?? 'Код не принят');
      }
    } catch (err) {
      setError(describe(err));
    } finally {
      setBusy(false);
    }
  };

  const submitToken = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    setHint(null);
    try {
      const info = await api.token(token.trim());
      setAuth(info);
      if (!info.audioAvailable) toast('Токен принят, но доступ к аудио закрыт', 'error');
      else toast('Вход выполнен', 'success');
    } catch (err) {
      setError(describe(err));
      setHint(null);
    } finally {
      setBusy(false);
    }
  };

  const finish = async (): Promise<void> => {
    await refreshAuth();
    toast('Вход выполнен', 'success');
  };

  return (
    <div className="login-screen">
      <div className="login-titlebar">
        <div className="login-titlebar-drag" onMouseDown={() => startDrag()}>
          <span className="brand-disc tiny" />
          <span>VK Music</span>
        </div>
        <div className="login-titlebar-actions">
          <button type="button" className="icon-btn tiny" title="Свернуть" onClick={minimize}>
            <Icon.minimize size={14} />
          </button>
          <button type="button" className="icon-btn tiny danger" title="Закрыть" onClick={closeWindow}>
            <Icon.x size={14} />
          </button>
        </div>
      </div>
      <div className="login-glow one" />
      <div className="login-glow two" />

      <section className="login-brand">
        <div className="brand-mark">
          <span className="brand-disc" />
          <div>
            <div className="brand-name">VK Music</div>
            <div className="brand-sub">desktop · mix · offline</div>
          </div>
        </div>
        <h1>
          Ваша музыка.
          <br />
          <span className="gradient-text">Без рекламы и лишнего.</span>
        </h1>
        <p className="login-lead">
          Плеер для ВКонтакте с умным миксом по вашим предпочтениям, офлайн-кэшем и докингом панелей.
          Работает в фоне, сворачивается в трей.
        </p>
        <ul className="login-features">
          <li><Icon.sparkles size={16} /> VK Mix: новизна, лайки, пропуски, похожие артисты</li>
          <li><Icon.layout size={16} /> Перетаскиваемые панели, вкладки и рабочие пространства</li>
          <li><Icon.download size={16} /> Офлайн-кэш с LRU-лимитом</li>
          <li><Icon.radio size={16} /> Фон, трей и медиа-клавиши</li>
        </ul>
        <div className="login-demo">
          <button type="button" className="btn primary" onClick={() => void runDemo()} disabled={busy || loading}>
            <Icon.play size={15} /> Попробовать демо
          </button>
          <span className="muted small">10 треков, 3 плейлиста, полный VK Mix</span>
        </div>
      </section>

      <section className="login-card">
        <div className="login-card-head">
          <h2>Вход в аккаунт</h2>
          <p className="muted small">
            Номер телефона и пароль уходят напрямую в VK. Токен хранится зашифрованным через DPAPI на этом компьютере.
          </p>
        </div>

        <button type="button" className="btn vk-btn" onClick={openVkOAuth} disabled={busy}>
          <span className="vk-logo">VK</span> Войти через ВКонтакте
        </button>
        <div className="login-divider"><span>или по номеру телефона</span></div>

        <div className="segmented login-tabs">
          <button type="button" className={cn(mode === 'password' && 'active')} onClick={() => { setMode('password'); setStep('credentials'); setError(null); }}>
            Телефон
          </button>
          <button type="button" className={cn(mode === 'token' && 'active')} onClick={() => { setMode('token'); setStep('credentials'); setHint(null); setError(null); }}>
            Токен
          </button>
        </div>

        {error && <div className="notice error">{error}</div>}
        {hint && <div className="notice info">{hint}</div>}

        {mode === 'password' && step === 'credentials' && (
          <form
            className="login-form"
            onSubmit={(event) => {
              event.preventDefault();
              void startPassword();
            }}
          >
            <label className="field">
              <span>Телефон или e-mail</span>
              <input
                value={login}
                onChange={(event) => setLogin(event.target.value)}
                placeholder="+7 999 123-45-67"
                autoComplete="username"
                required
              />
            </label>
            <label className="field">
              <span>Пароль</span>
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Пароль ВКонтакте"
                autoComplete="current-password"
                required
              />
            </label>
            <button type="submit" className="btn primary wide" disabled={busy || !login || !password}>
              {busy ? 'Отправляем…' : 'Получить код'}
            </button>
            <p className="muted tiny">
              Парольный вход может требовать подтверждения и зависит от ограничений VK API. Если не сработает — используйте OAuth.
            </p>
          </form>
        )}

        {mode === 'password' && step !== 'credentials' && (
          <form
            className="login-form"
            onSubmit={(event) => {
              event.preventDefault();
              void submitCode();
            }}
          >
            <label className="field">
              <span>Код подтверждения</span>
              <input
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                inputMode="numeric"
                className="code-input"
                autoFocus
                required
              />
            </label>
            {step === '2fa' && (
              <label className="field">
                <span>Пароль 2FA</span>
                <input
                  type="password"
                  value={twoFactor}
                  onChange={(event) => setTwoFactor(event.target.value)}
                  placeholder="Пароль двухфакторной аутентификации"
                  required
                />
              </label>
            )}
            <div className="login-form-row">
              <button type="button" className="btn ghost" onClick={() => { setStep('credentials'); setHint(null); setError(null); }}>
                Назад
              </button>
              <button type="submit" className="btn primary" disabled={busy || code.length < 4}>
                {busy ? 'Проверяем…' : 'Войти'}
              </button>
            </div>
          </form>
        )}

        {mode === 'token' && (
          <form
            className="login-form"
            onSubmit={(event) => {
              event.preventDefault();
              void submitToken();
            }}
          >
            <label className="field">
              <span>access_token</span>
              <textarea
                value={token}
                onChange={(event) => setToken(event.target.value)}
                placeholder="vk1.a.…"
                rows={4}
                required
              />
            </label>
            <button type="submit" className="btn primary wide" disabled={busy || token.trim().length < 20}>
              {busy ? 'Проверяем…' : 'Подключить токен'}
            </button>
            <p className="muted tiny">
              Токен должен иметь права <code>audio</code> и <code>offline</code>. Подойдёт токен Kate Mobile, VK Me или OAuth-приложения.
            </p>
          </form>
        )}

        <div className="login-foot">
          <span className="dot" /> Локальный сервер 127.0.0.1 · данные не покидают машину
        </div>
      </section>
    </div>
  );
}

function describe(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Неизвестная ошибка';
}
