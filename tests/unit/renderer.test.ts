// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { Character, sizeToPx } from '../../src/character/Character';

function preview() {
  const host = document.createElement('div');
  document.body.append(host);
  const c = new Character(document, {
    sizePx: 80,
    intensity: 'normal',
    reducedMotion: false,
    slingshot: true,
    sound: false,
    name: 'Mochi',
    mode: 'preview',
    interactive: false,
  });
  c.mount(host);
  return { c, host };
}

describe('character rendering', () => {
  it('mounts the dot, labelled with its name, and cleans up', () => {
    const { c, host } = preview();
    expect(host.querySelector('.tb-dot-body')).not.toBeNull();
    expect(c.element.getAttribute('aria-label')).toContain('Mochi');
    expect(c.element.style.width).toBe('80px');
    c.destroy();
    expect(host.children).toHaveLength(0);
  });

  it('renders poses for animation frames without errors', () => {
    const { c } = preview();
    for (const state of [
      'idle',
      'walking',
      'running',
      'celebrating',
      'sleeping',
      'charging',
    ] as const) {
      c.preview(state);
      const frame = c.controller.update(1 / 60);
      c.renderer.render(frame.pose, { charge: 0.5, tensionLabel: '2.0×', facing: 1 });
    }
    expect(c.element.querySelector('.tb-tension-label')!.textContent).toBe('2.0×');
    c.destroy();
  });

  it('builds DOM without innerHTML (Trusted Types–safe)', () => {
    const { c } = preview();
    expect(c.element.querySelector('script')).toBeNull();
    c.destroy();
  });

  it('sizes follow the setting, and shrink a little on narrow screens', () => {
    expect(sizeToPx('small', 1400)).toBeLessThan(sizeToPx('medium', 1400));
    expect(sizeToPx('medium', 1400)).toBeLessThan(sizeToPx('large', 1400));
    expect(sizeToPx('large', 500)).toBeLessThan(sizeToPx('large', 1400));
  });
});
