import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../icons';
import { cn, formatTime } from '../format';
import type { Track } from '../types';

interface HalftoneDot {
  cx: number;
  cy: number;
  r: number;
  fill: string;
  opacity: number;
  layer: 0 | 1;
}

interface SampledHalftone {
  bg: string;
  dots: HalftoneDot[];
}

const sampledCache = new Map<string, SampledHalftone | 'miss'>();
const inflightLoads = new Map<string, Promise<SampledHalftone | 'miss'>>();

function buildCoverApiUrl(track?: (Pick<Track, 'photo' | 'title' | 'artist'> & { isDemo?: boolean }) | null): string | null {
  if (!track || track.isDemo) return null;
  const params = new URLSearchParams();
  if (track.photo) {
    params.set('url', track.photo);
  } else {
    const artist = (track.artist ?? '').trim();
    const title = (track.title ?? '').trim();
    if (!artist && !title) return null;
    if (artist) params.set('artist', artist);
    if (title) params.set('title', title);
  }
  return `/api/cover?${params.toString()}`;
}

function sampleImageToHalftone(url: string, grid: number): Promise<SampledHalftone | 'miss'> {
  const cacheKey = `${url}::${grid}`;
  const existing = sampledCache.get(cacheKey);
  if (existing) return Promise.resolve(existing);

  const pending = inflightLoads.get(cacheKey);
  if (pending) return pending;

  const task = new Promise<SampledHalftone | 'miss'>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = grid;
        canvas.height = grid;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          sampledCache.set(cacheKey, 'miss');
          resolve('miss');
          return;
        }
        ctx.drawImage(img, 0, 0, grid, grid);
        const data = ctx.getImageData(0, 0, grid, grid).data;

        let lumSum = 0;
        const total = grid * grid;
        for (let i = 0; i < data.length; i += 4) {
          lumSum += (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
        }
        const avgLum = lumSum / total;
        const isDarkCover = avgLum < 0.48;
        const bg = isDarkCover ? '#121216' : '#f4f4f6';

        const step = 100 / grid;
        const maxR = step * 0.46;
        const minR = step * 0.14;
        const dots: HalftoneDot[] = [];

        for (let row = 0; row < grid; row++) {
          const cy = row * step + step * 0.5;
          for (let col = 0; col < grid; col++) {
            const cx = col * step + step * 0.5;
            const idx = (row * grid + col) * 4;
            const rCh = data[idx];
            const gCh = data[idx + 1];
            const bCh = data[idx + 2];
            const lum = (0.299 * rCh + 0.587 * gCh + 0.114 * bCh) / 255;

            // На тёмной подложке крупнее яркие точки, на светлой — тёмные/насыщенные
            const weight = isDarkCover ? Math.max(0.18, lum) : Math.max(0.18, 1 - lum * 0.85);
            const r = minR + weight * (maxR - minR);

            dots.push({
              cx: Number(cx.toFixed(2)),
              cy: Number(cy.toFixed(2)),
              r: Number(r.toFixed(2)),
              fill: `rgb(${rCh},${gCh},${bCh})`,
              opacity: Number((0.45 + weight * 0.55).toFixed(2)),
              layer: (row + col) % 2 === 0 ? 0 : 1
            });
          }
        }

        const result: SampledHalftone = { bg, dots };
        sampledCache.set(cacheKey, result);
        resolve(result);
      } catch {
        sampledCache.set(cacheKey, 'miss');
        resolve('miss');
      }
    };
    img.onerror = () => {
      sampledCache.set(cacheKey, 'miss');
      resolve('miss');
    };
    img.src = url;
  }).finally(() => {
    inflightLoads.delete(cacheKey);
  });

  inflightLoads.set(cacheKey, task);
  return task;
}

function HalftoneSvg({ bg, dots }: SampledHalftone): React.JSX.Element {
  return (
    <svg
      className="dot-cover-svg"
      viewBox="0 0 100 100"
      preserveAspectRatio="xMidYMid slice"
      style={{ background: bg }}
      aria-hidden="true"
    >
      <g className="dot-cover-layer layer-a">
        {dots
          .filter((d) => d.layer === 0)
          .map((d, idx) => (
            <circle key={idx} cx={d.cx} cy={d.cy} r={d.r} fill={d.fill} fillOpacity={d.opacity} />
          ))}
      </g>
      <g className="dot-cover-layer layer-b">
        {dots
          .filter((d) => d.layer === 1)
          .map((d, idx) => (
            <circle key={idx} cx={d.cx} cy={d.cy} r={d.r} fill={d.fill} fillOpacity={d.opacity} />
          ))}
      </g>
    </svg>
  );
}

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
  track?: Pick<Track, 'photo' | 'title' | 'genre' | 'artist'> & { isDemo?: boolean } | null;
  size?: number;
  className?: string;
}): React.JSX.Element {
  const seedText = `${track?.title ?? 'track'}|${track?.artist ?? 'artist'}|${track?.genre ?? ''}`;
  const coverUrl = buildCoverApiUrl(track);
  const grid = size >= 110 ? 18 : size >= 52 ? 14 : 10;
  const cacheKey = coverUrl ? `${coverUrl}::${grid}` : null;

  const [sampled, setSampled] = useState<SampledHalftone | null>(() => {
    if (!cacheKey) return null;
    const hit = sampledCache.get(cacheKey);
    return hit && hit !== 'miss' ? hit : null;
  });

  useEffect(() => {
    if (!coverUrl || !cacheKey) {
      setSampled(null);
      return;
    }
    const hit = sampledCache.get(cacheKey);
    if (hit) {
      setSampled(hit === 'miss' ? null : hit);
      return;
    }

    let alive = true;
    void sampleImageToHalftone(coverUrl, grid).then((result) => {
      if (alive) setSampled(result === 'miss' ? null : result);
    });
    return () => {
      alive = false;
    };
  }, [coverUrl, cacheKey, grid]);

  return (
    <div
      className={cn('cover is-dot-cover', sampled && 'has-real-halftone', className)}
      style={{
        width: size,
        height: size
      }}
      aria-hidden
    >
      {sampled ? (
        <HalftoneSvg bg={sampled.bg} dots={sampled.dots} />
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
