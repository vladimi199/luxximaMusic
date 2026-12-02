import type { JSX } from 'react';
import type { IconName } from '../icons';
import type { PanelId, PanelProps } from '../layout';
import { LibraryPanel } from './Library';
import { PlaylistsPanel } from './Playlists';
import { MixPanel } from './Mix';
import { SearchPanel } from './Search';
import { PlayerPanel } from './PlayerPanel';
import { CachePanel } from './Cache';
import { SettingsPanel } from './Settings';

export interface PanelMeta {
  title: string;
  icon: IconName;
  hint: string;
}

export const PANELS: Record<PanelId, PanelMeta> = {
  library: { title: 'Моя музыка', icon: 'music', hint: 'Треки из вашей библиотеки' },
  playlists: { title: 'Плейлисты', icon: 'queue', hint: 'Плейлисты и подборки' },
  mix: { title: 'VK Mix', icon: 'sparkles', hint: 'Персональный микс' },
  search: { title: 'Поиск', icon: 'search', hint: 'Каталог ВКонтакте' },
  player: { title: 'Плеер', icon: 'disc', hint: 'Текущий трек и очередь' },
  cache: { title: 'Офлайн', icon: 'download', hint: 'Скачанные треки' },
  settings: { title: 'Настройки', icon: 'settings', hint: 'Внешний вид и поведение' }
};

export const PANEL_ORDER: PanelId[] = ['library', 'playlists', 'mix', 'search', 'player', 'cache', 'settings'];

export function PanelContent({ panel, layout, setLayout }: { panel: PanelId } & PanelProps): JSX.Element {
  switch (panel) {
    case 'library':
      return <LibraryPanel />;
    case 'playlists':
      return <PlaylistsPanel />;
    case 'mix':
      return <MixPanel />;
    case 'search':
      return <SearchPanel />;
    case 'player':
      return <PlayerPanel />;
    case 'cache':
      return <CachePanel />;
    case 'settings':
      return <SettingsPanel layout={layout} setLayout={setLayout} />;
    default:
      return <div className="empty-state">Панель не найдена</div>;
  }
}
