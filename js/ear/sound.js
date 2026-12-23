// Sound in, 40 bands out, 100 times a second, at any microphone sample rate. Every band is then
// divided by its own recent level, so a soft voice, a loud one, a near or a far microphone and a
// steady fan all come out looking alike. That division is the volume normalisation.
import { BANDS, IN } from './net.js';

const SR = 16000, HOP = 160, NFFT = 512, WINLEN = 400;

// Any sample rate -> 16 kHz (windowed sinc).
export class Resampler {
  constructor(sr) {
    this.ratio = sr / SR;
    if (sr === SR) return;
    const half = (this.half = Math.ceil(16 * Math.max(1, this.ratio))), cut = Math.min(1, 1 / this.ratio) * 0.94, P = (this.P = 64);
    this.taps = [];
    for (let p = 0; p <= P; p++) {
      const h = new Float32Array(2 * half);
      let s = 0;
      for (let i = 0; i < 2 * half; i++) { const x = i - half + 1 - p / P, y = Math.PI * x * cut, w = 0.5 + 0.5 * Math.cos((Math.PI * x) / half); h[i] = Math.abs(x) >= half ? 0 : (x === 0 ? 1 : Math.sin(y) / y) * w; s += h[i]; }
      this.taps.push(h.map((v) => v / s));
    }
    this.buf = new Float32Array(2 * half);
    this.pos = 0; // next output position, in input samples, relative to buf
  }
  push(x) {
    if (!this.taps) return x;
    const n = this.buf.length, b = new Float32Array(n + x.length);
    b.set(this.buf); b.set(x, n);
    const out = [], L = 2 * this.half;
    while (Math.floor(this.pos) + L <= b.length) {
      const i = Math.floor(this.pos), h = this.taps[Math.round((this.pos - i) * this.P)];
      let s = 0;
      for (let k = 0; k < L; k++) s += b[i + k] * h[k];
      out.push(s);
      this.pos += this.ratio;
    }
    const keep = Math.min(Math.floor(this.pos), b.length);
    this.buf = b.slice(keep);
    this.pos -= keep;
    return Float32Array.from(out);
  }
}

export class Bands {
  constructor() {
    this.win = Float64Array.from({ length: WINLEN }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WINLEN));
    this.buf = new Float32Array(WINLEN); // the first frame is centred on sample 0
    this.fill = WINLEN / 2;
    this.re = new Float64Array(NFFT);
    this.im = new Float64Array(NFFT);
    this.cos = Float64Array.from({ length: NFFT / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / NFFT));
    this.sin = Float64Array.from({ length: NFFT / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / NFFT));
    const mel = (f) => 2595 * Math.log10(1 + f / 700), hz = (m) => 700 * (10 ** (m / 2595) - 1), p = [];
    for (let i = 0; i < BANDS + 2; i++) p.push(hz(mel(80) + ((mel(7600) - mel(80)) * i) / (BANDS + 1)));
    this.fb = [];
    for (let i = 0; i < BANDS; i++) {
      const w = [];
      let s = 0;
      for (let k = 0; k <= NFFT / 2; k++) { const f = (k * SR) / NFFT, v = Math.max(0, Math.min((f - p[i]) / (p[i + 1] - p[i]), (p[i + 2] - f) / (p[i + 2] - p[i + 1]))); if (v > 0) { w.push([k, v]); s += v; } }
      this.fb.push(w.map(([k, v]) => [k, v / Math.max(s, 1e-6)]));
    }
  }
  push(x, emit) {
    for (let i = 0; i < x.length; i++) {
      this.buf[this.fill++] = x[i];
      if (this.fill === WINLEN) { emit(this._frame()); this.buf.copyWithin(0, HOP); this.fill = WINLEN - HOP; }
    }
  }
  _frame() {
    const { re, im, cos, sin } = this;
    re.fill(0); im.fill(0);
    for (let i = 0; i < WINLEN; i++) re[i] = this.buf[i] * this.win[i];
    for (let i = 1, j = 0; i < NFFT; i++) { let bit = NFFT >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t; } }
    for (let len = 2; len <= NFFT; len <<= 1) {
      const h = len >> 1, st = NFFT / len;
      for (let i = 0; i < NFFT; i += len) for (let k = 0; k < h; k++) {
        const c = cos[k * st], s = sin[k * st], a = i + k, b = a + h, xr = re[b] * c + im[b] * s, xi = im[b] * c - re[b] * s;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
      }
    }
    const out = new Float32Array(BANDS);
    for (let b = 0; b < BANDS; b++) { let e = 0; for (const [k, v] of this.fb[b]) e += v * (re[k] * re[k] + im[k] * im[k]); out[b] = e + 1e-10; }
    return out;
  }
}

const S = 0.015, D = 2, D0 = Math.sqrt(D), LIVE = BANDS * 1e-9;
const out0 = (o) => { o.fill(0, 0, BANDS); o.fill(-1, BANDS); };
export class Level {
  constructor() { this.out = new Float32Array(IN); this.live = false; this.t = 0; }
  push(E) {
    let total = 0;
    for (let b = 0; b < BANDS; b++) total += E[b];
    if (!this.a || (!this.live && total > LIVE)) { // the first sound, or the microphone has just come alive
      this.m = Float64Array.from(E);
      this.a = Float64Array.from(E, Math.log);
      this.v = new Float64Array(BANDS).fill(1);
      this.live = total > LIVE;
      this.t = 0;
    }
    if (total <= LIVE) { out0(this.out); return this.out; } // digital silence (a muted or gating microphone): remember the room as it was
    const g = Math.max(1 / 300, 1 / (this.t++ + 5)), { m, a, v, out } = this;
    for (let b = 0; b < BANDS; b++) {
      m[b] += S * (E[b] - m[b]);
      out[b] = Math.sqrt(E[b] / m[b] + D) - D0; // against its own last second
      const l = Math.log(E[b]);
      a[b] += g * (l - a[b]);
      const e = l - a[b];
      v[b] += g * (e * e - v[b]);
      out[BANDS + b] = e / Math.sqrt(v[b] + 0.25); // against its own last three seconds
    }
    return out;
  }
}
// the same for a whole stretch at once (learning)
export function levelled(E) {
  const T = E.length / BANDS, l = new Level(), out = new Float32Array(T * IN);
  for (let t = 0; t < T; t++) out.set(l.push(E.subarray(t * BANDS, (t + 1) * BANDS)), t * IN);
  return out;
}
