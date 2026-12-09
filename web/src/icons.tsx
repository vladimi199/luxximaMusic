import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function base({ size = 18, ...props }: IconProps): SVGProps<SVGSVGElement> {
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    ...props
  };
}

export const Icon = {
  play: (p: IconProps) => (
    <svg aria-hidden="true" {...base(p)} fill="currentColor" stroke="none">
      <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10-6.5a1 1 0 0 0 0-1.72l-10-6.5A1 1 0 0 0 8 5.5Z" />
    </svg>
  ),
  pause: (p: IconProps) => (
    <svg aria-hidden="true" {...base(p)} fill="currentColor" stroke="none">
      <rect x="7" y="5" width="3.6" height="14" rx="1.2" />
      <rect x="13.4" y="5" width="3.6" height="14" rx="1.2" />
    </svg>
  ),
  next: (p: IconProps) => (
    <svg aria-hidden="true" {...base(p)} fill="currentColor" stroke="none">
      <path d="M6 5.6v12.8a1 1 0 0 0 1.53.85l8.4-5.4v4.55a1 1 0 0 0 2 0V5.6a1 1 0 0 0-2 0v4.55l-8.4-5.4A1 1 0 0 0 6 5.6Z" />
    </svg>
  ),
  prev: (p: IconProps) => (
    <svg aria-hidden="true" {...base(p)} fill="currentColor" stroke="none">
      <path d="M18 5.6v12.8a1 1 0 0 1-1.53.85l-8.4-5.4v4.55a1 1 0 0 1-2 0V5.6a1 1 0 0 1 2 0v4.55l8.4-5.4A1 1 0 0 1 18 5.6Z" />
    </svg>
  ),
  search: (p: IconProps) => (
    <svg aria-hidden="true" {...base(p)}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </svg>
  ),
  music: (p: IconProps) => (
    <svg aria-hidden="true" {...base(p)}>
      <path d="M9 18V6.8a1 1 0 0 1 .8-1l9-1.8a1 1 0 0 1 1.2 1V16" />
      <circle cx="6.5" cy="18" r="2.8" />
      <circle cx="17.5" cy="16" r="2.8" />
    </svg>
  ),
  disc: (p: IconProps) => (
    <svg aria-hidden="true" {...base(p)}>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="2.6" />
      <path d="M12 3v3M21 12h-3M12 21v-3M3 12h3" />
    </svg>
  ),
  sparkles: (p: IconProps) => (
    <svg aria-hidden="true" {...base(p)}>
      <path d="M12 3.5 13.8 9l5.5 1.8-5.5 1.8L12 18.1l-1.8-5.5L4.7 10.8 10.2 9 12 3.5Z" />
      <path d="M18.5 16.5 19.3 19l2.5.8-2.5.8-.8 2.5-.8-2.5-2.5-.8 2.5-.8.8-2.5Z" />
    </svg>
  ),
  sliders: (p: IconProps) => (
    <svg aria-hidden="true" {...base(p)}>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2.2" />
      <circle cx="9" cy="17" r="2.2" />
    </svg>
  ),
  settings: (p: IconProps) => (
    <svg aria-hidden="true" {...base(p)}>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M19.4 14.5a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.11-1.56 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.66 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06A2 2 0 1 1 7.1 4.14l.06.06a1.7 1.7 0 0 0 1.87.34H9.1A1.7 1.7 0 0 0 10.13 3V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.56 1.03H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1.03Z" />
    </svg>
  ),
  x: (p: IconProps) => (
    <svg aria-hidden="true" {...base(p)}>
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  ),
  plus: (p: IconProps) => (
    <svg aria-hidden="true" {...base(p)}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  ),
  heart: (p: IconProps) => (
    <svg aria-hidden="true" {...base(p)}>
      <path d="M12 20.3S4 15.1 4 9.6A4.4 4.4 0 0 1 12 6.7a4.4 4.4 0 0 1 8 2.9c0 5.5-8 10.7-8 10.7Z" />
    </svg>
  ),
  volume: (p: IconProps) => (
    <svg aria-hidden="true" {...base(p)}>
      <path d="M11 5.5 6.5 9H3v6h3.5L11 18.5v-13Z" />
      <path d="M15.5 9.2a4 4 0 0 1 0 5.6M18.2 6.8a7.5 7.5 0 0 1 0 10.4" />
    </svg>
  ),
  download: (p: IconProps) => (
    <svg aria-hidden="true" {...base(p)}>
      <path d="M12 4v10M8 10.5 12 14.5l4-4" />
      <path d="M5 19h14" />
    </svg>
  ),
  layout: (p: IconProps) => (
    <svg aria-hidden="true" {...base(p)}>
      <rect x="3.5" y="4" width="17" height="16" rx="2.2" />
      <path d="M9.5 4v16M9.5 12h11" />
    </svg>
  ),
  radio: (p: IconProps) => (
    <svg aria-hidden="true" {...base(p)}>
      <circle cx="12" cy="12" r="2.4" />
      <path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 16.2a6 6 0 0 0 0-8.4M5 5a10 10 0 0 0 0 14M19 19a10 10 0 0 0 0-14" />
    </svg>
  ),
  queue: (p: IconProps) => (
    <svg aria-hidden="true" {...base(p)}>
      <path d="M4 7h11M4 12h11M4 17h7" />
      <path d="M18 10v7.5" />
      <circle cx="16.2" cy="18" r="1.8" fill="currentColor" stroke="none" />
    </svg>
  ),
  logout: (p: IconProps) => (
    <svg aria-hidden="true" {...base(p)}>
      <path d="M15 5h3a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-3" />
      <path d="M10 8l-4 4 4 4M6 12h9" />
    </svg>
  ),
  refresh: (p: IconProps) => (
    <svg aria-hidden="true" {...base(p)}>
      <path d="M20 11a8 8 0 1 0-2.3 6.3" />
      <path d="M20 4v7h-7" />
    </svg>
  ),
  minimize: (p: IconProps) => (
    <svg aria-hidden="true" {...base(p)}>
      <path d="M6 12h12" />
    </svg>
  ),
  maximize: (p: IconProps) => (
    <svg aria-hidden="true" {...base(p)}>
      <rect x="6" y="6" width="12" height="12" rx="1.5" />
    </svg>
  ),
  chevronDown: (p: IconProps) => (
    <svg aria-hidden="true" {...base(p)}>
      <path d="m7 10 5 5 5-5" />
    </svg>
  ),
  trash: (p: IconProps) => (
    <svg aria-hidden="true" {...base(p)}>
      <path d="M4.5 7h15M9 7V5.2A1.2 1.2 0 0 1 10.2 4h3.6A1.2 1.2 0 0 1 15 5.2V7M7 7l.8 12.1A1.9 1.9 0 0 0 9.7 21h4.6a1.9 1.9 0 0 0 1.9-1.9L17 7" />
    </svg>
  ),
  pin: (p: IconProps) => (
    <svg aria-hidden="true" {...base(p)}>
      <path d="M9 4h6l-1 5 4 4H6l4-4-1-5Z" />
      <path d="M12 13v7" />
    </svg>
  ),
  user: (p: IconProps) => (
    <svg aria-hidden="true" {...base(p)}>
      <circle cx="12" cy="8.5" r="3.8" />
      <path d="M5 20a7 7 0 0 1 14 0" />
    </svg>
  ),
  link: (p: IconProps) => (
    <svg aria-hidden="true" {...base(p)}>
      <path d="M10 13a4.5 4.5 0 0 0 6.4 0l2.1-2.1a4.5 4.5 0 0 0-6.4-6.4L10.8 5.8" />
      <path d="M14 11a4.5 4.5 0 0 0-6.4 0l-2.1 2.1a4.5 4.5 0 0 0 6.4 6.4l1.3-1.3" />
    </svg>
  )
};

export type IconName = keyof typeof Icon;
