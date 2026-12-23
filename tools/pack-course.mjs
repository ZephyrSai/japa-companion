// Turns the Soulful Japa course (packed for the Android app) into files for the web app.
//   node tools/pack-course.mjs <Soulful_Japa_Android>/app/src/main/assets [--media]
// course/index.json is small and always loaded; course/t/*.json holds the text, a chapter group each.
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import { execFile } from 'node:child_process'; import { promisify } from 'node:util';
const run = promisify(execFile), SRC = path.resolve(process.argv[2] || ''), OUT = path.resolve(import.meta.dirname, '../course');
if (!fs.existsSync(path.join(SRC, 'content.bin'))) { console.error('usage: node tools/pack-course.mjs <assets folder with content.bin> [--media]'); process.exit(1); }

// ---------- content.bin ----------
const reader = (b, p = 0) => {
  const o = { u8: () => b[p++], u16: () => (b[p++] << 8) | b[p++], vi: () => { let r = 0, m = 1, x; do { x = b[p++]; r += (x & 127) * m; m *= 128; } while (x > 127); return r; }, s: () => { const n = o.vi(), t = b.toString('utf8', p, p + n); p += n; return t; }, many: (n, f) => Array.from({ length: n }, f), list: () => o.many(o.vi(), () => o.vi()) };
  return o;
};
const file = fs.readFileSync(path.join(SRC, 'content.bin')), z = file.readUInt32BE(8), r = reader(zlib.inflateRawSync(file.subarray(12, 12 + z)));
const img = r.many(r.vi(), () => [r.u16(), r.u16()]);
const media = r.many(r.vi(), () => ({ type: r.u8(), name: r.s(), sec: r.vi(), w: r.u16(), h: r.u16(), doc: r.vi() - 1 }));
let at = 12 + z;
const blocks = r.many(r.vi(), () => { r.vi(); const n = r.vi(), b = zlib.inflateRawSync(file.subarray(at, at + n)); at += n; return b; });
const docs = r.many(r.vi(), () => { const d = { kind: r.u8(), lang: r.u8(), id: r.vi(), no: r.s(), title: r.s(), section: r.u8(), tag: r.u8() }; d.beads = r.many(r.u8(), () => r.u8()); d.b = r.vi(); d.off = r.vi(); r.vi(); d.n = r.vi(); d.words = r.vi(); return d; });
const sections = r.many(r.vi(), () => [r.s(), r.u8(), r.u8()]), beads = r.many(3, () => r.u8()), malas = r.many(16, () => [r.s(), r.s()]);
for (const d of docs) { const p = reader(blocks[d.b], d.off); d.posts = p.many(d.n, () => ({ i: p.vi(), d: p.s(), t: p.s(), p: p.list(), m: p.list() })); }

