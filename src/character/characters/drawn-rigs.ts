/**
 * How the two drawings move. Each rig paints its cut-out parts on a canvas, in the
 * coordinates of the original drawing (see scripts/cut-characters.py).
 */
import type { CharacterState } from '../CharacterStateMachine';
import { clamp } from '../CharacterPhysics';
import { bump, part } from '../motion';
import { DRAWINGS, type Drawing } from './drawings';

export interface RigInput {
  /** Seconds, for idle motion. */
  time: number;
  /** Stride, in radians. */
  phase: number;
  /** 0 = standing, 1 = as fast as it goes. */
  speed: number;
  state: CharacterState;
  /** 0..1 through its closing move; null when it isn't closing. */
  act: number | null;
  /** How big the swings are: smaller for calm, tiny for reduced motion. */
  amount: number;
}

export type Parts = Record<string, CanvasImageSource>;

export interface DrawnRig {
  drawing: Drawing;
  paint(ctx: CanvasRenderingContext2D, parts: Parts, input: RigInput): void;
}

const RAD = Math.PI / 180;

function painter(ctx: CanvasRenderingContext2D, drawing: Drawing, parts: Parts) {
  /** Draws a part turned around its joint. */
  return (id: string, degrees = 0, dy = 0, scaleX = 1, scaleY = 1) => {
    const image = parts[id];
    const p = drawing.parts[id];
    if (!image || !p) return;
    const [jx, jy] = p.joint;
    ctx.save();
    ctx.translate(jx, jy + dy);
    ctx.rotate(degrees * RAD);
    ctx.scale(scaleX, scaleY);
    ctx.drawImage(image, p.x - jx, p.y - jy, p.w, p.h);
    ctx.restore();
  };
}

