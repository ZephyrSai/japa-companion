// Learns one person's voice from the setup: they chanted known words, so nothing needs labelling.
// Works on the 40-band picture of the sound only; no audio is kept.
//
// Learning from mantras alone would teach the listener to hear mantras everywhere (measured: it then
// "counted" them in ordinary talk and in an empty room). So every step also shows it counter-examples:
// their own words in random order, other people's words and talk, and their empty room.
import { Net, Learner, ctc, BANDS, IN, OUT } from './net.js';
import { Level, levelled } from './sound.js';
import { Follower, align, MM } from './follow.js';

export const PT_WORDS = [5, 2, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5];
const T = 600; // one item: 6 s

function rng(seed) {
  let a = seed >>> 0;
  const u = () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { u, f: (a, b) => a + (b - a) * u(), i: (a, b) => a + Math.floor(u() * (b - a)), n: () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u()), of: (x) => x[Math.floor(u() * x.length)] };
}
const cutOut = (E, a, b) => E.subarray(a * BANDS, b * BANDS), len = (E) => E.length / BANDS;
function stretch(E, r) {
  const n = len(E), m = Math.max(2, Math.round(n / r)), out = new Float32Array(m * BANDS);
  if (n < 2) return E;
  for (let t = 0; t < m; t++) { const x = (t * (n - 1)) / (m - 1), i = Math.min(Math.floor(x), n - 2), f = x - i; for (let b = 0; b < BANDS; b++) out[t * BANDS + b] = E[i * BANDS + b] * (1 - f) + E[(i + 1) * BANDS + b] * f; }
  return out;
}
const lerp = (pts, x) => { const p = x * (pts.length - 1), i = Math.min(Math.floor(p), pts.length - 2); return pts[i] + (pts[i + 1] - pts[i]) * (p - i); };

// This room on this microphone: everything before the first word and after the last one, in whole
// stretches, plus the quietest moments in between.
function roomOf(full) {
  const parts = [], blocks = [], loud = (E, t, n) => { let s = 0; for (let i = t * BANDS; i < (t + n) * BANDS; i++) s += E[i]; return s / n / BANDS; };
  for (const { E, cuts, at } of full) {
    const n = len(E), a = Math.min(n, Math.round(at[0] * 2) - 35), z = Math.round(at[at.length - 1] * 2) + 60;
    for (const [p, q] of [[5, a], [z, n]]) {
      let from = p;
      while (from < q && loud(E, from, 1) < 1e-9) from++; // the microphone starting up
      if (q - from >= 20) parts.push(cutOut(E, from, q));
    }
    for (let t = Math.max(5, cuts[0]); t + 10 <= n; t += 5) { const s = loud(E, t, 10); if (s > 1e-9) blocks.push({ s, x: cutOut(E, t, t + 10) }); }
  }
  blocks.sort((x, y) => x.s - y.s);
  parts.push(...blocks.slice(0, 20).map((k) => k.x));
  // "after the last word" can still hold a cough or a second mantra: keep only what is as quiet as the room
  const floor = blocks.length ? blocks[Math.min(19, blocks.length - 1)].s * 4 : Infinity, keep = [];
  for (const E of parts) for (let t = 0; t + 10 <= len(E); t += 10) if (loud(E, t, 10) <= floor) keep.push(cutOut(E, t, t + 10));
  const out = new Float32Array(keep.reduce((n, k) => n + k.length, 0));
  let o = 0;
  for (const k of keep) { out.set(k, o); o += k.length; }
  return out;
}
// A slow, wandering loudness: rustles, breaths, a clock, footsteps. Real rooms are never steady, and a
// listener that only knew steady noise "counted" mantras in them (measured: up to 18 in 3 minutes).
function stir(R, frames, most = 1.3) {
  const out = new Float32Array(frames), depth = R.f(0.2, most), gap = Math.exp(R.f(Math.log(6), Math.log(80)));
  if (R.u() < 0.35) { // with a beat
    const turn = R.i(25, 200), pts = Array.from({ length: Math.max(3, Math.round(turn / R.f(6, 25))) }, () => depth * R.n());
    pts.push(pts[0]);
    for (let t = 0; t < frames; t++) out[t] = lerp(pts, (t % turn) / turn);
  } else {
    const pts = Array.from({ length: Math.max(3, Math.round(frames / gap) + 2) }, () => depth * R.n());
    for (let t = 0; t < frames; t++) out[t] = lerp(pts, t / frames);
  }
  return out;
}
// Any other room: hiss, hum and rumble of a random colour, as the bands would show it.
const FINE = Float32Array.from({ length: BANDS }, (_, b) => { const hz = (m) => 700 * (10 ** (m / 2595) - 1), a = 2595 * Math.log10(1 + 80 / 700), z = 2595 * Math.log10(1 + 7600 / 700), st = (z - a) / (BANDS + 1); return Math.max(1, (hz(a + st * (b + 2)) - hz(a + st * b)) / 100); });
function noise(R, frames) {
  const col = Array.from({ length: 7 }, () => 1.2 * R.n()), tilt = R.f(-3.5, 0.5), link = R.f(0.05, 0.4), out = new Float32Array(frames * BANDS), prev = new Float32Array(BANDS).fill(1);
  const hum = R.u() < 0.3 ? R.i(0, 5) : -1;
  for (let t = 0; t < frames; t++) for (let b = 0; b < BANDS; b++) {
    const k = FINE[b]; // wide bands average more of the hiss, so they flicker less
    let e = 0;
    if (k < 6) { const m = Math.round(k); for (let i = 0; i < m; i++) e -= Math.log(1 - R.u()); e /= m; } else e = Math.max(0.05, 1 + R.n() / Math.sqrt(k));
    prev[b] = link * prev[b] + (1 - link) * e;
    out[t * BANDS + b] = Math.max(0.003, prev[b]) * Math.exp(lerp(col, b / (BANDS - 1)) + (tilt * b) / (BANDS - 1) + (b === hum ? 3 : 0));
  }
  const m = mean(out);
  for (let i = 0; i < out.length; i++) out[i] /= m;
  return out;
}
const mean = (E) => { let s = 0; for (let i = 0; i < E.length; i++) s += E[i]; return s / E.length; };

