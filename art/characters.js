/* Prototype rigs for the character preview. Each has draw(state):
 *   t seconds · phase stride · speed 0..1 · act 0..1 through its closing move, or null */
const NS = 'http://www.w3.org/2000/svg';
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
/** Ease-in-out with no jolt at either end. */
const ease = (v) => v * v * v * (v * (v * 6 - 15) + 10);
/** Eased 0→1 while v goes from a to b. */
const part = (v, a, b) => ease(clamp((v - a) / (b - a)));
const el = (tag, attrs = {}, parent) => {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (parent) parent.append(n);
  return n;
};

function drawing(name, meta, order, height) {
  const svg = el('svg', {
    viewBox: `0 0 ${meta.width} ${meta.height}`,
    height,
    width: (height * meta.width) / meta.height,
    style: 'overflow:visible;display:block',
  });
  const root = el('g', {}, svg);
  const g = {};
  for (const id of order) {
    const p = meta.parts[id];
    g[id] = el('g', {}, root);
    el('image', { href: `parts/${name}/${id}.png`, x: p.x, y: p.y, width: p.w, height: p.h }, g[id]);
  }
  const turn = (id, deg, extra = '') => {
    const [x, y] = meta.parts[id].joint;
    g[id].setAttribute('transform', `${extra} rotate(${deg.toFixed(2)} ${x} ${y})`);
  };
  return { svg, root, g, turn };
}

function makeFrog(meta, height = 122) {
  const d = drawing('fairy-frog', meta, ['wings', 'legMid', 'armWand', 'body', 'legBack', 'legFront'], height);
  const stars = el('g', {}, d.svg);
  const star = 'M0-20 6-7 20-6 9 4 13 19 0 11-13 19-9 4-20-6-6-7Z';
  const sparks = Array.from({ length: 9 }, () =>
    el('path', { d: star, fill: '#dcb945', stroke: '#3b2f14', 'stroke-width': 4, 'stroke-linejoin': 'round', opacity: 0 }, stars),
  );
  return {
    node: d.svg,
    at: 0.62, // when in the closing move the X reacts
    actSeconds: 1.4,
    draw({ t, speed, act }) {
      const hover = Math.sin(t * 3.1);
      d.root.setAttribute(
        'transform',
        `translate(0 ${(hover * 16).toFixed(2)}) rotate(${(speed * 10 + hover * 1.5).toFixed(2)} 190 260)`,
      );
      // Wings beat by folding toward the back, faster in a hurry.
      const beat = 0.5 + 0.5 * Math.sin(t * (26 + speed * 26));
      const [wx, wy] = meta.parts.wings.joint;
      d.g.wings.setAttribute(
        'transform',
        `translate(${wx} ${wy}) rotate(${(-10 + beat * 20).toFixed(2)}) scale(${(1 - beat * 0.28).toFixed(3)} ${(1 - beat * 0.06).toFixed(3)}) translate(${-wx} ${-wy})`,
      );
      // Legs hang and trail behind.
      const trail = speed * 20;
      d.turn('legBack', trail + 4 * Math.sin(t * 3.1 - 0.9));
      d.turn('legMid', trail * 1.1 + 6 * Math.sin(t * 3.1 - 1.3));
      d.turn('legFront', trail * 0.55 + 4 * Math.sin(t * 3.1 - 1.7));
      const a = act ?? 0;
      const raise = part(a, 0, 0.44);
      const flick = part(a, 0.42, 0.62);
      const back = part(a, 0.7, 1);
      d.turn('armWand', 3 * Math.sin(t * 3.1 - 0.5) - 34 * raise + 58 * flick - 24 * back);
      const burst = act === null ? 0 : clamp((a - 0.56) / 0.42);
      sparks.forEach((s, i) => {
        const dir = (i / sparks.length) * Math.PI * 2 + 0.4;
        const r = 40 + 170 * (1 - (1 - burst) ** 3) * (i % 2 ? 1 : 0.65);
        s.setAttribute('opacity', burst > 0 ? clamp(1.5 - burst * 1.5) : 0);
        s.setAttribute(
          'transform',
          `translate(${470 + Math.cos(dir) * r} ${190 + Math.sin(dir) * r}) rotate(${burst * 200 + i * 40}) scale(${1.25 - burst * 0.5})`,
        );
      });
    },
  };
}

function makeFish(meta, height = 104) {
  const d = drawing('walking-fish', meta, ['tail', 'legA', 'legB', 'body'], height);
  const flip = `translate(${meta.width} 0) scale(-1 1)`; // drawn facing left; walks right
  return {
    node: d.svg,
    at: 0.56,
    actSeconds: 1.2,
    draw({ t, phase, speed, act }) {
      const moving = clamp(speed * 6);
      const swing = (24 + 10 * speed) * moving;
      const s = Math.sin(phase);
      const c = Math.cos(phase);
      // Forward angle of each leg. At rest they stand slightly apart, as drawn.
      let a = s * swing + 9 * (1 - moving);
      let b = -s * swing - 14 * (1 - moving);
      let lean = -3 * speed + Math.sin(t * 2.2) * 0.8;
      let hop = 0;
      if (act !== null) {
        const wind = part(act, 0, 0.42);
        const kick = part(act, 0.4, 0.6);
        const down = part(act, 0.64, 1);
        b = -14 - 34 * wind + (34 + 14 + 78) * kick - (78 + 14) * down;
        a = 9 - 9 * wind + 9 * down;
        lean = -7 * wind + 20 * kick - 13 * down;
        hop = 14 * Math.sin(Math.PI * clamp((act - 0.36) / 0.44)) ** 2;
      }
      const liftA = Math.max(0, c) * 26 * moving;
      const liftB = Math.max(0, -c) * 26 * moving;
      d.turn('legA', a - 9, `translate(0 ${-liftA})`);
      d.turn('legB', b + 32, `translate(0 ${-liftB})`);
      d.turn('tail', Math.sin(act === null ? phase + t * 2.4 : t * 14) * (9 + 9 * speed));
      const bob = 9 * Math.abs(s) * moving - hop;
      d.root.setAttribute(
        'transform',
        `${flip} translate(0 ${bob.toFixed(2)}) rotate(${lean.toFixed(2)} 300 260)`,
      );
    },
  };
}

/**
 * The pointer from amirassyl.dev, scaled up to read from across a room. It closes the tab the way
 * a pointer does: settles on the X, lifts a little, pushes the button down, and lets go.
 */
function makeDot(rest = 24) {
  const node = document.createElement('div');
  node.className = 'dot';
  const rig = {
    node,
    blend: true,
    at: 0.62, // the page goes once the button is released
    actSeconds: 1.25,
    size: rest,
    /** How far the button is pushed in, 0..1. */
    press: 0,
    draw({ t, speed, act }) {
      const a = act ?? 0;
      const lift = part(a, 0.04, 0.26) - part(a, 0.28, 0.44);
      const push = part(a, 0.28, 0.44) - part(a, 0.52, 0.72);
      rig.press = part(a, 0.34, 0.46) - part(a, 0.52, 0.7);
      rig.size = (rest + Math.sin(t * 2.4) * 0.5) * (1 + 0.16 * lift - 0.2 * push);
      const stretch = 1 + speed * 0.7;
      node.style.width = node.style.height = `${rig.size}px`;
      node.style.transform = `translate(-50%, -50%) scale(${stretch}, ${1 / Math.sqrt(stretch)})`;
      rig.stretch = stretch;
    },
  };
  return rig;
}
