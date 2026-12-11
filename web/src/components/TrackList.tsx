import { useMemo } from 'react';
import { Icon } from '../icons';
import { cn, formatTime } from '../format';
import type { Track } from '../types';

const DOT_PALETTES = [
  { bg: '#f4f4f6', dotA: '#18181b', dotB: '#71717a', dotC: '#a1a1aa' },
  { bg: '#151519', dotA: '#f4f4f5', dotB: '#a1a1aa', dotC: '#52525b' },
  { bg: '#f5f0f0', dotA: '#1c1917', dotB: '#dc2626', dotC: '#fb7185' },
  { bg: '#eef2ff', dotA: '#1e1b4b', dotB: '#3b82f6', dotC: '#93c5fd' },
  { bg: '#18161d', dotA: '#f5f3ff', dotB: '#a78bfa', dotC: '#6d28d9' },
  { bg: '#f6f5f0', dotA: '#1c1917', dotB: '#d97706', dotC: '#fbbf24' },
  { bg: '#111618', dotA: '#ecfeff', dotB: '#38bdf8', dotC: '#0284c7' },
  { bg: '#f3f4f6', dotA: '#111827', dotB: '#4b5563', dotC: '#9ca3af' }
] as const;

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededRandom(seed: number): () => number {
  let s = seed || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function DotArtwork({ seedText, size }: { seedText: string; size: number }): React.JSX.Element {
  const art = useMemo(() => {
    const seed = hashSeed(seedText);
    const rand = seededRandom(seed);
    const palette = DOT_PALETTES[seed % DOT_PALETTES.length];
    const grid = size >= 110 ? 13 : size >= 52 ? 10 : 7;
    const view = 100;
    const step = view / grid;

    // 3 органических метабола для уникального halftone-рисунка обложки
    const blobs = [
      { x: 22 + rand() * 56, y: 22 + rand() * 56, r: 22 + rand() * 16 },
      { x: 18 + rand() * 64, y: 18 + rand() * 64, r: 18 + rand() * 14 },
      { x: 20 + rand() * 60, y: 20 + rand() * 60, r: 14 + rand() * 12 }
    ];

    const dots: { cx: number; cy: number; r: number; fill: string; opacity: number; layer: 0 | 1 }[] = [];
    for (let row = 0; row < grid; row++) {
      const cy = row * step + step * 0.5;
      for (let col = 0; col < grid; col++) {
        const cx = col * step + step * 0.5;
        let field = 0;
        let dominant = 0;
        let best = 0;
        for (let i = 0; i < blobs.length; i++) {
          const b = blobs[i];
          const dx = cx - b.x;
          const dy = cy - b.y;
          const contrib = (b.r * b.r) / (dx * dx + dy * dy + 65);
          field += contrib;
          if (contrib > best) {
            best = contrib;
            dominant = i;
          }
        }
        const normalized = Math.min(1, Math.max(0, (field - 0.55) / 1.45));
        const maxR = step * 0.44;
        const r = 0.7 + normalized * (maxR - 0.7);
        const fill = dominant === 0 ? palette.dotA : dominant === 1 ? palette.dotB : palette.dotC;
        const opacity = 0.16 + normalized * 0.82;
        dots.push({
          cx: Number(cx.toFixed(2)),
          cy: Number(cy.toFixed(2)),
          r: Number(r.toFixed(2)),
          fill,
          opacity: Number(opacity.toFixed(2)),
          layer: (row + col) % 2 === 0 ? 0 : 1
        });
      }
    }
    return { palette, dots };
  }, [seedText, size]);

  return (
    <svg
      className="dot-cover-svg"
      viewBox="0 0 100 100"
      preserveAspectRatio="xMidYMid slice"
      style={{ background: art.palette.bg }}
      aria-hidden="true"
    >
      <g className="dot-cover-layer layer-a">
        {art.dots
          .filter((d) => d.layer === 0)
          .map((d, idx) => (
            <circle key={idx} cx={d.cx} cy={d.cy} r={d.r} fill={d.fill} fillOpacity={d.opacity} />
          ))}
      </g>
      <g className="dot-cover-layer layer-b">
        {art.dots
          .filter((d) => d.layer === 1)
          .map((d, idx) => (
            <circle key={idx} cx={d.cx} cy={d.cy} r={d.r} fill={d.fill} fillOpacity={d.opacity} />
          ))}
      </g>
    </svg>
  );
}

export function Cover({
  track,
  size = 44,
  className
}: {
  track?: Pick<Track, 'photo' | 'title' | 'genre' | 'artist'> | null;
  size?: number;
  className?: string;
}): React.JSX.Element {
  const seedText = `${track?.title ?? 'track'}|${track?.artist ?? 'artist'}|${track?.genre ?? ''}`;
  const hasPhoto = Boolean(track?.photo);

  return (
    <div
      className={cn('cover', hasPhoto ? 'has-photo' : 'is-dot-cover', className)}
      style={{
        width: size,
        height: size
      }}
      aria-hidden
    >
      {hasPhoto ? (
        <img className="cover-img" src={track!.photo!} alt="" loading="lazy" />
      ) : (
        <DotArtwork seedText={seedText} size={size} />
      )}
    </div>
  );
}

export function TrackList({
  tracks,
  activeKey,
  playing,
  onPlay,
  onAdd,
  onLike,
  likedKeys,
  onRemove,
  compact,
  emptyText = 'Здесь пока нет треков'
}: {
  tracks: Track[];
  activeKey?: string | null;
  playing?: boolean;
  onPlay: (track: Track, index: number) => void;
  onAdd?: (track: Track) => void;
  onLike?: (track: Track) => void;
  likedKeys?: Set<string>;
  onRemove?: (track: Track) => void;
  compact?: boolean;
  emptyText?: string;
}): React.JSX.Element | null {
  if (tracks.length === 0) {
    return emptyText ? <div className="empty-state">{emptyText}</div> : null;
  }

  return (
    <div className={cn('track-list', compact && 'compact')}>
      {tracks.map((track, index) => {
        const active = activeKey === track.key;
        return (
          <div
            key={`${track.key}-${index}`}
            className={cn('track-row', active && 'is-active')}
            onClick={(event) => {
              if ((event.target as HTMLElement).closest('button, input, a')) return;
              onPlay(track, index);
            }}
          >
            <button
              type="button"
              className="track-play"
              onClick={() => onPlay(track, index)}
              title={active && playing ? 'Пауза' : 'Играть'}
            >
              {active && playing ? <Icon.pause size={15} /> : <Icon.play size={15} />}
            </button>
            <span className="track-index">{index + 1}</span>
            <Cover track={track} size={38} />
            <div className="track-main">
              <div className="track-title" title={track.title}>
                {track.title}
                {active && <span className="eq" aria-hidden><i /><i /><i /></span>}
              </div>
              <div className="track-artist" title={track.artist}>
                {track.artist}
                {track.genre && <span className="track-genre">{track.genre}</span>}
              </div>
            </div>
            {track.cached && <span className="badge cached" title="Сохранено офлайн">офлайн</span>}
            <span className="track-duration">{formatTime(track.durationSec)}</span>
            <div className="track-actions">
              {onLike && (
                <button
                  type="button"
                  className={cn('icon-btn small', likedKeys?.has(track.key) && 'is-liked')}
                  onClick={() => onLike(track)}
                  title="Нравится"
                >
                  <Icon.heart size={15} />
                </button>
              )}
              {onAdd && (
                <button type="button" className="icon-btn small" onClick={() => onAdd(track)} title="В очередь">
                  <Icon.plus size={15} />
                </button>
              )}
              {onRemove && (
                <button type="button" className="icon-btn small danger" onClick={() => onRemove(track)} title="Удалить из плейлиста">
                  <Icon.trash size={14} />
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
