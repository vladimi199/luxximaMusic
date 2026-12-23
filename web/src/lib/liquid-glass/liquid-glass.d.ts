/**
 * The look of a piece of glass. Every number can also be set in CSS as --glass-<name>.
 * The defaults of `shine`, `glow` and `shade` follow the colour of the glass: white glass
 * glows at the edge, dark and clear glass only catches a thin line.
 */
export interface GlassOptions {
  /** Width of the curved edge, px. Default 21. */
  bezel?: number;
  /** Thickness of the glass, px. Default 24. */
  depth?: number;
  /** How far it floats above the page, px. More bends more at the rim. Default 10. */
  gap?: number;
  /** Refractive index: 1 air, 1.33 water, 1.5 glass, 2.4 diamond. Default 1.5. */
  ior?: number;
  /**
   * Shape of the edge. 'lip' is turned up like the rim of a saucer and looks outwards. 'dome' and 'bowl' are no shapes but
   * plain numbers: at the very rim they look `depth` px inwards, whatever the glass is made of. Default 'soft'.
   */
  profile?: 'round' | 'soft' | 'drop' | 'lip' | 'dome' | 'bowl' | 'ring';
  /** Frost, px. A little of it takes the crumbs out of a busy picture, 0 is perfectly clear. Default 1. */
  blur?: number;
  /** 1 leaves colours as they are. Default 1.5. */
  saturate?: number;
  /** Below 1 dark and light come nearer to each other, and letters on the glass can be read on anything. Default 1. */
  contrast?: number;
  /** Above 1 the page looks brighter through the glass. Default 1. */
  bright?: number;
  /** How far the colours part along the rim, px. Default 0. */
  rainbow?: number;
  /** Above 1 the whole pane magnifies. Default 1. */
  zoom?: number;
  /** Edge, thickness, frost, rainbow and light, all times this: for things that are drawn large. Default 1. */
  scale?: number;
  /** Where the lamp is, degrees clockwise from the top. Default 0. */
  light?: number;
  /** The thin bright line on the edge, 0..1. */
  shine?: number;
  /** The soft light behind that line, 0..1. */
  glow?: number;
  /** The dark hairline around the glass, 0..1. */
  shade?: number;
  /** Thickness of the bright line, px. Default 1. */
  rim?: number;
  /** How much light comes out at the far side, 0..1. Default 1. */
  back?: number;
  /** How much of the bright line runs all the way round, 0..1. Default 0. */
  side?: number;
  /** Corner radius, px. By default the element's own border-radius. */
  radius?: number | null;
  /** Any CSS colour. By default the element's own background, thinned. */
  tint?: string | null;
  /** By default the glass is light where the text is dark, and the other way round. */
  tone?: 'light' | 'dark' | null;
  /** What to bend in Safari and Firefox: an element or a selector. */
  source?: Element | string | null;
  /** Safari and Firefox: may a shader draw the glass when the source is a photo or a film? false: they bend a copy with an SVG filter. Default true. */
  canvas?: boolean;
  /** 0..1, fades the whole effect. Cheap to animate. Default 1. */
  amount?: number;
}

/** The moving lens inside tabs, switches and sliders. In CSS: --glass-drop-<name>. */
export interface DropOptions extends Omit<GlassOptions, 'radius' | 'tint' | 'tone' | 'source' | 'canvas' | 'amount'> {
  /**
   * Tabs only. 'water' is a flat drop with a narrow rim. 'loupe' is one lens over everything under it: the page, the bar and
   * the labels. It has a look of its own, and so has its bar. Default 'water'.
   */
  kind?: 'water' | 'loupe';
  /** What it gains on every side when it lifts, as a part of its height. Default 0.16. */
  grow?: number;
  /** And this many times more at its ends. Default 1.33. */
  wide?: number;
  /** How much further the colours part at full speed. Default 2.4 times. */
  rush?: number;
  /** 0..1, how bright the rainbow is that runs along the rim while it moves. Default 0, for the knobs of switches and sliders 1. */
  glint?: number;
  /** How quickly it flies to another place: 10 slow, 30 snappy. Default 16.6. */
  speed?: number;
  /** How much it gives on the way: 0 is a stone, 1 is water. Default 1. */
  stretch?: number;
  /** 0..1, how far its rim draws out a label or a badge it passes over. Default 1. */
  smear?: number;
  /** 0..1, how much of its bar's colour stays in it. Default 1. */
  veil?: number;
  /** 0..1, how much of its bar's frost. With both at 0 the drop is as clear as water. Default 1. */
  frost?: number;
}

export interface TextOptions extends GlassOptions {
  /** How far corners are rounded off, px. By default about a fortieth of the height of the letters. */
  round?: number;
}

export interface TabsOptions extends GlassOptions {
  drop?: DropOptions;
  /** false: only the drop, no glass behind the bar. */
  bar?: boolean;
}