export function probs(weights, E) {
  const n = new Net(weights), X = levelled(E), out = [];
  for (let t = 0; t < len(E); t++) { const r = n.step(X.subarray(t * IN, t * IN + IN)); if (r) out.push(...r); }
  return Float32Array.from(out);
}

// Where each known word lies in each take.
function locate(weights, takes) {
  const words = { 1: [], 2: [], 3: [] }, full = [];
  for (const { E, labels, kind } of takes) {
    const lp = probs(weights, E), N = lp.length / OUT, { at } = align((t, k) => lp[t * OUT + k], N, labels), n = labels.length, c = [Math.max(0, Math.round(at[0] * 2 - 30))];
    for (let i = 1; i < n; i++) c.push(Math.round(at[i] + at[i - 1]));
    c.push(Math.min(len(E), Math.round(at[n - 1] * 2 + 30)));
    full.push({ E, cuts: c, labels, kind, at });
    if (kind !== 'pt') labels.forEach((l, i) => { if (c[i + 1] - c[i] >= 6) words[l].push(cutOut(E, c[i], c[i + 1])); });
  }
  return { words, full };
}

// longer takes (the usual-pace mantras) hold more to learn from
function byLength(R, full) {
  let x = R.u() * full.reduce((n, f) => n + f.labels.length, 0);
  return full.find((f) => (x -= f.labels.length) < 0) || full[0];
}