// ---------- files ----------
// kinds: 0 module, 1 cue card, 2 week, 3 question, 4 slides, 5 notice, 6 quotes. Text keeps its one-character style marks.
fs.rmSync(path.join(OUT, 't'), { recursive: true, force: true }); fs.mkdirSync(path.join(OUT, 't'), { recursive: true });
const group = (d) => (d.kind === 0 && d.lang === 0 ? `m${Math.floor((d.beads[0] - 1) / 27)}` : d.kind === 3 ? `q${Math.floor(docs.filter((x) => x.kind === 3).indexOf(d) / 125)}` : d.kind === 0 ? `m-${'ekh'[d.lang]}` : d.kind === 2 ? `w${Math.floor(Math.max(0, d.tag - 1) / 8)}` : { 1: 'c', 4: 's', 5: 'n', 6: 'l' }[d.kind]);
const names = [...new Set(docs.map(group))], texts = names.map(() => ({}));
docs.forEach((d, i) => { texts[names.indexOf(group(d))][i] = d.posts.map((p) => [p.i, p.d, p.t, p.p, p.m]); });
names.forEach((n, i) => fs.writeFileSync(path.join(OUT, 't', n + '.json'), JSON.stringify(texts[i]).replace(/ ?(?<![\d/.])\(?(?:\+?91[ -]?)?[6-9]\d{4}[ -]?\d{5}\)?(?!\d)/g, ''))); // nobody's phone number goes into the app
const nice = (s) => s.toLowerCase().replace(/(^|[ -])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({
  groups: names, sections, beads, malas: malas.map(([n, m]) => [nice(n), m]), img, media: media.map((m) => [m.type, m.name, m.sec, m.w, m.h, m.doc]),
  docs: docs.map((d) => [d.kind, d.lang, d.id, d.no, d.title, d.tag, d.beads, names.indexOf(group(d)), d.words, d.n]),
}));
// one short thought for each day, small enough to load with the first screen
const PICKED = ["Chanting. You simply hear. When you say", "While chanting, you must hear", "Chanting is very simple, but one must practice", "As soon as you chant Hare Krishna, you hear it", "By chanting Hare krishna, one captures", "But those who always worship Me with exclusive", "Of all sacrifices, the chanting of", "Always chanting My glories", "For one who always remembers Me", "Japa is less of a process", "Initiation is a formality", "The letters of the holy name have so much", "The chanting of the holy name is so powerful", "Yes. If you give attention, it is better", "The chanting is a process of purification", "It is so much kindness of the Supreme Lord", "By chanting the Hare Krishna mantra, we gradually", "You don’t keep your mind elsewhere", "Therefore to clear this cloudy consciousness", "You haven't got to withdraw", "Everyone should chant the holy name of the Lord with fixed", "There is no vow like chanting", "No penance is equal", "Chanting is the greatest act of piety", "Chanting is the highest path", "It’s the pinnacle of devotion", "The holy name has appeared solely", "O Lord, just as a miser", "One should value doing this act", "Truly, there is nothing comparable", "After searching through all the Vedic", "Any vaishnava who constantly chants", "With the guru in mind, one should worship", "Those who are mahātmās", "The Lord is just like the effulgent sun", "And that ten kinds of offenses can be avoided", "The words “Hare Krishna” should be very distinctly", "Drink more and you become drunkard", "Krishna is eternal, we are eternal"];
const lines = docs.filter((d) => d.kind === 6 && d.lang === 0).flatMap((d) => d.posts.flatMap((p) => p.t.replace(/\x0e[^\x0f]*\x0f/g, '').replace(/[\x01-\x06\x10]/g, '').split(/\n+/))).map((t) => t.trim().replace(/^["“”\s]+|["“”\s]+$/g, ''));
const days = PICKED.map((a) => lines.find((l) => l.startsWith(a) && l.length < 215)).filter(Boolean).map((q) => [q.replace(/\.{4,}$/, '.'), '']);
if (days.length < PICKED.length) console.log('thoughts not found:', PICKED.filter((a) => !days.some((d) => d[0].startsWith(a))));
fs.writeFileSync(path.join(OUT, 'day.json'), JSON.stringify(days));
const kb = (f) => (fs.statSync(path.join(OUT, f)).size / 1024).toFixed(0) + ' KB';
console.log('days', days.length, 'index', kb('index.json'), names.map((n) => `${n} ${kb(`t/${n}.json`)}`).join(', '));

if (process.argv.includes('--media')) {
  for (const d of ['i', 'm']) fs.mkdirSync(path.join(OUT, d), { recursive: true });
  for (let i = 0; i < img.length; i++) fs.copyFileSync(path.join(SRC, 'i', i + '.avif'), path.join(OUT, 'i', i + '.avif'));
  // Opus moves from Ogg to WebM untouched (more browsers read it); video becomes H.264, which every browser plays
  const jobs = media.map((m, i) => [m, i]).filter(([m]) => m.type < 2).map(([m, i]) => () => run('ffmpeg', m.type === 0 ? ['-v', 'error', '-y', '-i', `${SRC}/m/${i}.ogg`, '-c', 'copy', `${OUT}/m/${i}.webm`] : ['-v', 'error', '-y', '-i', `${SRC}/m/${i}.mp4`, '-c:v', 'libx264', '-crf', '25', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-threads', '3', '-c:a', 'copy', '-movflags', '+faststart', `${OUT}/m/${i}.mp4`]));
  await Promise.all([0, 1, 2].map(async () => { while (jobs.length) await jobs.shift()(); }));
}