export interface ControlOptions {
  drop?: DropOptions;
  source?: Element | string | null;
}

/** The glass of a menu. By default it is clear on a picture that the page has named, and frosted anywhere else. `blur` is one frost for both. */
export interface MenuOptions extends GlassOptions {}

export interface ScrubberOptions {
  /** Thickness of the bar, px. In the hand it nearly doubles. Default 8. */
  bar?: number;
}

export interface Glass<O = GlassOptions> {
  readonly el: HTMLElement;
  /** Changes options; only what they touch is drawn again. */
  set(options: O): this;
  /** Reads size, colours and state again. Rarely needed: it watches the page itself. */
  refresh(): this;
  /** Takes the glass off and leaves the element as it was. */
  destroy(): void;
}

/** A panel, a button, or clear glass. */
export interface GlassPane extends Glass {
  /** The glass forms out of the light. `true` skips the show. Ends with the event `glass:shown`. */
  show(now?: boolean): this;
  /** It melts away. The element keeps its place in the layout. Ends with the event `glass:hidden`. */
  hide(now?: boolean): this;
  readonly shown: boolean;
}

export interface GlassTabs extends Glass<TabsOptions> {
  /** Index of the selected item. */
  readonly on: number;
  /** Clicks an item, exactly as a user would. */
  select(index: number): this;
  /** The bar forms out of the light and melts away, as a pane does. */
  show(now?: boolean): this;
  hide(now?: boolean): this;
  readonly shown: boolean;
}

/** A button that turns into a menu. The element holds the button and, after it, what it turns into. */
export interface GlassMenu extends Glass<MenuOptions> {
  /** It opens. The event `glass:open` comes at once, `glass:close` when it begins to close. */
  open(): this;
  close(): this;
  toggle(): this;
  readonly opened: boolean;
  /** The glass forms out of the light and melts away, as a pane does. */
  show(now?: boolean): this;
  hide(now?: boolean): this;
  readonly shown: boolean;
}

/**
 * Glass letters. Over an <img>, <video> or <canvas> named in `source` they break up into drops.
 * Anywhere else, and on machines that are too slow for it, they lie still.
 */
export interface GlassText extends Glass<TextOptions> {
  /** The letters around (x, y), in px from the top left corner of the text, fly apart. Reach and power are in heights of the letters. */
  splash(x: number, y: number, reach?: number, power?: number): this;
  /** The word starts as scattered drops and runs together. */
  gather(): this;
  /** Unpacks the picture that will be behind the letters next, so that nothing has to wait once it is shown. */
  ahead(picture: HTMLImageElement): Promise<void>;
}

type Target = string | Element | Iterable<Element>;

export interface GlassFunction {
  (target: Target, options: TabsOptions & { type: 'tabs' }): GlassTabs;
  (target: Target, options: TextOptions & { type: 'text' }): GlassText;
  (target: Target, options: ControlOptions & { type: 'switch' | 'slider' }): Glass<ControlOptions>;
  (target: Target, options: ScrubberOptions & { type: 'scrubber' }): Glass<ScrubberOptions>;
  (target: Target, options: MenuOptions & { type: 'menu' }): GlassMenu;
  (target: Target, options?: GlassOptions & { type?: 'panel' | 'button' | 'clear' }): GlassPane;
  /** The controller of an element, if it has one. */
  get(el: Element): Glass<any> | null;
  /** Takes the glass off an element. */
  remove(el: Element): void;
}

/** Makes glass, or changes the glass that is already there. Several matches give an array of controllers. */
export const glass: GlassFunction;

/** Turns every [data-glass] into glass, now and whenever one is added. Returns a function that stops watching. */
export function auto(root?: Document | Element): () => void;

export const config: {
  /** 'live' bends the page itself (Chromium), 'copy' bends a copy of it (Safari, Firefox). */
  engine: 'live' | 'copy' | 'none';
  /** The default for `source`. */
  source: Element | string | null;
  /** 1 is normal, 0.1 is slow motion: handy while you tune. */
  speed: number;
  /** 0 is silent, and that is how it starts. 0.6 is pleasant, 1 is loud. Browsers allow sound only after the reader's first tap. */
  sound: number;
};

/**
 * The sounds of the glass, for things of your own. Nothing is heard while `config.sound` is 0.
 * loud: 0..1, pitch: 2 is an octave higher, pan: -1 left .. 1 right, after: in so many seconds.
 */
export function play(name: 'drop' | 'splash' | 'trickle', options?: { loud?: number; pitch?: number; pan?: number; after?: number }): void;

export const defaults: Required<GlassOptions>;

declare global {
  interface HTMLElementEventMap {
    'glass:change': CustomEvent<{ index: number; item: HTMLElement }>;
    'glass:shown': CustomEvent;
    'glass:hidden': CustomEvent;
    'glass:open': CustomEvent;
    'glass:close': CustomEvent;
  }
}
