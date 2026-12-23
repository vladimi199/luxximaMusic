interface WebViewHost {
  postMessage: (message: unknown) => void;
}

interface WebViewWindow extends Window {
  chrome?: { webview?: WebViewHost };
}

export type HostMessage =
  | { type: 'window'; action: 'minimize' | 'maximize' | 'close' | 'drag' }
  | { type: 'window'; action: 'alwaysOnTop'; value: boolean }
  | { type: 'window'; action: 'opacity'; value: number }
  | {
      type: 'window';
      action: 'appearance';
      opacity: number;
      blurStrength: number;
      blurMode: string;
      tintColor: string;
      theme: string;
    }
  | { type: 'auth'; action: 'oauth' }
  | { type: 'app'; action: 'ready' };

export function postToHost(message: HostMessage): boolean {
  const host = (window as WebViewWindow).chrome?.webview;
  if (!host) return false;
  host.postMessage(message);
  return true;
}

export function isWebView(): boolean {
  return Boolean(
    (window as WebViewWindow).chrome?.webview ||
      (window as unknown as { __luxximaHostEmit?: unknown }).__luxximaHostEmit
  );
}

export function minimize(): void {
  postToHost({ type: 'window', action: 'minimize' });
}

export function maximize(): void {
  postToHost({ type: 'window', action: 'maximize' });
}

export function closeWindow(): void {
  postToHost({ type: 'window', action: 'close' });
}

export function startDrag(): void {
  postToHost({ type: 'window', action: 'drag' });
}

export const VK_ID_OAUTH_URL =
  'https://id.vk.ru/auth?return_auth_hash=809a60fc6fdf7e35c8&redirect_uri=https%3A%2F%2Foauth.vk.ru%2Fblank.html&redirect_uri_hash=8b1d8273e9b1de37a7&force_hash=1&app_id=6287487&response_type=token&code_challenge=&code_challenge_method=&scope=408861919&state=';

export function openVkOAuth(): void {
  if (!postToHost({ type: 'auth', action: 'oauth' })) {
    window.open(VK_ID_OAUTH_URL, '_blank', 'width=520,height=740');
  }
}

export function setAlwaysOnTop(value: boolean): void {
  postToHost({ type: 'window', action: 'alwaysOnTop', value });
}

export function setWindowOpacity(value: number): void {
  postToHost({ type: 'window', action: 'opacity', value: Math.min(1, Math.max(0.2, value)) });
}

export function setWindowAppearance(params: {
  opacity: number;
  blurStrength?: number;
  blurMode: string;
  tintColor: string;
  theme: string;
}): void {
  postToHost({
    type: 'window',
    action: 'appearance',
    opacity: Math.min(1, Math.max(0.2, params.opacity)),
    blurStrength: Math.min(60, Math.max(0, params.blurStrength ?? 28)),
    blurMode: params.blurMode,
    tintColor: params.tintColor,
    theme: params.theme
  });
}

interface WebViewHostEvents {
  addEventListener: (type: 'message', handler: (event: { data: unknown }) => void) => void;
  removeEventListener: (type: 'message', handler: (event: { data: unknown }) => void) => void;
}

export function onHostMessage(handler: (data: unknown) => void): () => void {
  const host = (window as WebViewWindow & { chrome?: { webview?: WebViewHostEvents } }).chrome?.webview;
  if (!host) return () => undefined;
  const listener = (event: { data: unknown }): void => handler(event.data);
  host.addEventListener('message', listener);
  return () => host.removeEventListener('message', listener);
}
