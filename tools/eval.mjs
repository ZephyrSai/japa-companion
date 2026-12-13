// Offline accuracy harness: builds synthetic chanting sessions from TTS clips, calibrates a
// profile exactly like the app does, then counts and scores against ground truth.
// Usage: node tools/eval.mjs <clipDir> [--voices Lekha,Rishi] [--scen fluent,ataxic] [--sens normal] [--seed 1]
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Engine } from '../js/engine/engine.js';
import { buildProfile, scoreRecord } from '../js/engine/calib.js';

const SR = 48000;
const args = process.argv.slice(2);
const clipDir = args[0];
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const VOICES = opt('voices', 'Lekha,Rishi,Aman,Tara').split(',');
const SCEN = opt('scen', 'fluent,ataxic,noisy,distract').split(',');
const SENS = opt('sens', 'normal');
let seed = +opt('seed', 1);
const VERBOSE = args.includes('-v');

function rng() {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const U = (a, b) => a + (b - a) * rng();
const pick = (a) => a[Math.floor(rng() * a.length)];

const cache = new Map();
function clip(voice, name) {
  const k = voice + '/' + name;
  if (!cache.has(k)) {
    const b = readFileSync(join(clipDir, voice, name + '.f32'));
    cache.set(k, new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4));
  }
  return cache.get(k);
}
const names = (voice, prefix) => readdirSync(join(clipDir, voice)).filter((f) => f.startsWith(prefix) && f.endsWith('.f32')).map((f) => f.slice(0, -4));

function trimSilence(x) {
  let a = 0, b = x.length - 1;
  while (a < b && Math.abs(x[a]) < 1e-3) a++;
  while (b > a && Math.abs(x[b]) < 1e-3) b--;
  return x.subarray(a, b + 1);
}
function speed(x, f) { // resample: f>1 = faster/higher
  const n = Math.floor(x.length / f), y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * f, i0 = Math.floor(p), fr = p - i0;
    y[i] = x[i0] * (1 - fr) + (x[Math.min(i0 + 1, x.length - 1)] || 0) * fr;
  }
  return y;
}
const gain = (x, db) => { const g = 10 ** (db / 20); return x.map((v) => v * g); };

class Track {
  constructor() { this.parts = []; this.len = 0; this.truth = []; this.speechPow = 0; this.speechN = 0; }
  silence(sec) { const n = Math.round(sec * SR); this.parts.push(new Float32Array(n)); this.len += n; }
  add(x, cls) {
    const start = this.len / SR;
    this.parts.push(x); this.len += x.length;
    for (let i = 0; i < x.length; i += 4) { this.speechPow += x[i] * x[i]; this.speechN++; }
    if (cls) this.truth.push({ cls, start, end: this.len / SR });
  }
  addWords(list) { // list of {x, gap}
    const start = this.len / SR;
    list.forEach(({ x, gap }, i) => { if (i) this.silence(gap); this.add(x, null); });
    return { start, end: this.len / SR };
  }
  render(snrDb, hum = false) {
    const y = new Float32Array(this.len);
    let o = 0;
    for (const p of this.parts) { y.set(p, o); o += p.length; }
    const sp = this.speechPow / Math.max(1, this.speechN);
    const np = sp / 10 ** (snrDb / 10);
    // pink-ish noise (Kellet)
    let b0 = 0, b1 = 0, b2 = 0, pow = 0;
    const nz = new Float32Array(this.len);
    for (let i = 0; i < this.len; i++) {
      const w = rng() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913;
      nz[i] = b0 + b1 + b2 + w * 0.1848;
      pow += nz[i] * nz[i];
    }
    const g = Math.sqrt(np / (pow / this.len));
    for (let i = 0; i < this.len; i++) {
      y[i] += nz[i] * g;
      if (hum) y[i] += 0.5 * g * (Math.sin((2 * Math.PI * 50 * i) / SR) + 0.5 * Math.sin((2 * Math.PI * 150 * i) / SR));
    }
    return y;
  }
}

