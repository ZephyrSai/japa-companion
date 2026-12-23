// Runs recordings through the app's own engine, in Node.
// node tools/hear.mjs <voice.f32 | listener.bin> file.wav ... [--sens lenient]
import { readFileSync } from 'fs';
import { Engine } from '../js/ear/engine.js';
import { SHAPE } from '../js/ear/net.js';
import { readWeights } from '../js/ear/learn.js';
import { Take, TAKE_CFG } from '../js/ear/take.js';

export function readWav(path) {
  const b = readFileSync(path);
  let o = 12, sr = 0, ch = 1;
  for (;;) {
    const id = b.toString('ascii', o, o + 4), n = b.readUInt32LE(o + 4);
    if (id === 'fmt ') { ch = b.readUInt16LE(o + 10); sr = b.readUInt32LE(o + 12); }
    if (id === 'data') { const c = Math.min(n, b.length - o - 8) >> 1, x = new Float32Array(Math.floor(c / ch)); for (let i = 0; i < x.length; i++) x[i] = b.readInt16LE(o + 8 + i * ch * 2) / 32768; return { x, sr }; }
    o += 8 + n + (n & 1);
  }
}
export const bytes = (f) => { const b = readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
export const readVoice = (f) => (f.endsWith('.bin') ? readWeights(bytes(f), SHAPE) : new Float32Array(bytes(f)));

// counted mantras (and Pañca-tattva) in a recording
export function hear(weights, { x, sr }, { sens = 'normal' } = {}) {
  const recs = [], e = new Engine(sr, (m) => m.type === 'mantras' && recs.push(...m.recs));
  e.setSensitivity(sens); e.setWeights(weights); e.setMode('count');
  for (let i = 0; i < x.length; i += 128) e.process(x.subarray(i, i + 128));
  e.finish();
  return recs;
}
// a setup recording, split into takes by pauses exactly as the setup screen does
export function takesOf(general, { x, sr }, kind, want = 1, pause = 2) {
  const out = [];
  let take = new Take(TAKE_CFG(kind, pause));
  const on = (m) => { if (m.type === 'frames') for (const fr of m.frames) if (out.length < want && take.push(fr) === 'done') { out.push(take.picture()); take = new Take(TAKE_CFG(kind, pause)); } };
  const e = new Engine(sr, on);
  e.setWeights(general); e.setMode('capture');
  const pad = new Float32Array(sr * 4).map(() => (Math.random() - 0.5) * 1e-4);
  for (const s of [x, pad]) for (let i = 0; i < s.length; i += 128) e.process(s.subarray(i, i + 128));
  e.setMode('idle');
  if (out.length < want && take.started && take.voiced >= 1) out.push(take.picture());
  return out;
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2), si = a.indexOf('--sens'), sens = si >= 0 ? a.splice(si, 2)[1] : 'normal', w = readVoice(a.shift());
  for (const f of a) { const t = performance.now(), wav = readWav(f), r = hear(w, wav, { sens }), mm = r.filter((q) => q.cls === 'mm'), s = wav.x.length / wav.sr; console.log(`${f.split('/').slice(-2).join('/')}: ${mm.length} mantras, ${r.length - mm.length} Pañca-tattva, ${s.toFixed(0)} s of sound in ${((performance.now() - t) / 1000).toFixed(1)} s`); }
}