function turnAround(ctx: CanvasRenderingContext2D, degrees: number, x: number, y: number): void {
  ctx.translate(x, y);
  ctx.rotate(degrees * RAD);
  ctx.translate(-x, -y);
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, turn: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(turn);
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? size * 0.46 : size;
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fillStyle = '#dcb945';
  ctx.strokeStyle = '#3b2f14';
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

const STARS = 9;
/** Where the wand throws its stars. */
const WAND = { x: 470, y: 190 };

const frog: DrawnRig = {
  drawing: DRAWINGS['fairy-frog']!,
  paint(ctx, parts, { time, speed, state, act, amount }) {
    const draw = painter(ctx, this.drawing, parts);
    const asleep = state === 'sleeping';
    const rate = asleep ? 1.4 : 3.1;
    const wave = (late = 0) => Math.sin(time * rate - late) * amount;

    ctx.save();
    ctx.translate(0, wave() * 16);
    turnAround(ctx, speed * 10 + wave() * 1.5 + (asleep ? 8 : 0), 190, 260);

    // Wings beat by folding toward the back, faster in a hurry.
    const beat = asleep
      ? 0.9
      : 0.5 + 0.5 * Math.sin(time * (26 + speed * 26)) * Math.min(1, amount);
    draw('wings', -10 + beat * 20, 0, 1 - beat * 0.28, 1 - beat * 0.06);

    // Legs hang, and trail behind when it flies fast.
    const trail = speed * 20;
    draw('legMid', trail * 1.1 + 6 * wave(1.3));
    const a = act ?? 0;
    const wand = -34 * part(a, 0, 0.44) + 58 * part(a, 0.42, 0.62) - 24 * part(a, 0.7, 1);
    const cheer = state === 'celebrating' ? -18 + 16 * Math.sin(time * 9) * amount : 0;
    draw('armWand', 3 * wave(0.5) + wand + cheer + (asleep ? 30 : 0));
    draw('body');
    draw('legBack', trail + 4 * wave(0.9));
    draw('legFront', trail * 0.55 + 4 * wave(1.7));
    ctx.restore();

    const burst =
      act !== null ? clamp((act - 0.56) / 0.42, 0, 1) : state === 'celebrating' ? time % 1 : 0;
    if (burst <= 0 || burst >= 1) return;
    const out = 1 - (1 - burst) ** 3;
    ctx.globalAlpha *= clamp(1.5 - burst * 1.5, 0, 1);
    for (let i = 0; i < STARS; i++) {
      const dir = (i / STARS) * Math.PI * 2 + 0.4;
      const r = 40 + 170 * out * (i % 2 ? 1 : 0.65);
      star(
        ctx,
        WAND.x + Math.cos(dir) * r,
        WAND.y + Math.sin(dir) * r,
        20 * (1.25 - burst * 0.5),
        burst * 3.5 + i,
      );
    }
  },
};

const fish: DrawnRig = {
  drawing: DRAWINGS['walking-fish']!,
  paint(ctx, parts, { time, phase, speed, state, act, amount }) {
    const draw = painter(ctx, this.drawing, parts);
    const moving = clamp(speed * 6, 0, 1);
    const swing = (24 + 10 * speed) * moving * amount;
    const s = Math.sin(phase);
    const c = Math.cos(phase);
    // Forward angle of each leg. At rest they stand slightly apart, as drawn.
    let a = s * swing + 9 * (1 - moving);
    let b = -s * swing - 14 * (1 - moving);
    let lean = -3 * speed + Math.sin(time * 2.2) * 0.8 * amount;
    let drop = 9 * Math.abs(s) * moving * amount;

    if (act !== null) {
      const wind = part(act, 0, 0.42);
      const kick = part(act, 0.4, 0.6);
      const down = part(act, 0.64, 1);
      a = 9 - 9 * wind + 9 * down;
      b = -14 - 34 * wind + 126 * kick - 92 * down;
      lean = -7 * wind + 20 * kick - 13 * down;
      drop = -14 * bump(act, 0.36, 0.8);
    } else if (state === 'dragged' || state === 'charging') {
      a = Math.sin(time * 10) * 16 * amount;
      b = -a;
    } else if (state === 'celebrating') {
      lean = Math.sin(time * 9) * 7 * amount;
      a = 9 + Math.max(0, Math.sin(time * 9)) * 30 * amount;
      b = -14 - Math.max(0, -Math.sin(time * 9)) * 30 * amount;
    }

    ctx.save();
    // Drawn facing left; every other character faces right.
    ctx.translate(this.drawing.width, drop);
    ctx.scale(-1, 1);
    turnAround(ctx, lean, 300, 260);
    const tail = act !== null ? time * 14 : phase + time * (state === 'sleeping' ? 1 : 2.4);
    draw('tail', Math.sin(tail) * (9 + 9 * speed) * amount);
    draw('legA', a - 9, -Math.max(0, c) * 26 * moving * amount);
    draw('legB', b + 32, -Math.max(0, -c) * 26 * moving * amount);
    draw('body');
    ctx.restore();
  },
};

export const DRAWN_RIGS = { 'fairy-frog': frog, 'walking-fish': fish } as const;
export type DrawnId = keyof typeof DRAWN_RIGS;

const loaded = new Map<string, Promise<Parts>>();

/**
 * Decodes the parts from the bundle. Nothing is fetched, so a page's content security
 * policy can't block them and no extension file has to be exposed to websites.
 */
export function loadParts(id: DrawnId): Promise<Parts> {
  let parts = loaded.get(id);
  if (!parts) {
    parts = decode(DRAWN_RIGS[id].drawing);
    loaded.set(id, parts);
  }
  return parts;
}

async function decode(drawing: Drawing): Promise<Parts> {
  if (typeof createImageBitmap !== 'function') return {};
  const entries = await Promise.all(
    Object.entries(drawing.parts).map(async ([id, p]) => {
      const bytes = Uint8Array.from(atob(p.data), (ch) => ch.charCodeAt(0));
      return [id, await createImageBitmap(new Blob([bytes], { type: 'image/webp' }))] as const;
    }),
  );
  return Object.fromEntries(entries);
}
