export interface Track {
  key: string;
  id: number;
  ownerId: number;
  title: string;
  artist: string;
  album?: string | null;
  durationSec: number;
  genre?: string | null;
  year?: number | null;
  url?: string | null;
  photo?: string | null;
  isDemo: boolean;
  energy?: number | null;
  bpm?: number | null;
  available: boolean;
  cached: boolean;
}

export interface Playlist {
  key: string;
  id: number;
  ownerId: number;
  title: string;
  description?: string | null;
  photo?: string | null;
  count: number;
  accessKey?: string | null;
  tracks?: Track[] | null;
}

export interface AuthUser {
  id: number;
  firstName: string;
  lastName: string;
  fullName: string;
  photo?: string | null;
  screenName?: string | null;
}

export interface AuthInfo {
  authenticated: boolean;
  demo: boolean;
  user?: AuthUser | null;
  audioAvailable: boolean;
  provider: 'demo' | 'oAuth' | 'password' | 'manualToken';
  warning?: string | null;
  expiresAt?: string | null;
}

export type BlurMode = 'off' | 'blur' | 'acrylic' | 'mica';
export type ThemeName = 'dark' | 'light' | 'system';

export interface Settings {
  theme: ThemeName;
  accent: string;
  accentSecondary: string;
  windowOpacity: number;
  panelOpacity: number;
  blurMode: BlurMode;
  blurStrength: number;
  glassSaturation: number;
  texture: boolean;
  tintColor: string;
  fontFamily: string;
  fontSize: number;
  density: 'compact' | 'normal' | 'comfortable';
  reduceMotion: boolean;
  novelty: number;
  crossfadeSec: number;
  cacheLimitMb: number;
  startMinimized: boolean;
  alwaysOnTop: boolean;
  language: string;
  backgroundFileName?: string | null;
  backgroundKind?: 'none' | 'image' | 'video';
  backgroundOpacity?: number;
  backgroundBlur?: number;
  transparentPanels?: boolean;
}

export interface LibraryResponse {
  tracks: Track[];
  playlists: Playlist[];
  recommendations: Track[];
  totalTracks: number;
  totalPlaylists: number;
  counts: { tracks: number; playlists: number; cached: number };
  albums?: CatalogAlbum[];
}

export interface MixItem {
  track: Track;
  score: number;
  reason: string;
}

export interface MixResponse {
  queue: MixItem[];
  seed: number;
  novelty: number;
  candidates: number;
}

export interface CachedItem {
  key: string;
  fileName: string;
  sizeBytes: number;
  lastAccessUtc: string;
  createdUtc: string;
}

export interface CacheInfo {
  items: CachedItem[];
  count: number;
  sizeBytes: number;
  limitBytes: number;
}

export type { PanelId } from './layout';

export interface AppMe {
  user: { id: number; email: string; displayName: string; createdAt: string };
  vkUserId?: number | null;
}

export interface AppProfile {
  user: { id: number; email: string; displayName: string; createdAt: string };
  isDemo: boolean;
  vkLinked: boolean;
  vk: AuthInfo;
  stats: {
    likesCount: number;
    playlistsCount: number;
    cachedCount: number;
    cachedBytes: number;
    playsCount: number;
    completedCount: number;
    skipsCount: number;
  };
}

export interface CatalogAlbum {
  id: string;
  title: string;
  artist?: string;
  creator?: string;
  year?: number | null;
  cover?: string | null;
  trackCount: number;
}

export interface CatalogHome {
  albums: CatalogAlbum[];
  tracks: Track[];
}

export interface CatalogAlbumDetail {
  album: CatalogAlbum;
  description?: string | null;
  tracks: Track[];
}