const PLAN = ['own', 'own', 'talk', 'mixed', 'own', 'room', 'others', 'own', 'talk', 'mixed'];
const AGAIN = ['own', 'talk', 'mixed', 'room', 'own', 'talk', 'others', 'room']; // when it was still fooled
function makeItem(kind, R, S, bank, raw = false) {
  const y = new Float32Array(T * BANDS), labels = [], start = R.i(0, 60), speed = R.f(0.83, 1.2), rr = S.level;
  const place = (parts, gain) => {
    let p = start;
    for (const [E, l] of parts) {
      const w = stretch(E, speed), n = len(w);
      if (p + n > T) break;
      for (let i = 0; i < w.length; i++) y[p * BANDS + i] += w[i] * gain;
      p += n;
      labels.push(...l);
    }
  };
  if (kind === 'own') {
    for (let tries = 0; tries < 20 && !labels.length; tries++) {
      const { E, cuts, labels: L } = byLength(R, S.full), m = L.length, a = R.i(0, Math.max(1, m - 6));
      let b = Math.min(m, a + R.i(6, 30));
      while (b > a && cuts[b] - cuts[a] > T * 0.8) b--;
      if (b > a) place([[cutOut(E, cuts[a], cuts[b]), L.slice(a, b)]], 1);
    }
  } else if (kind === 'mixed') place(Array.from({ length: 40 }, () => R.i(1, 4)).filter((l) => S.words[l].length).map((l) => [R.of(S.words[l]), [l]]), 1);
  else if (kind === 'others') place(Array.from({ length: 4 }, () => R.of(bank.words)), rr * 10 ** (R.f(0, 12) / 10));
  else if (kind === 'talk') place(Array.from({ length: 3 }, () => R.of(S.exam ? bank.held : bank.talk)), rr * 10 ** (R.f(0, 15) / 10));
  // their room under everything, sometimes a different colour of noise
  const other = R.u() < 0.4 ? noise(R, T) : null;
  const n = len(S.room), g = 10 ** (R.f(-4, 5) / 10), tint = R.u() < 0.4 ? Array.from({ length: 6 }, () => 0.8 * R.n()) : null;
  // (at times the same bit over and over: a fan, a clock, anything with a beat must not sound like chanting)
  const beat = R.u() < 0.3 ? R.i(0, Math.max(1, n - 40)) : -1, turn = R.i(30, Math.max(31, Math.min(120, n)));
  for (let t = 0; t < T; ) {
    let i = beat >= 0 ? beat : R.i(0, n - 8);
    const e = Math.min(n, i + (beat >= 0 ? turn : R.i(5, 31))); for (; i < e && t < T; i++, t++) for (let b = 0; b < BANDS; b++) y[t * BANDS + b] += S.room[i * BANDS + b] * g * (tint ? Math.exp(lerp(tint, b / (BANDS - 1))) : 1);
  }
  if (kind === 'room' ? R.u() < 0.75 : false) for (let q = R.i(1, 3); q > 0; q--) { // stirring, in all or part of the bands
    const w = stir(R, T), lo = R.u() < 0.5 ? 0 : R.i(0, 25), hi = lo ? Math.min(BANDS, lo + R.i(8, 30)) : BANDS;
    for (let t = 0; t < T; t++) { const k = Math.exp(w[t]); for (let b = lo; b < hi; b++) y[t * BANDS + b] *= k; }
  }
  if (R.u() < 0.4) { const s = Array.from({ length: 5 }, () => R.f(-8, 8)); for (let t = 0; t < T; t++) { const k = 10 ** (lerp(s, t / (T - 1)) / 10); for (let b = 0; b < BANDS; b++) y[t * BANDS + b] *= k; } }
  for (let i = 0; i < y.length; i++) y[i] += 1e-10;
  return raw ? { y, labels } : { x: levelled(y), labels };
}

// Did they chant the number of mantras we asked for? Compare how well each number explains the sound.
// The number asked for stands unless another fits far better: a soft voice loses words, which always
// makes fewer mantras look a little better (measured: up to 13; a real mismatch is over 85).
const SURE = 40;
export function settle(general, takes) {
  return takes.map((t) => {
    if (t.kind === 'pt') return { ...t, labels: PT_WORDS };
    const lp = probs(general, t.E), N = lp.length / OUT, asked = t.mantras, tries = [];
    for (let k = Math.max(1, asked - 1); k <= asked + 1; k++) tries.push([k, ctc(lp, words(k), N).loss - (k === asked ? SURE : 0)]);
    if (asked === 1) tries.push([0, ctc(lp, MM.slice(0, 8), N).loss]);
    tries.sort((x, y) => x[1] - y[1]);
    const k = isFinite(tries[0][1]) ? tries[0][0] : 0;
    return { ...t, asked, mantras: k, labels: words(k) };
  });
}
const words = (k) => Array.from({ length: k }, () => MM).flat();

// takes: [{ E: Float32Array(frames x 40), kind: 'clear' | 'natural' | 'pt', mantras }]. Generator, so the
// worker can report progress: yields 0..1, returns the result.
export function* learnVoice(general, bank, takes, { steps = 800, batch = 2, lr = 1e-3, seed = 1 } = {}) {
  const all = settle(general, takes);
  takes = all.filter((t) => t.labels.length);
  if (!takes.some((t) => t.kind !== 'pt')) return { error: 'too-short' };
  const R = rng(seed), L = new Learner(general, T), extra = 120, rounds = 3;
  let S = null;
  const step = (plan, i, rate) => {
    for (let j = 0; j < batch; j++) { const it = makeItem(plan[(i * batch + j) % plan.length], R, S, bank); L.item(it.x, it.labels, 1 / batch); }
    L.step(rate);
  };
  const again = () => { S = locate(L.steps ? L.weights() : general, takes); S.room = roomOf(S.full); S.level = mean(S.room); };
  for (let i = 0; i < steps; i++) {
    if (i === 0 || i === Math.floor(steps / 3)) again(); // find the words again once it knows the voice a little: the cuts get better
    step(PLAN, i, lr * Math.min(1, (i + 1) / 10) * (1 - (0.9 * i) / steps));
    if (i % 4 === 3) yield (0.95 * (i + 1)) / steps;
  }
  // Before trusting it: does it count mantras in their empty room, or in other people's talk?
  let weights = L.weights(), fooled = selfTest(weights, S, bank), tries = 0;
  for (; fooled && tries < rounds; tries++) {
    for (let i = 0; i < extra; i++) { step(AGAIN, i, lr * 0.4 * (1 - i / extra)); if (i % 4 === 3) yield 0.95 + (0.05 * (tries + i / extra)) / rounds; }
    weights = L.weights();
    fooled = selfTest(weights, S, bank);
  }
  return { weights, fooled, tries, ...check(weights, all) };
}

