// Follows the 16-word cycle through the listener's word probabilities and counts completed mantras.
// All explanations are kept alive side by side; a mantra is counted only when every surviving one
// agrees it happened, so the count never goes back. Anything else is "not the mantra".
import { OUT } from './net.js';

export const MM = [1, 2, 1, 2, 2, 2, 1, 1, 1, 3, 1, 3, 3, 3, 1, 1];
const DT = 0.02, NO = -1e9, BEAM = 40, PAUSE = 30, EPS = 0.02;
export const STRICT = { lenient: { skip: 2, enter: 3 }, normal: { skip: 3, enter: 4 }, strict: { skip: 4.5, enter: 6 } };

export class Follower {
  constructor(sensitivity = 'normal') {
    this.setSensitivity(sensitivity);
    this.reset();
  }
  setSensitivity(s) { this.cfg = STRICT[s] || STRICT.normal; }
  reset() {
    this.root = { p: null, n: 0 };
    this.done = this.root;
    this.w = new Float64Array(16).fill(NO); this.b = new Float64Array(16).fill(NO);
    this.w2 = new Float64Array(16); this.b2 = new Float64Array(16);
    this.hw = new Array(16).fill(null); this.hb = new Array(16).fill(null);
    this.f = 0; this.hf = { h: this.root, s: 0 };
    this.t = 0; this.quiet = 0; this.stamp = 0; this.best = -1;
    this.ring = new Float32Array(3000 * OUT); // the last minute, for scoring how clearly each word was heard
    this.pt = []; this.last = 0; this.heard = [];
  }
  _end(tok, now) { return tok.end ||= { p: tok.h, n: tok.h.n + 1, start: tok.s, end: now }; }

  // lp: 6 log-probabilities (one 20 ms step). Returns records of finished mantras, or null.
  push(lp) {
    const { w, b, w2, b2, hw, hb, cfg } = this, now = this.t * DT, W = this._W ||= new Float64Array(4);
    this.ring.set(lp, (this.t % 3000) * OUT);
    const p = this._p ||= new Float64Array(OUT);
    for (let k = 0; k < OUT; k++) p[k] = Math.exp(lp[k]);
    const Q = (x) => Math.log((1 - EPS) * x + EPS * 0.25), B = Q(p[0]);
    for (let k = 1; k < 4; k++) W[k] = Q(p[k]);
    const F = Math.log(Math.min(1, Math.max(1e-4, p[0] * 0.98 + p[4] + p[5] + 0.05 * (p[1] + p[2] + p[3]))));
    const nw = new Array(16), nb = new Array(16), fresh = { h: this.hf.h, s: now };
    for (let i = 0; i < 16; i++) {
      let v = w[i], h = hw[i];
      if (i > 0) {
        if (b[i - 1] > v) { v = b[i - 1]; h = hb[i - 1]; }
        if (MM[i] !== MM[i - 1] && w[i - 1] > v) { v = w[i - 1]; h = hw[i - 1]; }
        if (i > 1 && b[i - 2] - cfg.skip > v) { v = b[i - 2] - cfg.skip; h = hb[i - 2]; }
      }
      if (i < 2) {
        const c = i ? cfg.skip : 0;
        if (this.f - cfg.enter - c > v) { v = this.f - cfg.enter - c; h = fresh; }
        if (hb[15] && b[15] - c > v) { v = b[15] - c; h = { h: this._end(hb[15], now), s: now }; }
      }
      w2[i] = v + W[MM[i]]; nw[i] = h;
      if (w[i] > b[i]) { b2[i] = w[i] + B; nb[i] = hw[i]; } else { b2[i] = b[i] + B; nb[i] = hb[i]; }
    }
    let v = this.f, h = this.hf, m = 0;
    for (let i = 1; i < 16; i++) if (b[i] > b[m]) m = i;
    if (hw[15] && w[15] > v) { v = w[15]; h = { h: this._end(hw[15], now), s: now }; }
    if (hb[15] && b[15] > v) { v = b[15]; h = { h: this._end(hb[15], now), s: now }; }
    if (hb[m] && b[m] - 6 > v) { v = b[m] - 6; h = { h: hb[m].h, s: now }; }
    let f = v + F, z = f, best = -1;
    for (let i = 0; i < 16; i++) { if (nw[i] && w2[i] > z) { z = w2[i]; best = i; } if (nb[i] && b2[i] > z) { z = b2[i]; best = i; } }
    for (let i = 0; i < 16; i++) {
      w2[i] -= z; b2[i] -= z;
      if (!nw[i] || w2[i] < -BEAM) { w2[i] = NO; nw[i] = null; }
      if (!nb[i] || b2[i] < -BEAM) { b2[i] = NO; nb[i] = null; }
    }
    this.f = Math.max(f - z, -BEAM); this.hf = h; this.best = best;
    this.w = w2; this.w2 = w; this.b = b2; this.b2 = b; this.hw = nw; this.hb = nb;
    this.t++;
    this._words(p, now);
    this.quiet = p[0] > 0.8 ? this.quiet + 1 : 0;
    if (this.quiet === PAUSE) { const r = this._pause(); if (r) return r; }
    return this._agree();
  }

