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
  return Boolean((window as WebViewWindow).chrome?.webview);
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

export function openVkOAuth(): void {
  if (!postToHost({ type: 'auth', action: 'oauth' })) {
    window.open('https://oauth.vk.com/authorize?client_id=2685278&scope=audio,offline&redirect_uri=https://oauth.vk.com/blank.html&display=page&response_type=token&revoke=1', '_blank', 'width=520,height=720');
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
