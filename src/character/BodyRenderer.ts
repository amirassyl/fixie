/**
 * Renderers for the characters: the dot and the two drawings. They share the box you can grab, the slingshot ring and its label.
 */
import type { CharacterDesignId } from '../shared/types';
import type { Pose } from './CharacterAnimations';
import type { CharacterState } from './CharacterStateMachine';
import { clamp, smoothing } from './CharacterPhysics';
import { part } from './motion';
import { DESIGN_INFO } from './characters/designs';
import { DRAWN_RIGS, loadParts, type DrawnId, type Parts } from './characters/drawn-rigs';

export interface RenderExtras {
  /** 0..1 slingshot charge; draws the tension ring. */
  charge: number;
  /** e.g. "2.4×" — shown while charging. */
  tensionLabel: string | null;
  facing: 1 | -1;
  state?: CharacterState;
  time?: number;
  /** Stride, in radians. */
  phase?: number;
  /** 0 = standing, 1 = as fast as it goes. */
  speed?: number;
  /** 0..1 through the closing move; null when not closing. */
  act?: number | null;
  /** Size of the swings (animation intensity and reduced motion). */
  amount?: number;
}

/** A see-through ellipse around the dot, so the X can show through it. Page coordinates. */
export interface Lens {
  x: number;
  y: number;
  rx: number;
  ry: number;
}

export interface BodyRenderer {
  readonly element: HTMLDivElement;
  readonly size: number;
  setSize(px: number): void;
  setLabel(text: string): void;
  setPosition(x: number, y: number): void;
  render(pose: Pose, extras: RenderExtras): void;
  /** A layer that must sit directly in the page, under the overlay. */
  readonly backdrop?: HTMLElement;
  readonly lens?: Lens;
  destroy?(): void;
}

export interface RendererOptions {
  design?: CharacterDesignId;
  sizePx: number;
  mode: 'stage' | 'preview';
}

const r = (n: number) => Math.round(n * 100) / 100;
const NS = 'http://www.w3.org/2000/svg';
const RING = 2 * Math.PI * 56;

/** States where the body stretches, hops or leans as a whole. Its stride does the rest. */
const WHOLE_BODY: readonly CharacterState[] = [
  'approaching',
  'dragged',
  'charging',
  'launching',
  'celebrating',
  'sleeping',
  'tired',
];

abstract class BaseRenderer implements BodyRenderer {
  readonly element: HTMLDivElement;
  private readonly ring: SVGCircleElement;
  private readonly track: SVGCircleElement;
  private readonly label: HTMLDivElement;
  private lastTime = 0;
  /** Eased copies, so a change of state never snaps. */
  protected speed = 0;
  protected whole = 0;

  constructor(
    protected readonly doc: Document,
    protected readonly design: CharacterDesignId,
    protected sizePx: number,
  ) {
    const info = DESIGN_INFO[design];
    this.element = doc.createElement('div');
    this.element.className = 'tb-character';
    this.element.setAttribute('role', 'img');
    this.element.dataset.design = design;
    this.element.style.setProperty('--tb-accent', info.accent);
    this.element.style.setProperty('--tb-outline', info.outline);

    const svg = doc.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('class', 'tb-svg');
    const circle = (cls: string) => {
      const c = doc.createElementNS(NS, 'circle');
      c.setAttribute('class', cls);
      c.setAttribute('cx', '50');
      c.setAttribute('cy', '50');
      c.setAttribute('r', '56');
      c.setAttribute('fill', 'none');
      c.setAttribute('stroke', info.accent);
      c.setAttribute('stroke-width', '4');
      c.setAttribute('stroke-linecap', 'round');
      c.setAttribute('transform', 'rotate(-90 50 50)');
      svg.appendChild(c);
      return c;
    };
    this.track = circle('tb-tension-track');
    this.ring = circle('tb-tension');
    this.label = doc.createElement('div');
    this.label.className = 'tb-tension-label';
    this.element.append(svg, this.label);
    this.setSize(sizePx);
  }

  get size(): number {
    return this.sizePx;
  }

  setSize(px: number): void {
    this.sizePx = px;
    this.element.style.width = `${px}px`;
    this.element.style.height = `${px}px`;
  }

  setLabel(text: string): void {
    this.element.setAttribute('aria-label', text);
  }

  setPosition(x: number, y: number): void {
    const half = this.sizePx / 2;
    this.element.style.transform = `translate3d(${r(x - half)}px, ${r(y - half)}px, 0)`;
  }