  // words as they are heard (used for the Pañca-tattva and for "I may have missed one")
  _words(p, now) {
    let k = 0;
    for (let i = 1; i < OUT; i++) if (p[i] > p[k]) k = i;
    if (k && k !== this.last) {
      if (k === 5) { this.pt.push(now); while (this.pt.length && now - this.pt[0] > 12) this.pt.shift(); }
      else if (k < 4) { this.heard.push(now); if (this.heard.length > 400) this.heard.shift(); }
    }
    this.last = k;
  }
  // The Pañca-tattva has just been said: at least 5 of its own words close together, then something else.
  panca() {
    const now = this.t * DT, n = this.pt.length;
    if (n < 5 || now - this.pt[n - 1] < 1) return null;
    const r = { cls: 'pt', start: this.pt[0], end: this.pt[n - 1] + 0.4 };
    this.pt = [];
    return r;
  }

  // A pause straight after the 16th word: count it now rather than at the next word.
  _pause() {
    const v = Math.max(this.b[15], this.w[15]), tok = this.b[15] >= this.w[15] ? this.hb[15] : this.hw[15];
    if (!tok || v < -4) return null;
    this._collapse(this._end(tok, (this.t - PAUSE) * DT));
    return this._agree();
  }
  _collapse(h) {
    this.w.fill(NO); this.b.fill(NO); this.hw.fill(null); this.hb.fill(null);
    this.f = 0; this.hf = { h, s: this.t * DT }; this.best = -1;
  }
  _agree() {
    const st = ++this.stamp;
    let a = this.hf.h;
    for (const L of [this.hw, this.hb]) for (const k of L) {
      if (!k || k.h._s === st) continue;
      k.h._s = st;
      let x = k.h;
      while (a !== x) { if (a.n >= x.n) a = a.p; else x = x.p; if (!a || !x) return null; }
    }
    if (a.n <= this.done.n) return null;
    const out = [];
    for (let x = a; x && x.n > this.done.n; x = x.p) out.push({ cls: 'mm', start: x.start, end: x.end });
    this.done = a;
    a.p = null;
    return out.reverse();
  }
  // End of the session: count a mantra that was almost finished.
  finish() {
    let v = this.f, tok = null, at = -1;
    for (let i = 0; i < 16; i++) { if (this.hb[i] && this.b[i] > v) { v = this.b[i]; tok = this.hb[i]; at = i; } if (this.hw[i] && this.w[i] > v) { v = this.w[i]; tok = this.hw[i]; at = i; } }
    this._collapse(!tok ? this.hf.h : at >= 14 ? this._end(tok, this.t * DT) : tok.h);
    return this._agree();
  }
  progress() {
    return this.best < 0 || this.quiet > 100 ? { inMantra: false, pos: 0, line: -1 } : { inMantra: true, pos: (this.best + 1) / 16, line: this.best >> 2, cls: 'mm' };
  }

  // How clearly each of the 16 words came through (0..1), by lining the known words up with the sound,
  // and how much better the sound fits free words than the mantra (doubt, per word: 0 = a perfect fit).
  judge(rec) {
    const a = Math.max(this.t - 2990, Math.floor(rec.start / DT) - 2), e = Math.min(this.t, Math.ceil(rec.end / DT) + 5), T = e - a;
    if (T < 32) return null;
    const at = (t, k) => this.ring[((a + t) % 3000) * OUT + k], { score, total } = align(at, T, MM);
    let free = 0;
    for (let t = 0; t < T; t++) { let m = -Infinity; for (let k = 0; k < OUT; k++) if (at(t, k) > m) m = at(t, k); free += m; }
    return { words: score, doubt: (free - total) / 16 };
  }
  // Mantra words heard between two moments (to notice mantras that were chanted but not counted).
  wordsIn(a, b) { return this.heard.reduce((n, t) => n + (t >= a && t <= b ? 1 : 0), 0); }
}

// Best alignment of known words with the sound; returns each word's best probability (and moment).
export function align(at, T, words) {
  const S = 2 * words.length + 1, L = (s) => (s & 1 ? words[s >> 1] : 0);
  let v = new Float64Array(S).fill(-Infinity), n = new Float64Array(S);
  const from = new Uint8Array(T * S);
  v[0] = at(0, 0); v[1] = at(0, L(1));
  for (let t = 1; t < T; t++) {
    for (let s = 0; s < S; s++) {
      let x = v[s], g = 0;
      if (s > 0 && v[s - 1] > x) { x = v[s - 1]; g = 1; }
      if (s > 1 && s & 1 && L(s) !== L(s - 2) && v[s - 2] > x) { x = v[s - 2]; g = 2; }
      n[s] = x + at(t, L(s)); from[t * S + s] = g;
    }
    [v, n] = [n, v];
  }
  const total = Math.max(v[S - 1], v[S - 2]), score = new Float32Array(words.length), sum = new Float64Array(words.length), cnt = new Float64Array(words.length);
  let s = v[S - 1] > v[S - 2] ? S - 1 : S - 2;
  for (let t = T - 1; t >= 0; t--) {
    if (s & 1) { const i = s >> 1, p = Math.exp(at(t, words[i])); if (p > score[i]) score[i] = p; sum[i] += t; cnt[i]++; }
    s -= from[t * S + s];
  }
  return { score, total, at: Array.from(sum, (x, i) => x / Math.max(1, cnt[i])) };
}