// The same questions for a finished listener (the average of several).
export function examine(weights, general, bank, takes) {
  const all = settle(general, takes), S = locate(weights, all.filter((t) => t.labels.length));
  S.room = roomOf(S.full);
  S.level = mean(S.room);
  return { fooled: selfTest(weights, S, bank), ...check(weights, all) };
}

// Two minutes of empty rooms and two of talk it has never heard: how many mantras does it "count"?
export function selfTest(weights, S, bank, seed = 99) {
  const R = rng(seed), X = { ...S, exam: true };
  let n = 0;
  for (const [kind, items] of [['room', 20], ['talk', 20]]) {
    const net = new Net(weights), F = new Follower();
    let level = new Level();
    for (let i = 0; i < items; i++) {
      if (i % 5 === 0) level = new Level();
      const { y } = makeItem(kind, R, X, bank, true);
      for (let t = 0; t < T; t++) { const lp = net.step(level.push(y.subarray(t * BANDS, (t + 1) * BANDS))), r = lp && F.push(lp); if (r) n += r.length; }
    }
    n += (F.finish() || []).length;
  }
  return n;
}

// How well the learned listener does on the setup itself, and the person's own pace and clearness.
export function check(weights, all) {
  const takes = all.filter((t) => t.labels.length), { full } = locate(weights, takes), out = { takes: [], paces: {}, baseline: null };
  const base = [];
  let k = 0;
  for (const t of all) {
    if (!t.labels.length) { out.takes.push({ kind: t.kind, asked: t.asked, chanted: 0, counted: 0 }); continue; }
    const lp = probs(weights, t.E), N = lp.length / OUT, F = new Follower(), recs = [], quiet = Float32Array.from({ length: OUT }, (_, i) => (i ? -9 : -0.001));
    let pt = 0;
    for (let i = 0; i < N + 80; i++) { const r = F.push(i < N ? lp.subarray(i * OUT, i * OUT + OUT) : quiet); if (r) recs.push(...r); if (F.panca()) pt++; }
    const r = F.finish(); if (r) recs.push(...r);
    const at = full[k++].at, dur = t.kind === 'pt' ? null : ((at[at.length - 1] - at[0]) * 0.02 * at.length) / (at.length - 1) / t.mantras;
    if (t.kind === 'clear') base.push(...align((i, q) => lp[i * OUT + q], N, t.labels).score);
    if (dur) (out.paces[t.kind] ||= []).push(dur);
    out.takes.push({ kind: t.kind, asked: t.asked || 0, chanted: t.mantras || 0, counted: recs.length, pt, dur });
  }
  for (const k of Object.keys(out.paces)) out.paces[k] = out.paces[k].sort((a, b) => a - b)[out.paces[k].length >> 1];
  out.baseline = base.length ? base.reduce((a, b) => a + b, 0) / base.length : 0.9;
  return out;
}

// Other people's words and talk, shipped with the app as 8-bit pictures of sound (no audio). Some of
// the talk is held back from learning, for the self-test.
export function readBank(buf) {
  const v = new DataView(buf), n = v.getUint32(0, true), out = { words: [], talk: [], held: [] };
  let o = 4;
  for (let i = 0; i < n; i++) {
    const kind = v.getUint8(o), frames = v.getUint16(o + 1, true), m = v.getUint8(o + 3), labels = Array.from(new Uint8Array(buf, o + 4, m)), q = new Uint8Array(buf, o + 4 + m, frames * BANDS);
    [out.words, out.talk, out.held][kind].push([Float32Array.from(q, (x) => Math.exp(x / 16 - 12)), labels]);
    o += 4 + m + frames * BANDS;
  }
  return out;
}
// Weights are stored as 8-bit numbers with one scale per output column.
export function readWeights(buf, shape) {
  const total = shape.reduce((n, [, , c]) => n + c, 0), scale = new Float32Array(buf, 0, total), q = new Int8Array(buf, total * 4), out = new Float32Array(q.length);
  let s = 0, o = 0;
  for (const [, r, c] of shape) { for (let i = 0; i < r; i++) for (let j = 0; j < c; j++, o++) out[o] = q[o] * scale[s + j]; s += c; }
  return out;
}
