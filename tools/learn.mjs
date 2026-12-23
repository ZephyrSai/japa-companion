// The app's own setup and counting on saved recordings, in Node: takes are split by pauses as the setup screen does.
// node tools/learn.mjs <listener.bin> <others.bin> samples/<mic> [--steps 800] [--lr 1e-3] [--seed 1] [--save voice.f32] [--also file.wav ...]
import { writeFileSync, existsSync } from 'fs';
import { learnVoice, readBank } from '../js/ear/learn.js';
import { readWav, hear, bytes, readVoice, takesOf } from './hear.mjs';
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf(k); return i < 0 ? d : a.splice(i, 2)[1]; };
const save = opt('--save', ''), opts = { steps: +opt('--steps', 800), lr: +opt('--lr', 1e-3), seed: +opt('--seed', 1) }, ai = a.indexOf('--also'), also = ai < 0 ? [] : a.splice(ai).slice(1);
const [w, b, dir] = a, general = readVoice(w), takes = [];
// clear.wav holds the three careful mantras: separate takes if there were real pauses, otherwise one take of three
for (const [kind, want] of [['clear', 3], ['natural', 1], ['pt', 1]]) if (existsSync(`${dir}/${kind}.wav`)) { const wav = readWav(`${dir}/${kind}.wav`), got = takesOf(general, wav, kind, want); for (const E of got) takes.push({ E, kind, mantras: kind === 'clear' ? Math.round(3 / got.length) : kind === 'natural' ? 3 : 0 }); }
console.log(`${dir}: takes ${takes.map((t) => `${t.kind} ${(t.E.length / 4000).toFixed(1)} s`).join(', ')}`);
const t = performance.now(), g = learnVoice(general, readBank(bytes(b)), takes, opts);
let r; do r = g.next(); while (!r.done);
r = r.value;
const show = (f) => { const q = hear(r.weights, readWav(f)), m = q.filter((x) => x.cls === 'mm').length; return `${f.split('/').pop().replace('.wav', '')} ${m}${q.length > m ? `+${q.length - m}pt` : ''}`; };
console.log(`seed ${opts.seed}: ${((performance.now() - t) / 1000).toFixed(0)} s, extra rounds ${r.tries}, still fooled ${r.fooled}; ${r.takes.map((q) => `${q.kind} ${q.counted}/${q.chanted}${q.chanted !== q.asked ? ` (asked ${q.asked})` : ''}${q.pt ? ' pt' : ''}`).join(', ')}; pace ${JSON.stringify(Object.fromEntries(Object.entries(r.paces).map(([k, v]) => [k, +v.toFixed(2)])))} baseline ${r.baseline.toFixed(2)}`);
console.log('   ' + [`${dir}/japa.wav`, ...also].filter(existsSync).map(show).join(' | '));
if (save) writeFileSync(save, Buffer.from(r.weights.buffer));