  render(pose: Pose, extras: RenderExtras): void {
    const time = extras.time ?? 0;
    const dt = clamp(time - this.lastTime, 0, 0.05);
    this.lastTime = time;
    const state = extras.state ?? 'idle';
    this.speed += ((extras.speed ?? 0) - this.speed) * smoothing(10, dt);
    this.whole += ((WHOLE_BODY.includes(state) ? 1 : 0) - this.whole) * smoothing(14, dt);

    const charge = clamp(extras.charge, 0, 1);
    const pulling = charge > 0.01;
    this.ring.setAttribute('stroke-dasharray', `${r(RING * charge)} ${r(RING)}`);
    this.ring.style.opacity = pulling ? '1' : '0';
    this.track.style.opacity = pulling ? '0.18' : '0';
    this.label.textContent = extras.tensionLabel ?? '';
    this.label.style.opacity = extras.tensionLabel ? '1' : '0';

    this.draw(pose, extras, state);
  }

  protected abstract draw(pose: Pose, extras: RenderExtras, state: CharacterState): void;
}

/** The fairy frog and the walking fish. */
class DrawnRenderer extends BaseRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private parts: Parts = {};
  private pixels = 0;

  constructor(
    doc: Document,
    private readonly id: DrawnId,
    sizePx: number,
  ) {
    super(doc, id, sizePx);
    this.canvas = doc.createElement('canvas');
    this.canvas.className = 'tb-drawing';
    this.element.prepend(this.canvas);
    this.ctx = typeof createImageBitmap === 'function' ? this.canvas.getContext('2d') : null;
    void loadParts(id).then((parts) => {
      this.parts = parts;
    });
  }

  protected draw(pose: Pose, extras: RenderExtras, state: CharacterState): void {
    const { ctx } = this;
    if (!ctx) return;
    // Twice the box, so wings, kicks and stars aren't cut off.
    const dpr = this.doc.defaultView?.devicePixelRatio ?? 1;
    const pixels = Math.round(this.sizePx * 2 * dpr);
    if (pixels !== this.pixels) {
      this.canvas.width = this.canvas.height = pixels;
      this.pixels = pixels;
    } else {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, pixels, pixels);
    }
    const appear = part(pose.appear, 0, 1);
    if (appear <= 0) return;

    const rig = DRAWN_RIGS[this.id];
    const { width, height } = rig.drawing;
    const unit = (this.sizePx * dpr) / Math.max(width, height);
    const w = this.whole;
    const tall = Math.max(width, height) / 100; // pose units are hundredths of the body
    ctx.imageSmoothingQuality = 'high';
    ctx.globalAlpha = appear;
    ctx.translate(pixels / 2, pixels / 2);
    ctx.scale(unit * extras.facing * (0.8 + 0.2 * appear), unit * (0.8 + 0.2 * appear));
    ctx.translate(pose.shiverX * tall * w, pose.lift * tall * w + height / 2);
    ctx.rotate((pose.lean * extras.facing * w * Math.PI) / 180);
    ctx.scale(1 + (pose.scaleX - 1) * w, 1 + (pose.scaleY - 1) * w);
    ctx.translate(-width / 2, -height);
    this.speedLines(ctx, width, height, extras.time ?? 0, extras.amount ?? 1);
    rig.paint(ctx, this.parts, {
      time: extras.time ?? 0,
      phase: extras.phase ?? 0,
      speed: this.speed,
      state,
      act: extras.act ?? null,
      amount: extras.amount ?? 1,
    });
  }

  private speedLines(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    time: number,
    amount: number,
  ): void {
    const strength = clamp((this.speed - 0.35) / 0.4, 0, 1) * (amount < 0.5 ? 0 : 1);
    if (strength <= 0) return;
    ctx.save();
    ctx.strokeStyle = DESIGN_INFO[this.design].accent;
    ctx.globalAlpha *= 0.75 * strength;
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const drift = (time * 3.2 + i * 0.37) % 1;
      const length = (150 - i * 25) * Math.sin(Math.PI * drift);
      const x = -20 - drift * 130;
      const y = height * (0.22 + i * 0.22);
      ctx.beginPath();
      ctx.moveTo(x + width * 0.02, y);
      ctx.lineTo(x - length, y);
      ctx.stroke();
    }
    ctx.restore();
  }
}

/** How big the dot is inside its box. */
const DOT_SHARE = { stage: 0.54, preview: 0.34 } as const;

/**
 * The pointer from amirassyl.dev. On a page it lives in its own layer, because only an
 * element placed directly in the page can invert what is under it.
 */
