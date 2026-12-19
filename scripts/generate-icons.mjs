/**
 * Renders the Fixie toolbar icons (16/32/48/128 px PNG) procedurally, with no
 * image dependencies: a tiny anti-aliased rasterizer + PNG encoder.
 * Run: npm run icons
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { crc32 } from './lib/crc32.mjs';

const OUT = new URL('../public/icons/', import.meta.url);
const SIZES = [16, 32, 48, 128];
const INK = [34, 34, 34];
const RIM = [255, 255, 255];

/** The dot, in a 100×100 design space. The pale rim keeps it visible on dark toolbars. */
function sample(x, y, small) {
  const d = Math.hypot(x - 50, y - 50);
  if (d <= (small ? 36 : 39)) return INK;
  return d <= 46 ? RIM : null;
}

function render(size) {
  const ss = 4; // supersampling
  const small = size <= 16;
  const px = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let pxx = 0; pxx < size; pxx++) {
      let r = 0,
        g = 0,
        b = 0,
        a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          // map pixel → design space with a small margin
          const x = ((pxx + (sx + 0.5) / ss) / size) * 104 - 2;
          const y = ((py + (sy + 0.5) / ss) / size) * 104 - 2;
          const c = sample(x, y, small);
          if (c) {
            r += c[0];
            g += c[1];
            b += c[2];
            a += 1;
          }
        }
      }
      const i = (py * size + pxx) * 4;
      const n = ss * ss;
      px[i] = a ? Math.round(r / a) : 0;
      px[i + 1] = a ? Math.round(g / a) : 0;
      px[i + 2] = a ? Math.round(b / a) : 0;
      px[i + 3] = Math.round((a / n) * 255);
    }
  }
  return px;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(OUT, { recursive: true });
for (const size of SIZES) {
  writeFileSync(new URL(`icon-${size}.png`, OUT), png(size, render(size)));
  console.log(`icons/icon-${size}.png`);
}
