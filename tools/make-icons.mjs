// Draws the app icon (a mala ring with a golden head bead) as PNGs, no dependencies.
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

function png(w, h, rgba) {
  const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
  const crc = (b) => { let c = -1; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
  const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

function draw(S, maskable) {
  const buf = Buffer.alloc(S * S * 4);
  const shapes = [];
  const bg = [194, 94, 16], cream = [250, 240, 222], green = [47, 122, 69], gold = [236, 190, 90];
  const k = maskable ? 0.78 : 1; // keep inside the maskable safe zone
  const c = S / 2, R = S * 0.33 * k;
  const n = 27;
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + ((i + 1) * 2 * Math.PI) / (n + 1.6);
    shapes.push({ x: c + R * Math.cos(a), y: c + R * Math.sin(a), r: S * 0.032 * k, col: i < 18 ? green : cream, ring: true });
  }
  shapes.push({ x: c, y: c - R, r: S * 0.055 * k, col: gold });
  shapes.push({ x: c, y: c, r: S * 0.12 * k, col: cream });
  shapes.push({ x: c, y: c, r: S * 0.07 * k, col: green });
  const corner = maskable ? 0 : S * 0.22;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    // rounded-square background with soft AA
    let a = 1;
    if (corner) {
      const dx = Math.max(corner - x - 0.5, x + 0.5 - (S - corner), 0), dy = Math.max(corner - y - 0.5, y + 0.5 - (S - corner), 0);
      a = Math.max(0, Math.min(1, corner - Math.hypot(dx, dy) + 0.5));
    }
    let col = bg.slice();
    for (const s of shapes) {
      const d = Math.hypot(x + 0.5 - s.x, y + 0.5 - s.y);
      const cov = Math.max(0, Math.min(1, s.r - d + 0.5));
      if (cov > 0) col = col.map((v, i) => v * (1 - cov) + s.col[i] * cov);
    }
    const o = (y * S + x) * 4;
    buf[o] = col[0]; buf[o + 1] = col[1]; buf[o + 2] = col[2]; buf[o + 3] = Math.round(255 * a);
  }
  return png(S, S, buf);
}
const out = process.argv[2];
writeFileSync(`${out}/icon-192.png`, draw(192, false));
writeFileSync(`${out}/icon-512.png`, draw(512, false));
writeFileSync(`${out}/icon-maskable-512.png`, draw(512, true));
console.log('icons written');
