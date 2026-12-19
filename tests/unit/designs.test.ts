// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { Character, sizeToPx } from '../../src/character/Character';
import { exitMotion } from '../../src/character/BodyRenderer';
import { CharacterController, STAGE } from '../../src/character/CharacterController';
import { DESIGN_INFO } from '../../src/character/characters/designs';
import { DRAWN_RIGS } from '../../src/character/characters/drawn-rigs';
import { CHARACTER_DESIGNS, type CharacterDesignId } from '../../src/shared/types';
import { defaultSettings, validateSettings } from '../../src/shared/settings';

const drawn = CHARACTER_DESIGNS.filter((d) => DESIGN_INFO[d].close);
const STEP = 1 / 120;

function controller(design: CharacterDesignId, onArrived = () => {}) {
  const { park, close } = DESIGN_INFO[design];
  return new CharacterController(
    {
      sizePx: sizeToPx('medium', 1280, design),
      intensity: 1,
      reducedMotion: false,
      slingshot: true,
      park,
      glide: close !== null,
    },
    { onArrived },
    { width: 1280, height: 800 },
  );
}

function character(design: CharacterDesignId, reducedMotion = false) {
  return new Character(document, {
    design,
    color: 'orange',
    sizePx: sizeToPx('medium', 1280, design),
    intensity: 'normal',
    reducedMotion,
    slingshot: true,
    sound: false,
    name: 'Mochi',
    mode: 'stage',
    interactive: true,
  });
}

describe('character designs', () => {
  it('settings keep each design and fall back from an unknown one', () => {
    for (const design of CHARACTER_DESIGNS) {
      const s = defaultSettings();
      expect(
        validateSettings({ ...s, character: { ...s.character, design } }).character.design,
      ).toBe(design);
    }
    const s = defaultSettings();
    const bad = { ...s, character: { ...s.character, design: 'dragon' } };
    expect(validateSettings(bad as never).character.design).toBe(s.character.design);
  });

  it.each(drawn)('%s eases in and out of its walk, and stops where it should', (design) => {
    for (const speedMultiplier of [1, 3, 6]) {
      let arrived = false;
      const c = controller(design, () => (arrived = true));
      c.enter({ speedMultiplier, speedSetting: 1, gait: 'run', mood: 'determined' });
      const speeds: number[] = [];
      let last = c.pos.x;
      for (let t = 0; t < 30 && !arrived; t += STEP) {
        c.update(STEP);
        if (c.mode === 'moving') speeds.push((c.pos.x - last) / STEP);
        last = c.pos.x;
      }
      expect(arrived).toBe(true);
      const top = Math.max(...speeds);
      expect(speeds[0]!).toBeLessThan(top * 0.2);
      expect(speeds.at(-2)!).toBeLessThan(top * 0.2);
      // No jolts: the speed never jumps by much from one frame to the next.
      for (let i = 1; i < speeds.length - 1; i++)
        expect(Math.abs(speeds[i]! - speeds[i - 1]!)).toBeLessThan(top * 0.1);
      const exit = 1280 - STAGE.EXIT_RIGHT - STAGE.EXIT_SIZE / 2;
      expect(c.pos.x).toBeCloseTo(exit + DESIGN_INFO[design].park!.x, 0);
    }
  });

  it.each(drawn)('%s still arrives much sooner on repeat visits', (design) => {
    const time = (speedMultiplier: number) => {
      let arrived = false;
      const c = controller(design, () => (arrived = true));
      c.enter({ speedMultiplier, speedSetting: 1, gait: 'run', mood: 'casual' });
      let t = 0;
      for (; t < 30 && !arrived; t += STEP) c.update(STEP);
      return t;
    };
    const times = [1, 3, 6].map(time);
    if (process.env.SHOW_TIMES) console.warn(design, times);
    expect(times[1]!).toBeLessThan(times[0]! * 0.6);
    expect(times[2]!).toBeLessThan(times[1]! * 0.8);
    expect(times[2]!).toBeGreaterThan(1);
  });

  it.each(drawn)('%s has a closing move that a grab interrupts', (design) => {
    const c = character(design);
    c.enter({ speedMultiplier: 6, speedSetting: 2, gait: 'run', mood: 'casual' });
    const { controller: k } = c;
    for (let i = 0; i < 4000 && k.mode !== 'parked'; i++) k.update(STEP);
    expect(k.mode).toBe('parked');
    expect(k.update(0).act).toBeNull();
    const ms = c.close()!;
    expect(ms).toBeGreaterThan(250);
    expect(ms).toBeLessThan(DESIGN_INFO[design].close!.seconds * 1000 * 0.5); // quicker on repeat visits
    expect(k.update(0.05).act).toBeGreaterThan(0);
    expect(k.beginDrag(k.pos, 0)).toBe(true);
    expect(k.update(STEP).act).toBeNull();
    c.destroy();
  });

  it('with reduced motion, or the classic character, a tap on the X is enough', () => {
    expect(character('dot', true).close()).toBeNull();
    expect(character('tablin').close()).toBeNull();
  });

  it.each(drawn)('%s leaves the X as it was until its move begins', (design) => {
    const start = exitMotion(design, 0);
    expect(start.opacity).toBe(1);
    expect(start.brightness).toBe(1);
    expect(
      start.transform.replace(/(translate\w*|rotate)\([^)]*\b0(px|deg)[^)]*\)/g, '').trim(),
    ).toMatch(/^(scale\(1\))?$/);
  });

  it('the dot presses the X down and lets go', () => {
    expect(exitMotion('dot', 0.49).brightness).toBeLessThan(0.8);
    expect(exitMotion('dot', 1).brightness).toBe(1);
  });

  it('only the dot needs its own layer in the page, and takes it away again', () => {
    const dot = character('dot');
    const layer = dot.renderer.backdrop!;
    document.documentElement.append(layer);
    expect(layer.style.getPropertyPriority('position')).toBe('important');
    dot.destroy();
    expect(layer.isConnected).toBe(false);
    expect(character('fairy-frog').renderer.backdrop).toBeUndefined();
  });

  it('every drawing has the parts its rig uses', () => {
    expect(Object.keys(DRAWN_RIGS['fairy-frog'].drawing.parts).sort()).toEqual(
      ['armWand', 'body', 'legBack', 'legFront', 'legMid', 'wings'].sort(),
    );
    expect(Object.keys(DRAWN_RIGS['walking-fish'].drawing.parts).sort()).toEqual(
      ['body', 'legA', 'legB', 'tail'].sort(),
    );
  });
});
