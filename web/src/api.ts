import type {
  AppMe,
  AppProfile,
  AuthInfo,
  CacheInfo,
  CatalogAlbum,
  CatalogAlbumDetail,
  CatalogHome,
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
  mix: (count: number, novelty: number, seed?: number, source?: 'mixed' | 'likes' | 'vk') =>
    request<MixResponse>(`/api/mix/queue${qs({ count, novelty, seed, source })}`),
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
  uploadBackground: async (file: File): Promise<Settings> => {
    const form = new FormData();
    form.append('file', file);
    const response = await fetch('/api/background', {
      method: 'POST',
      credentials: 'same-origin',
      body: form
    });
    if (!response.ok) {
      let body: ErrorBody = {};
      try {
        body = (await response.json()) as ErrorBody;
      } catch {
        // ignore
      }
      throw new ApiError(response.status, body.error?.code ?? 'http', body.error?.message ?? `Ошибка ${response.status}`);
    }
    return (await response.json()) as Settings;
  },
  deleteBackground: () => request<Settings>('/api/background', { method: 'DELETE' }),
  backgroundUrl: (fileName: string) => `/api/background?v=${encodeURIComponent(fileName)}`,
  layout: (name: string) => request<unknown>(`/api/layouts/${encodeURIComponent(name)}`),
  saveLayout: (name: string, layout: unknown) =>
    request<{ saved: boolean }>(`/api/layouts/${encodeURIComponent(name)}`, {
      method: 'PUT',
      body: JSON.stringify(layout)
    }),
  fonts: () => request<{ fonts: string[] }>('/api/fonts'),
  me: () => request<AppMe>('/api/app/me'),
  profile: () => request<AppProfile>('/api/app/profile'),
  appRegister: (email: string, password: string, displayName: string) =>
    request<AppMe>('/api/app/register', {
      method: 'POST',
      body: JSON.stringify({ email, password, displayName })
    }),
  appLogin: (email: string, password: string) =>
    request<AppMe>('/api/app/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  appDemo: () => request<AppMe>('/api/app/demo', { method: 'POST' }),
  appLogout: () => request<{ ok: boolean }>('/api/app/logout', { method: 'POST' }),
  likes: () => request<{ keys: string[] }>('/api/app/likes'),
  toggleLike: (trackKey: string) =>
    request<{ liked: boolean }>(`/api/app/likes/${encodeURIComponent(trackKey)}`, { method: 'POST' }),
  appPlaylists: () => request<{ playlists: { id: number; key: string; title: string; count: number; tracks: string[] }[] }>('/api/app/playlists'),
  appCreatePlaylist: (title: string) =>
    request<{ id: number; key: string; title: string; count: number }>('/api/app/playlists', {
      method: 'POST',
      body: JSON.stringify({ title })
    }),
  appAddToPlaylist: (id: number, key: string) =>
    request<{ ok: boolean }>(`/api/app/playlists/${id}/tracks`, {
      method: 'POST',
      body: JSON.stringify({ key })
    }),
  catalogHome: (limit = 12) => request<CatalogHome>(`/api/catalog/home${qs({ limit })}`),
  catalogAlbum: (id: string) => request<CatalogAlbumDetail>(`/api/catalog/albums/${encodeURIComponent(id)}`),
  catalogSearch: (query: string, limit = 20) =>
    request<{ query: string; albums: CatalogAlbum[]; tracks: Track[] }>(
      `/api/catalog/search${qs({ q: query, limit })}`
    )
};

export const streamUrl = (key: string): string => `/api/stream/${encodeURIComponent(key)}`;
