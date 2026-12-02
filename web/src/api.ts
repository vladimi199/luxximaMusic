import type {
  AuthInfo,
  CacheInfo,
  LibraryResponse,
  MixResponse,
  Playlist,
  Settings,
  Track
} from './types';

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly vkCode?: number;

  constructor(status: number, code: string, message: string, vkCode?: number) {
    super(message);
    this.status = status;
    this.code = code;
    this.vkCode = vkCode;
  }
}

interface ErrorBody {
  error?: { code?: string; message?: string; vkCode?: number };
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
      ...init
    });
  } catch {
    throw new ApiError(0, 'network', 'Нет связи с локальным сервером приложения.');
  }

  if (!response.ok) {
    let body: ErrorBody = {};
    try {
      body = (await response.json()) as ErrorBody;
    } catch {
      // ignore non-json errors
    }
    throw new ApiError(
      response.status,
      body.error?.code ?? 'http',
      body.error?.message ?? `Ошибка ${response.status}`,
      body.error?.vkCode
    );
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

const qs = (params: Record<string, string | number | undefined | null>): string => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  }
  const s = search.toString();
  return s ? `?${s}` : '';
};

export const api = {
  status: () => request<AuthInfo>('/api/auth/status'),
  demo: () => request<AuthInfo>('/api/auth/demo', { method: 'POST' }),
  passwordStart: (login: string, password: string) =>
    request<{ step: string; hint?: string; message?: string }>('/api/auth/password/start', {
      method: 'POST',
      body: JSON.stringify({ login, password })
    }),
  passwordCode: (code: string, password?: string) =>
    request<{ step: string; hint?: string; message?: string }>('/api/auth/password/code', {
      method: 'POST',
      body: JSON.stringify({ code, password })
    }),
  token: (token: string) =>
    request<AuthInfo>('/api/auth/token', { method: 'POST', body: JSON.stringify({ token }) }),
  logout: () => request<AuthInfo>('/api/auth/logout', { method: 'POST' }),
  library: (offset = 0, count = 500) =>
    request<LibraryResponse>(`/api/library${qs({ offset, count })}`),
  playlist: (key: string) => request<Playlist>(`/api/playlists/${encodeURIComponent(key)}`),
  addTracks: (key: string, trackIds: string[]) =>
    request<Playlist>(`/api/playlists/${encodeURIComponent(key)}/tracks`, {
      method: 'POST',
      body: JSON.stringify({ trackIds })
    }),
  removeTrack: (key: string, trackId: string) =>
    request<Playlist>(
      `/api/playlists/${encodeURIComponent(key)}/tracks/${encodeURIComponent(trackId)}`,
      { method: 'DELETE' }
    ),
  search: (query: string, offset = 0, count = 50) =>
    request<{ tracks: Track[]; total: number; query: string }>(
      `/api/search${qs({ q: query, offset, count })}`
    ),
  mix: (count: number, novelty: number, seed?: number) =>
    request<MixResponse>(`/api/mix/queue${qs({ count, novelty, seed })}`),
  playEvent: (trackId: string, type: string, position = 0) =>
    request<{ ok: boolean }>('/api/playback/event', {
      method: 'POST',
      body: JSON.stringify({ trackId, type, position })
    }),
  history: () => request<{ events: { trackKey: string; type: string }[] }>('/api/history'),
  cache: () => request<CacheInfo>('/api/cache'),
  cacheTrack: (key: string) =>
    request<{ cached: boolean; key: string; sizeBytes: number }>(
      `/api/cache/${encodeURIComponent(key)}`,
      { method: 'POST' }
    ),
  removeCache: (key: string) =>
    request<{ cached: boolean; key: string; sizeBytes: number }>(
      `/api/cache/${encodeURIComponent(key)}`,
      { method: 'DELETE' }
    ),
  settings: () => request<Settings>('/api/settings'),
  saveSettings: (patch: Partial<Settings>) =>
    request<Settings>('/api/settings', { method: 'PUT', body: JSON.stringify(patch) }),
  layout: (name: string) => request<unknown>(`/api/layouts/${encodeURIComponent(name)}`),
  saveLayout: (name: string, layout: unknown) =>
    request<{ saved: boolean }>(`/api/layouts/${encodeURIComponent(name)}`, {
      method: 'PUT',
      body: JSON.stringify(layout)
    }),
  fonts: () => request<{ fonts: string[] }>('/api/fonts')
};

export const streamUrl = (key: string): string => `/api/stream/${encodeURIComponent(key)}`;