const MANTRA = ['hare', 'krishna', 'hare', 'krishna', 'krishna', 'krishna', 'hare', 'hare', 'hare', 'rama', 'hare', 'rama', 'rama', 'rama', 'hare', 'hare'];

function fluentMantra(v, rates) {
  const opts = names(v, 'mantra_').filter((n) => rates.some((r) => n.includes('_r' + r + '_')));
  return gain(speed(trimSilence(clip(v, pick(opts))), U(0.94, 1.06)), U(-4, 4));
}
function wordMantra(v, ataxic, slow = false) {
  const base = U(-3, 3);
  return MANTRA.map((w, i) => {
    const opts = names(v, 'word_' + w + '_').filter((n) => !slow || !n.includes('_r185_'));
    const x = gain(speed(trimSilence(clip(v, pick(opts))), ataxic ? U(0.8, 1.15) : U(0.92, 1.08)), base + (ataxic ? U(-6, 4) : U(-2, 2)));
    let gap = ataxic ? (rng() < 0.15 ? U(0.9, 1.6) : U(0.08, 0.6)) : U(0.0, 0.1);
    if (i % 4 === 0 && i) gap += ataxic ? U(0, 0.4) : U(0, 0.15);
    return { x, gap };
  });
}
const ptClip = (v) => gain(speed(trimSilence(clip(v, pick(names(v, 'pt_')))), U(0.95, 1.05)), U(-3, 3));

// ---------- calibration session (same steps as the app) ----------
function calibrate(v, style) {
  const tr = new Track();
  const marks = { clear: [], natural: null, pt: [] };
  tr.silence(1.5);
  for (let i = 0; i < 3; i++) {
    let iv;
    if (style === 'ataxic') iv = tr.addWords(wordMantra(v, false, true).map((w) => ({ ...w, gap: w.gap + U(0.05, 0.3) })));
    else { const s = tr.len / SR; tr.add(fluentMantra(v, [110, 140]), null); iv = { start: s, end: tr.len / SR }; }
    marks.clear.push(iv);
    tr.silence(U(2.2, 3));
  }
  const ns = tr.len / SR;
  for (let i = 0; i < 3; i++) {
    if (style === 'ataxic') tr.addWords(wordMantra(v, true));
    else tr.add(fluentMantra(v, [140, 175]), null);
    tr.silence(U(0.05, 0.35));
  }
  marks.natural = { start: ns, end: tr.len / SR };
  tr.silence(2.5);
  for (let i = 0; i < 2; i++) {
    const s = tr.len / SR; tr.add(ptClip(v), null); marks.pt.push({ start: s, end: tr.len / SR }); tr.silence(2.5);
  }
  const pcm = tr.render(28);
  const frames = [];
  const eng = new Engine(SR, (m) => { if (m.type === 'frames') frames.push(...m.frames); });
  eng.setMode('capture');
  feed(eng, pcm);
  eng.setMode('idle');
  const slice = (iv, padEnd = 1.2) => frames.filter((f) => f.t >= iv.start - 0.4 && f.t <= iv.end + padEnd);
  return buildProfile(marks.clear.map((iv) => slice(iv)), slice(marks.natural, 1.5), { ptTakes: marks.pt.map((iv) => slice(iv)) });
}

function feed(eng, pcm) {
  for (let i = 0; i < pcm.length; i += 128) eng.process(pcm.subarray(i, Math.min(pcm.length, i + 128)));
}