class DotRenderer extends BaseRenderer {
  private readonly dot: HTMLElement;
  readonly backdrop?: HTMLElement;
  lens?: Lens;
  private at = { x: 0, y: 0 };

  constructor(
    doc: Document,
    sizePx: number,
    private readonly mode: 'stage' | 'preview',
  ) {
    super(doc, 'dot', sizePx);
    this.dot = doc.createElement(mode === 'stage' ? 'fixie-dot' : 'div');
    if (mode === 'preview') {
      this.dot.className = 'tb-dot-body';
      this.element.prepend(this.dot);
      return;
    }
    this.dot.setAttribute('aria-hidden', 'true');
    for (const [prop, value] of [
      ['all', 'initial'],
      ['position', 'fixed'],
      ['left', '0'],
      ['top', '0'],
      ['display', 'block'],
      ['border-radius', '50%'],
      ['background', '#fff'],
      ['mix-blend-mode', 'difference'],
      ['pointer-events', 'none'],
      ['z-index', '2147483647'],
      ['will-change', 'transform'],
    ] as const) {
      this.dot.style.setProperty(prop, value, 'important');
    }
    this.backdrop = this.dot;
  }

  override setPosition(x: number, y: number): void {
    super.setPosition(x, y);
    this.at = { x, y };
  }

  protected draw(pose: Pose, extras: RenderExtras, state: CharacterState): void {
    const act = extras.act ?? null;
    const time = extras.time ?? 0;
    const w = this.whole;
    // Closing: lift a little off the X, push it down, let go.
    const lift = act === null ? 0 : part(act, 0.04, 0.26) - part(act, 0.28, 0.44);
    const push = act === null ? 0 : part(act, 0.28, 0.44) - part(act, 0.52, 0.72);
    const asleep = state === 'sleeping' ? 0.82 : 1;
    const rest = this.sizePx * DOT_SHARE[this.mode] * asleep;
    const d =
      rest * (1 + 0.02 * Math.sin(time * 2.4) + 0.16 * lift - 0.2 * push) * part(pose.appear, 0, 1);

    const stretch = 1 + this.speed * 0.7;
    const sx = stretch * (1 + (pose.scaleX - 1) * w);
    const sy = (1 + (pose.scaleY - 1) * w) / Math.sqrt(stretch);
    const tall = this.sizePx / 100;
    const bob = extras.speed ? 0 : Math.sin(time * 2) * (this.mode === 'preview' ? 2 : 0);
    const dx = pose.shiverX * tall * w;
    const dy = pose.lift * tall * 1.6 * w + (act === null ? bob : 0);

    const center = this.mode === 'stage' ? this.at : { x: this.sizePx / 2, y: this.sizePx / 2 };
    const x = center.x + dx;
    const y = center.y + dy;
    const { style } = this.dot;
    const important = this.mode === 'stage' ? 'important' : '';
    style.setProperty('width', `${r(d)}px`, important);
    style.setProperty('height', `${r(d)}px`, important);
    style.setProperty(
      'transform',
      `translate(${r(x - d / 2)}px, ${r(y - d / 2)}px) scale(${r(sx)}, ${r(sy)})`,
      important,
    );
    this.lens = { x, y, rx: (d / 2) * sx, ry: (d / 2) * sy };
  }

  destroy(): void {
    this.dot.remove();
  }
}

export function createRenderer(doc: Document, options: RendererOptions): BodyRenderer {
  const design = options.design ?? 'dot';
  if (design === 'dot') return new DotRenderer(doc, options.sizePx, options.mode);
  return new DrawnRenderer(doc, design, options.sizePx);
}

/** What the X does while a character closes the tab, 0..1 through the move. */
export function exitMotion(
  design: CharacterDesignId,
  act: number,
): { transform: string; opacity: number; brightness: number } {
  if (design === 'dot') {
    const press = part(act, 0.34, 0.46) - part(act, 0.52, 0.7);
    return {
      transform: `translateY(${r(press * 2)}px) scale(${r(1 - press * 0.13)})`,
      opacity: 1,
      brightness: r(1 - press * 0.22),
    };
  }
  if (design === 'walking-fish') {
    const k = part(act, 0.54, 1);
    return {
      transform: `translate(${r(k * 70)}px, ${r(-k * 110)}px) rotate(${r(k * 300)}deg)`,
      opacity: 1,
      brightness: 1,
    };
  }
  const k = part(act, 0.6, 1);
  return { transform: `scale(${r(1 - k)})`, opacity: r(1 - k), brightness: 1 };
}
