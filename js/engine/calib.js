// Builds a personal voice profile from calibration takes.
import { DIMS, FRAME_SEC, countPeaks } from './dsp.js';
import { dimWeights, frameDist } from './decoder.js';
import { countFrames } from './engine.js';

export const W_DELTA = 0.5;
export const DEFAULT_MUL = 1.9;
export const MAX_TEMPLATES = 8; // per variant
const MIN_TAKE_FRAMES = 40;
export const REDUCED_DB = 10; // "loud parts only" variant keeps frames within this many dB of the take's peak level

const pctl = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
// Same take with only its loud frames: what the microphone still hears in a noisy room.
export function reducedFrames(frames) {
  const ref = pctl(frames.map((f) => f.e), 0.9);
  const keep = frames.filter((f) => f.e >= ref - REDUCED_DB);
  return keep.length >= MIN_TAKE_FRAMES && keep.length < frames.length * 0.95 ? keep : null;
}
function withReduced(list) {
  const out = [];
  for (const { frames, profile, kind } of list) {
    out.push(makeTemplate(frames, profile, kind));
    const r = reducedFrames(frames);
    if (r) out.push({ ...makeTemplate(r, profile, kind), reduced: true });
  }
  return out;
}

const median = (a) => {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// Symmetric DTW, path-normalised average frame distance between two templates.
export function dtwCost(A, MA, B, MB) {
  const W = MB + 1;
  let prev = new Float64Array(W).fill(Infinity);
  let cur = new Float64Array(W).fill(Infinity);
  prev[0] = 0;
  for (let i = 1; i <= MA; i++) {
    cur[0] = Infinity;
    for (let j = 1; j <= MB; j++) {
      const d = frameDist(A, (i - 1) * DIMS, B, (j - 1) * DIMS);
      const diag = prev[j - 1] + 2 * d;
      const up = prev[j] + d;
      const left = cur[j - 1] + d;
      cur[j] = Math.min(diag, up, left);
    }
    [prev, cur] = [cur, prev];
  }
  return prev[MB] / (MA + MB);
}

// Indices that split a mantra template into its four lines, at energy dips near 1/4, 1/2, 3/4.
export function lineBounds(e) {
  const M = e.length;
  const sm = e.map((_, i) => {
    let s = 0, n = 0;
    for (let k = Math.max(0, i - 2); k <= Math.min(M - 1, i + 2); k++) { s += e[k]; n++; }
    return s / n;
  });
  const out = [];
  let last = 1;
  for (const q of [0.25, 0.5, 0.75]) {
    const lo = Math.max(last + 1, Math.round((q - 0.07) * M)), hi = Math.min(M - 2, Math.round((q + 0.07) * M));
    let bi = Math.round(q * M), bv = Infinity;
    for (let i = lo; i <= hi; i++) if (sm[i] < bv) { bv = sm[i]; bi = i; }
    bi = Math.max(bi, last + 1);
    out.push(bi);
    last = bi;
  }
  return out;
}

export function makeTemplate(frames, profile, kind) {
  const M = frames.length;
  const data = new Float32Array(M * DIMS);
  frames.forEach((fr, j) => {
    for (let i = 0; i < DIMS; i++) data[j * DIMS + i] = ((fr.f[i] - profile.mean[i]) / profile.std[i]) * profile.weight[i];
  });
  const e = frames.map((fr) => fr.e);
  return {
    kind,
    M,
    data,
    lines: lineBounds(e),
    peaks: countPeaks(e),
    durSec: frames[M - 1].t - frames[0].t + FRAME_SEC,
    voicedSec: M * FRAME_SEC,
  };
}

// Split a capture into separate mantras at pauses of at least `gapSec` (used for single takes).
export function trimTake(frames) {
  return frames.filter((f) => f.strong ?? f.voiced);
}

export function buildProfile(clearTakes, naturalTake = null, opts = {}) {
  const expected = opts.expectedNatural ?? 3;
  const ptTakes = (opts.ptTakes || []).map(trimTake).filter((v) => v.length >= MIN_TAKE_FRAMES);
  const warnings = [];
  const takes = clearTakes.map(trimTake);
  const usable = takes.map((v, i) => ({ v, i })).filter((x) => x.v.length >= MIN_TAKE_FRAMES);
  if (usable.length < 2) return { error: 'too-short', report: { takes: takes.map((v) => ({ voicedSec: v.length * FRAME_SEC })) } };

  const natV = naturalTake ? trimTake(naturalTake) : [];
  const pool = [...usable.flatMap((x) => x.v), ...natV];
  const mean = new Array(DIMS).fill(0), std = new Array(DIMS).fill(0);
  for (const fr of pool) for (let i = 0; i < DIMS; i++) mean[i] += fr.f[i];
  for (let i = 0; i < DIMS; i++) mean[i] /= pool.length;
  for (const fr of pool) for (let i = 0; i < DIMS; i++) std[i] += (fr.f[i] - mean[i]) ** 2;
  for (let i = 0; i < DIMS; i++) std[i] = Math.max(1e-3, Math.sqrt(std[i] / pool.length));

  const profile = {
    version: 1,
    createdAt: Date.now(),
    mean,
    std,
    weight: Array.from(dimWeights(W_DELTA)),
    templates: [],
    base: 0,
    thetaMul: DEFAULT_MUL,
    snrDb: median(pool.map((f) => f.snr)),
    levelDb: median(pool.map((f) => f.e)),
    clearDur: 0,
    naturalDur: null,
  };
  const temps = usable.map((x) => makeTemplate(x.v, profile, 'clear'));

  // how alike are the clear takes?
  const n = temps.length;
  const C = Array.from({ length: n }, () => new Array(n).fill(0));
  const pair = [];
  for (let a = 0; a < n; a++)
    for (let b = a + 1; b < n; b++) {
      const c = dtwCost(temps[a].data, temps[a].M, temps[b].data, temps[b].M);
      C[a][b] = C[b][a] = c;
      pair.push(c);
    }
  const avg = temps.map((_, a) => (n > 1 ? C[a].reduce((s, v) => s + v, 0) / (n - 1) : 0));
  const medAvg = median(avg);
  const outlier = avg.map((v) => n >= 3 && v > 1.45 * medAvg);
  let keep = temps.filter((_, a) => !outlier[a]);
  if (keep.length < 2) keep = temps;
  if (outlier.some(Boolean)) warnings.push('outlier');
  const keepIdx = temps.map((_, a) => a).filter((a) => !outlier[a] || keep === temps);
  profile.templates = [
    ...withReduced(keepIdx.map((a) => ({ frames: usable[a].v, profile, kind: 'clear' }))),
    ...ptTakes.slice(0, 2).map((v) => makeTemplate(v, profile, 'pt')),
  ];
  profile.base = Math.max(0.2, median(pair));
  profile.clearDur = median(keep.map((t) => t.durSec));
  profile.ptDur = ptTakes.length ? median(ptTakes.map((v) => v[v.length - 1].t - v[0].t)) : null;

  const report = {
    takes: takes.map((v, i) => {
      const u = usable.findIndex((x) => x.i === i);
      return {
        voicedSec: v.length * FRAME_SEC,
        durSec: v.length ? v[v.length - 1].t - v[0].t : 0,
        avgCost: u >= 0 ? avg[u] : null,
        outlier: u >= 0 ? outlier[u] : false,
        tooShort: u < 0,
      };
    }),
    base: profile.base,
    warnings,
  };

  if (naturalTake) {
    const sweep = [];
    for (const m of [1.1, 1.3, 1.5, 1.7, 1.9, 2.2, 2.6, 3.2]) {
      const recs = countFrames({ ...profile, thetaMul: m }, naturalTake);
      sweep.push({ m: +m.toFixed(2), count: recs.filter((r) => r.cls === 'mm').length, pt: recs.filter((r) => r.cls === 'pt').length });
    }
    const pass = sweep.filter((s) => s.count === expected).map((s) => s.m);
    report.natural = { expected, sweep };
    if (pass.length) {
      profile.thetaMul = Math.min(3.2, Math.max(DEFAULT_MUL, pass[0] * 1.3));
      report.natural.ok = true;
    } else {
      warnings.push('natural-count');
      report.natural.ok = false;
    }
    const recs = countFrames(profile, naturalTake).filter((r) => r.cls === 'mm');
    report.natural.count = recs.length;
    report.natural.recs = recs.map((r) => ({ start: r.start, end: r.end, cost: r.cost }));
    if (report.natural.ok) {
      for (const r of recs) {
        const seg = natV.filter((f) => f.t >= r.start - 1e-6 && f.t <= r.end + 1e-6);
        if (seg.length >= MIN_TAKE_FRAMES && profile.templates.filter((t) => t.kind === 'natural').length < 2 * MAX_TEMPLATES)
          profile.templates.push(...withReduced([{ frames: seg, profile, kind: 'natural' }]));
      }
      profile.naturalDur = median(recs.map((r) => r.end - r.start));
    }
  }
  if (opts.ptTakes && opts.ptTakes.length) {
    report.pt = opts.ptTakes.map((fr) => {
      const recs = countFrames(profile, fr);
      return { mm: recs.filter((r) => r.cls === 'mm').length, pt: recs.filter((r) => r.cls === 'pt').length };
    });
  }
  profile.sylRef = median(profile.templates.filter((t) => t.kind !== 'pt' && !t.reduced).map((t) => t.peaks));
  report.thetaMul = profile.thetaMul;
  report.templates = profile.templates.length;
  return { profile, report };
}

// Align one counted mantra (n frames, already normalised) to a template. The template must be matched
// whole; the mantra may carry extra frames at its start (a word or cough the counter swallowed), which
// are skipped. Returns the average frame distance and the same per line of the template.
export function alignCost(x, n, t) {
  const M = t.M, W = M + 1, D = t.data;
  const dir = new Uint8Array((n + 1) * W); // 1 diag, 2 up (record advances), 3 left (template advances)
  let prev = new Float64Array(W), cur = new Float64Array(W);
  let ps = new Int32Array(W), cs = new Int32Array(W); // start row of the path, for normalisation
  prev.fill(Infinity); prev[0] = 0;
  for (let i = 1; i <= n; i++) {
    cur[0] = 0; cs[0] = i; // free start
    for (let j = 1; j <= M; j++) {
      const d = frameDist(x, (i - 1) * DIMS, D, (j - 1) * DIMS);
      const a = prev[j - 1] + 2 * d, u = prev[j] + d, l = cur[j - 1] + d;
      if (a <= u && a <= l) { cur[j] = a; cs[j] = ps[j - 1]; dir[i * W + j] = 1; }
      else if (u <= l) { cur[j] = u; cs[j] = ps[j]; dir[i * W + j] = 2; }
      else { cur[j] = l; cs[j] = cs[j - 1]; dir[i * W + j] = 3; }
    }
    [prev, cur] = [cur, prev];
    [ps, cs] = [cs, ps];
  }
  if (!isFinite(prev[M])) return null;
  const used = n - ps[M] + 1;
  const cost = prev[M] / (used + M);
  // walk the path back to share the distance out over the template's four lines
  const [b1, b2, b3] = t.lines || [M, M, M];
  const sum = [0, 0, 0, 0], cnt = [0, 0, 0, 0];
  let i = n, j = M;
  while (i > 0 && j > 0) {
    const k = dir[i * W + j];
    if (!k) break;
    const ln = j - 1 < b1 ? 0 : j - 1 < b2 ? 1 : j - 1 < b3 ? 2 : 3;
    sum[ln] += frameDist(x, (i - 1) * DIMS, D, (j - 1) * DIMS);
    cnt[ln]++;
    if (k === 1) { i--; j--; } else if (k === 2) i--; else j--;
  }
  return { cost, lines: sum.map((s, q) => (cnt[q] ? s / cnt[q] : null)) };
}

// Clarity of one counted mantra: how close it is to the person's own clear takes (never to the
// natural-pace or loud-parts-only templates, which exist only to help counting).
export function scoreRecord(rec, profile) {
  if (!profile) return { c: null, L: [] };
  let best = null;
  if (rec.x && rec.nx) {
    const kind = rec.cls === 'pt' ? 'pt' : 'clear';
    for (const t of profile.templates) {
      if (t.kind !== kind || t.reduced) continue;
      const r = alignCost(rec.x, rec.nx, t);
      if (r && (!best || r.cost < best.cost)) best = r;
    }
  }
  if (!best) best = { cost: rec.cost, lines: rec.lines || [] }; // older engine: fall back to the counting cost
  return { c: clarityOf(best.cost, profile), L: best.lines.map((v) => (v == null ? null : clarityOf(v, profile))), cost: best.cost };
}

// Clarity 0..100 of one mantra relative to the person's clear baseline.
export function clarityOf(cost, profile) {
  const b = profile.base, th = profile.base * profile.thetaMul;
  const v = 100 - (60 * (cost - b)) / Math.max(1e-6, th - b);
  return Math.max(0, Math.min(100, Math.round(v)));
}

// "Train more": add extra clear takes to an existing profile (keeps its baseline scale).
export function addTakes(profile, takes, kind = 'clear') {
  const p = { ...profile, templates: [...profile.templates] };
  let added = 0;
  for (const fr of takes) {
    const v = trimTake(fr);
    if (v.length < MIN_TAKE_FRAMES) continue;
    const own = p.templates.filter((t) => t.kind === kind && !t.reduced);
    if (own.length >= MAX_TEMPLATES) {
      // replace the oldest added sample of this kind (never the first three)
      const idx = p.templates.findIndex((t, i) => t.kind === kind && !t.reduced && i >= 3 && t.added);
      if (idx >= 0) p.templates.splice(idx, p.templates[idx + 1]?.reduced ? 2 : 1);
      else continue;
    }
    const t = { ...makeTemplate(v, p, kind), added: Date.now() };
    const r = reducedFrames(v);
    const insertAt = p.templates.findIndex((x) => x.kind === 'pt');
    const list = r ? [t, { ...makeTemplate(r, p, kind), reduced: true, added: t.added }] : [t];
    if (insertAt >= 0 && kind !== 'pt') p.templates.splice(insertAt, 0, ...list);
    else p.templates.push(...list);
    added++;
  }
  p.sylRef = median(p.templates.filter((t) => t.kind !== 'pt' && !t.reduced).map((t) => t.peaks));
  p.updatedAt = Date.now();
  return { profile: p, added };
}