// ---------- test sessions ----------
function session(v, scen) {
  const tr = new Track();
  tr.silence(1);
  const gapBetween = () => (rng() < 0.3 ? U(0.02, 0.12) : U(0.15, 1.0));
  const mm = (style) => {
    if (style === 'ataxic') { const iv = tr.addWords(wordMantra(v, true)); tr.truth.push({ cls: 'mm', ...iv }); }
    else if (style === 'words') { const iv = tr.addWords(wordMantra(v, false)); tr.truth.push({ cls: 'mm', ...iv }); }
    else tr.add(fluentMantra(v, [110, 140, 175, 215]), 'mm');
    tr.silence(gapBetween());
  };
  let snr = 25, hum = false;
  if (scen === 'fluent') { for (let i = 0; i < 108; i++) mm(rng() < 0.8 ? 'fluent' : 'words'); }
  if (scen === 'ataxic') { for (let i = 0; i < 40; i++) mm('ataxic'); snr = 22; }
  if (scen === 'long') { // ~2 hours: 16 rounds of 108 with Pancha-tattva between rounds and occasional talk
    for (let r = 0; r < 16; r++) {
      tr.silence(U(1, 4)); tr.add(ptClip(v), 'pt'); tr.silence(U(0.5, 2));
      for (let i = 0; i < 108; i++) {
        mm(rng() < 0.75 ? 'fluent' : 'words');
        if (rng() < 0.01) { tr.silence(U(0.5, 1)); tr.add(gain(trimSilence(clip(v, pick(names(v, 'talk_')))), U(-3, 3)), 'talk'); tr.silence(U(0.5, 1)); }
      }
    }
    snr = 22;
  }
  if (scen === 'noisy15') { for (let i = 0; i < 40; i++) mm(rng() < 0.7 ? 'fluent' : 'words'); snr = 15; }
  if (scen === 'noisy-ataxic') { for (let i = 0; i < 30; i++) mm('ataxic'); snr = 14; hum = true; }
  if (scen === 'noisy') { for (let i = 0; i < 40; i++) mm(rng() < 0.7 ? 'fluent' : 'words'); snr = 9; hum = true; }
  if (scen === 'distract' || scen === 'distract-ataxic') {
    const style = scen === 'distract' ? 'fluent' : 'ataxic';
    const items = [];
    for (let i = 0; i < 30; i++) items.push('mm');
    for (let i = 0; i < 10; i++) items.push('talk');
    for (let i = 0; i < 4; i++) items.push('partial');
    for (let i = 0; i < 3; i++) items.push('other');
    for (let i = items.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [items[i], items[j]] = [items[j], items[i]]; }
    let n = 0;
    for (const it of items) {
      if (it === 'mm') { mm(style); if (++n % 10 === 0) { tr.silence(U(0.5, 1.5)); tr.add(ptClip(v), 'pt'); tr.silence(U(0.5, 1.5)); } }
      else { tr.silence(U(0.4, 1.2)); tr.add(gain(trimSilence(clip(v, pick(names(v, it === 'talk' ? 'talk_' : it === 'partial' ? 'partial_' : 'other_')))), U(-3, 3)), it); tr.silence(U(0.4, 1.2)); }
    }
  }
  tr.silence(2);
  return { pcm: tr.render(snr, hum), truth: tr.truth };
}

function score(truth, recs) {
  const res = {};
  for (const cls of ['mm', 'pt']) {
    const T = truth.filter((t) => t.cls === cls), R = recs.filter((r) => r.cls === cls);
    const used = new Set();
    let hit = 0;
    for (const r of R) {
      let bi = -1, bo = 0;
      T.forEach((t, i) => {
        if (used.has(i)) return;
        const ov = Math.min(t.end, r.end) - Math.max(t.start, r.start);
        const iou = ov / (Math.max(t.end, r.end) - Math.min(t.start, r.start));
        if (iou > bo) { bo = iou; bi = i; }
      });
      if (bi >= 0 && bo > 0.4) { used.add(bi); hit++; }
      else if (args.includes('-fp2')) console.log(`  UNMATCHED ${cls} ${r.start.toFixed(1)}-${r.end.toFixed(1)} (${(r.end - r.start).toFixed(1)}s) c${r.cost.toFixed(2)} vf${r.voicedFrames} k${r.k} over:`, truth.filter((t) => Math.min(t.end, r.end) - Math.max(t.start, r.start) > 0.2).map((t) => `${t.cls} ${t.start.toFixed(1)}-${t.end.toFixed(1)}`).join(' | '));
    }
    res[cls] = { truth: T.length, got: R.length, hit, fp: R.length - hit, miss: T.length - hit };
  }
  return res;
}

