import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { glass, config, type GlassOptions, type TabsOptions, type ControlOptions, type ScrubberOptions } from '../lib/liquid-glass';
import { cn } from '../format';

// Keep audio effects off by default (can be toggled later)
config.sound = 0;

export function GlassPanel({
  as: Tag = 'div',
  className,
  style,
  options,
  children,
  ...rest
}: {
  as?: 'div' | 'section' | 'header' | 'footer' | 'aside' | 'article';
  className?: string;
  style?: CSSProperties;
  options?: GlassOptions;
  children?: ReactNode;
} & React.HTMLAttributes<HTMLElement>): React.JSX.Element {
  const ref = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    glass(el, { type: 'panel', ...(options ?? {}) });
    return () => {
      glass.remove(el);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const optionsKey = options ? JSON.stringify(options) : '';

  useEffect(() => {
    const el = ref.current;
    if (!el || !options) return;
    const ctrl = glass.get(el);
    if (ctrl) ctrl.set(options);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [optionsKey]);

  return (
    <Tag
      ref={ref as never}
      className={cn('lg-surface', 'lg-host', className)}
      style={style}
      {...rest}
    >
      {children}
    </Tag>
  );
}

export function GlassTabs({
  className,
  style,
  options,
  activeKey,
  hasActive = true,
  children,
  ...rest
}: {
  className?: string;
  style?: CSSProperties;
  options?: TabsOptions;
  activeKey?: string | number;
  hasActive?: boolean;
  children?: ReactNode;
} & React.HTMLAttributes<HTMLElement>): React.JSX.Element {
  const ref = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    glass(el, {
      type: 'tabs',
      bar: false,
      drop: { kind: 'loupe', speed: 20, stretch: 0.85, zoom: 1.06, rainbow: 1.2 },
      ...(options ?? {})
    });
    return () => {
      glass.remove(el);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-sync the refracting drop whenever React updates active tab state
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ctrl = glass.get(el);
    if (ctrl) ctrl.refresh();
  }, [activeKey, hasActive]);

  return (
    <nav
      ref={ref}
      className={cn('lg-tabs-bar', 'lg-host', 'lg-tabs', className)}
      data-has-active={hasActive ? 'true' : 'false'}
      style={style}
      {...rest}
    >
      {children}
    </nav>
  );
}

export function LiquidSlider({
  label,
  valueText,
  min,
  max,
  step,
  value,
  dataSetting,
  disabled,
  onChange,
  options
}: {
  label: string;
  valueText: string;
  min: number;
  max: number;
  step: number;
  value: number;
  dataSetting?: string;
  disabled?: boolean;
  onChange: (next: number) => void;
  options?: ControlOptions;
}): React.JSX.Element {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    glass(el, { type: 'slider', ...(options ?? {}) });
    return () => {
      glass.remove(el);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const ctrl = glass.get(el);
    if (ctrl) ctrl.refresh();
  }, [value, min, max]);

  return (
    <div className="lg-slider-field">
      <div className="lg-slider-head">
        <span className="lg-slider-label">{label}</span>
        <span className="lg-slider-value">{valueText}</span>
      </div>
      <div ref={hostRef} className="lg-slider-control lg-host lg-slider">
        <input
          type="range"
          aria-label={label}
          data-setting={dataSetting}
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(Number(event.target.value))}
          onInput={(event) => onChange(Number((event.target as HTMLInputElement).value))}
        />
      </div>
    </div>
  );
}

export function LiquidScrubber({
  min,
  max,
  step = 0.5,
  value,
  disabled,
  ariaLabel,
  onChange,
  options,
  className
}: {
  min: number;
  max: number;
  step?: number;
  value: number;
  disabled?: boolean;
  ariaLabel: string;
  onChange: (next: number) => void;
  options?: ScrubberOptions;
  className?: string;
}): React.JSX.Element {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    glass(el, { type: 'scrubber', bar: 6, ...(options ?? {}) });
    return () => {
      glass.remove(el);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const ctrl = glass.get(el);
    if (ctrl) ctrl.refresh();
  }, [value, max]);

  return (
    <div ref={hostRef} className={cn('lg-scrubber-control', 'lg-host', 'lg-scrubber', className)}>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(event) => onChange(Number(event.target.value))}
        onInput={(event) => onChange(Number((event.target as HTMLInputElement).value))}
      />
    </div>
  );
}

export function LiquidSwitch({
  checked,
  ariaLabel,
  dataAction,
  disabled,
  onChange
}: {
  checked: boolean;
  ariaLabel: string;
  dataAction?: string;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}): React.JSX.Element {
  const hostRef = useRef<HTMLLabelElement | null>(null);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    glass(el, { type: 'switch' });
    return () => {
      glass.remove(el);
    };
  }, []);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const ctrl = glass.get(el);
    if (ctrl) ctrl.refresh();
  }, [checked]);

  return (
    <label ref={hostRef} className="lg-switch-control lg-host lg-switch" data-action={dataAction}>
      <input
        type="checkbox"
        aria-label={ariaLabel}
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}