function writeWav(file, pcm) {
  const b = Buffer.alloc(44 + pcm.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + pcm.length * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(pcm.length * 2, 40);
  for (let i = 0; i < pcm.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(pcm[i] * 32767))), 44 + i * 2);
  writeFileSync(file, b);
}
if (opt('wav')) { // browser end-to-end test audio: setup session + chanting session
  const v = VOICES[0], out = opt('wav');
  const c = new Track();
  c.silence(2);
  for (let i = 0; i < 3; i++) { c.add(fluentMantra(v, [110, 140]), null); c.silence(4); }
  for (let i = 0; i < 3; i++) { c.add(fluentMantra(v, [140, 175]), null); c.silence(U(0.1, 0.3)); }
  c.silence(4.5);
  c.add(ptClip(v), null);
  c.silence(6);
  writeWav(out + '/calib.wav', c.render(28));
  const t = new Track();
  t.silence(1.5);
  const n = +opt('n', 12);
  for (let i = 0; i < n; i++) {
    t.add(fluentMantra(v, [140, 175, 215]), 'mm'); t.silence(U(0.05, 0.8));
    if (i === 4) { t.silence(0.8); t.add(gain(trimSilence(clip(v, 'talk_4')), 0), 'talk'); t.silence(1); }
    if (i === n - 1 - 3) { t.silence(1.2); t.add(ptClip(v), 'pt'); t.silence(1.2); }
  }
  t.silence(3);
  writeWav(out + '/session.wav', t.render(24));
  console.log('wrote', out, 'session truth:', t.truth.map((x) => x.cls).join(' '));
  process.exit(0);
}
const rows = [];
for (const v of VOICES) {
  const styles = new Set(SCEN.map((s) => (s.includes('ataxic') ? 'ataxic' : 'fluent')));
  for (const style of styles) {
    const { profile, report, error } = calibrate(v, opt('calibStyle') || style);
    if (opt('mul')) profile.thetaMul = +opt('mul');
    if (opt('tune')) profile.tune = JSON.parse(opt('tune'));
    if (error) { console.log(v, style, 'calibration error', error); continue; }
    if (VERBOSE) console.log('   templates', profile.templates.map((t) => t.kind[0] + t.M).join(' '), 'natural recs', report.natural && report.natural.recs.map((r) => (r.end - r.start).toFixed(1)).join(','));
    if (VERBOSE) console.log(v, style, JSON.stringify({ base: +report.base.toFixed(3), mul: +report.thetaMul.toFixed(2), tpl: report.templates, takes: report.takes.map((t) => [+t.voicedSec.toFixed(1), t.avgCost && +t.avgCost.toFixed(3), t.outlier]), nat: report.natural && report.natural.sweep.map((s) => s.count).join(''), pt: report.pt }));
    for (const scen of SCEN.filter((s) => (s.includes('ataxic') ? 'ataxic' : 'fluent') === style)) {
      const { pcm, truth } = session(v, scen);
      if (args.includes('--stats')) {
        const frames = [];
        const ce = new Engine(SR, (m) => { if (m.type === 'frames') frames.push(...m.frames); });
        ce.setProfile(profile, SENS); ce.setMode('capture'); feed(ce, pcm); ce.setMode('idle');
        const vs = truth.filter((t) => t.cls === 'mm').slice(0, 12).map((t) => frames.filter((f) => f.t >= t.start && f.t <= t.end + 0.2 && f.voiced).length);
        const pauseVoiced = frames.filter((f) => f.voiced && !truth.some((t) => f.t >= t.start && f.t <= t.end + 0.2)).length;
        console.log(`   ${v} ${scen} voiced frames per mantra: ${vs.join(' ')}  | voiced outside speech: ${pauseVoiced}`);
      }
      const recs = [];
      const eng = new Engine(SR, (m) => { if (m.type === 'mantras') recs.push(...m.recs); });
      eng.setProfile(profile, SENS);
      eng.setMode('count');
      if (opt('dbg')) {
        const [d0, d1] = opt('dbg').split(',').map(Number);
        const dec = eng.counter.dec, st = dec.step.bind(dec), fl = dec.flush.bind(dec);
        let lastLog = 0;
        dec.step = (x, t, l) => {
          const r = st(x, t, l);
          if (t >= d0 && t <= d1 && (t - lastLog > 0.25 || r)) {
            lastLog = t;
            const p = dec.progress(), P = dec.A;
            console.log(`t${t.toFixed(2)} pos${p.pos.toFixed(2)} ${p.cls || '-'} E${P.cost[dec.E] > 1e29 ? 'inf' : P.cost[dec.E].toFixed(1)} F${P.cost[dec.F] > 1e29 ? 'inf' : P.cost[dec.F].toFixed(1)} cnt${dec.committed.count}` + (r ? ' COMMIT ' + r.map((q) => q.cls + ' ' + q.start.toFixed(1) + '-' + q.end.toFixed(1)).join(',') : ''));
          }
          return r;
        };
        dec.flush = () => { const r = fl(); if (dec.lastT >= d0 && dec.lastT <= d1) console.log(`  flush@${dec.lastT.toFixed(2)} ->`, r ? r.map((q) => q.cls + ' ' + q.start.toFixed(1) + '-' + q.end.toFixed(1)).join(',') : 'no'); return r; };
        console.log('truth', truth.filter((t) => t.end > d0 && t.start < d1).map((t) => t.cls + ' ' + t.start.toFixed(1) + '-' + t.end.toFixed(1)).join(', '));
      }
      const t0 = performance.now();
      // --bell N: ring the app's bell N times early inside random mantras (as when a round ends
      // while the next mantra has begun); --bellMute S: mute the counter for S seconds at each bell.
      const bells = [];
      if (opt('bell')) {
        const T = truth.filter((t) => t.cls === 'mm');
        let peak = 0;
        for (let i = 0; i < pcm.length; i++) peak = Math.max(peak, Math.abs(pcm[i]));
        const amp = peak * +(opt('bellGain') || 1.5);
        for (let k = 0; k < +opt('bell'); k++) {
          const t = T[Math.floor(((k + 0.5) / +opt('bell')) * T.length)];
          const at = t.start + U(0.05, 0.25) * (t.end - t.start);
          bells.push(at);
          const i0 = Math.floor(at * SR);
          for (let i = 0; i < 1.9 * SR && i0 + i < pcm.length; i++) {
            const tt = i / SR, env = Math.min(1, tt / 0.01) * Math.exp((-tt * Math.log(2200)) / 1.8);
            pcm[i0 + i] += amp * env * (0.65 * Math.sin(2 * Math.PI * 528 * tt) + 0.24 * Math.sin(2 * Math.PI * 1056 * tt) + 0.11 * Math.sin(2 * Math.PI * 1584 * tt));
          }
        }
      }
      if (bells.length) {
        const muteS = +(opt('bellMute') || 0);
        let bi = 0;
        for (let i = 0; i < pcm.length; i += 128) {
          while (bi < bells.length && i / SR >= bells[bi]) { if (muteS > 0) eng.mute(muteS); bi++; }
          eng.process(pcm.subarray(i, Math.min(pcm.length, i + 128)));
        }
      } else feed(eng, pcm);
      eng.finish();
      const ms = performance.now() - t0;
      const sc = score(truth, recs);
      if (args.includes('-fp')) {
        for (const r of recs) {
          const ov = truth.filter((t) => Math.min(t.end, r.end) - Math.max(t.start, r.start) > 0.3);
          const own = ov.find((t) => t.cls === r.cls && Math.abs(t.start - r.start) < 2 && Math.abs(t.end - r.end) < 2);
          if (!own) console.log(`  FP ${r.cls} ${r.start.toFixed(1)}-${r.end.toFixed(1)} c${r.cost.toFixed(2)} over:`, ov.map((t) => `${t.cls} ${t.start.toFixed(1)}-${t.end.toFixed(1)}`).join(' | '));
        }
      }
      if (args.includes('-d')) {
        const T = truth.filter((t) => t.cls === 'mm');
        for (const t of T) {
          const ov = recs.filter((r) => Math.min(t.end, r.end) - Math.max(t.start, r.start) > 0);
          const ok = ov.length === 1 && ov[0].cls === 'mm' && Math.abs(ov[0].start - t.start) < 1.5 && Math.abs(ov[0].end - t.end) < 1.5;
          if (!ok && !args.includes('-fp')) console.log(`  truth ${t.start.toFixed(1)}-${t.end.toFixed(1)} (${(t.end - t.start).toFixed(1)}s) recs:`, ov.map((r) => `${r.cls} ${r.start.toFixed(1)}-${r.end.toFixed(1)} c${r.cost.toFixed(2)}`).join(' | ') || 'none');
        }
      }
      const cl = recs.filter((r) => r.cls === 'mm').map((r) => scoreRecord(r, profile).c);
      if (args.includes('--syl')) {
        const hits = [], fps = [];
        const T = truth.filter((t) => t.cls === 'mm');
        for (const r of recs.filter((q) => q.cls === 'mm')) {
          const own = T.some((t) => { const ov = Math.min(t.end, r.end) - Math.max(t.start, r.start); return ov / (Math.max(t.end, r.end) - Math.min(t.start, r.start)) > 0.4; });
          (own ? hits : fps).push(r.sylRatio);
        }
        const f = (a) => a.map((x) => x.toFixed(2)).sort().join(' ');
        console.log(`   ${v} ${scen} tplPeaks ${profile.templates.map((t) => t.peaks).join(',')} | min hit ratio ${Math.min(...hits).toFixed(2)} p5 ${[...hits].sort((a, b) => a - b)[Math.floor(hits.length * 0.05)].toFixed(2)} | fp ratios: ${f(fps)}`);
      }
      rows.push({ voice: v, scen, ...Object.fromEntries(Object.entries(sc).flatMap(([c, s]) => [[c, `${s.got}/${s.truth} hit${s.hit} fp${s.fp} miss${s.miss}`]])), clarity: cl.length ? Math.round(cl.reduce((a, b) => a + b, 0) / cl.length) : '-', minCl: cl.length ? Math.min(...cl) : '-', rt: `${(pcm.length / SR / (ms / 1000)).toFixed(0)}x` });
    }
  }
}
if (!args.includes('-q')) console.table(rows);
const tot = { mmMiss: 0, mmFp: 0, ptMiss: 0, ptFp: 0, mm: 0 };
for (const r of rows) {
  const m = /hit(\d+) fp(\d+) miss(\d+)/.exec(r.mm), p = /hit(\d+) fp(\d+) miss(\d+)/.exec(r.pt);
  tot.mm += +m[1] + +m[3]; tot.mmFp += +m[2]; tot.mmMiss += +m[3]; tot.ptFp += +p[2]; tot.ptMiss += +p[3];
}
const byScen = {};
for (const r of rows) { const m = /fp(\d+) miss(\d+)/.exec(r.mm); byScen[r.scen] = (byScen[r.scen] || '') + ` ${m[2]}/${m[1]}`; }
console.log('TOTAL', JSON.stringify(tot), 'miss/fp by scen:', JSON.stringify(byScen));
