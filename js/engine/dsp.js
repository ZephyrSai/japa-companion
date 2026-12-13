// Feature extraction shared by the AudioWorklet, the main thread and the Node test harness.
// Produces 50 frames/s: 12 cepstra (noise-subtracted log-mel) + 12 deltas, frame energy and SNR.

export const FRAME_SEC = 0.02;
export const NCEPS = 12;
export const DIMS = NCEPS * 2;

export class FFT {
  constructor(n) {
    this.n = n;
    this.rev = new Uint32Array(n);
    const bits = Math.round(Math.log2(n));
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.rev[i] = r;
    }
    this.cos = new Float64Array(n / 2);
    this.sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / n);
      this.sin[i] = -Math.sin((2 * Math.PI * i) / n);
    }
  }
  // in-place complex FFT
  transform(re, im) {
    const n = this.n, rev = this.rev;
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = 0, k = 0; j < half; j++, k += step) {
          const a = i + j, b = a + half;
          const tr = re[b] * this.cos[k] - im[b] * this.sin[k];
          const ti = re[b] * this.sin[k] + im[b] * this.cos[k];
          re[b] = re[a] - tr; im[b] = im[a] - ti;
          re[a] += tr; im[a] += ti;
        }
      }
    }
  }
}

const hzToMel = (f) => 2595 * Math.log10(1 + f / 700);
const melToHz = (m) => 700 * (10 ** (m / 2595) - 1);

export class FeatureExtractor {
  constructor(sampleRate, opts = {}) {
    this.sr = sampleRate;
    this.hop = Math.round(sampleRate * FRAME_SEC);
    // window: power of two nearest to 25 ms
    const target = sampleRate * 0.025;
    let n = 256;
    while (n < target) n <<= 1;
    if (n - target > target - n / 2) n >>= 1;
    this.N = n;
    this.fft = new FFT(n);
    this.re = new Float64Array(n);
    this.im = new Float64Array(n);
    this.win = new Float64Array(n);
    for (let i = 0; i < n; i++) this.win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
    this.ring = new Float32Array(n);
    this.ringPos = 0;
    this.sinceHop = 0;
    this.filled = 0;
    this.prevSample = 0;
    this.sampleCount = 0;

    const nb = opts.melBands || 26;
    const fmin = opts.fmin || 80;
    const fmax = Math.min(opts.fmax || 5500, sampleRate / 2 - 50);
    this.nb = nb;
    const mlo = hzToMel(fmin), mhi = hzToMel(fmax);
    const pts = [];
    for (let i = 0; i < nb + 2; i++) pts.push(melToHz(mlo + ((mhi - mlo) * i) / (nb + 1)));
    const binHz = sampleRate / n;
    this.bands = [];
    for (let b = 0; b < nb; b++) {
      const lo = pts[b], mid = pts[b + 1], hi = pts[b + 2];
      const k0 = Math.max(1, Math.floor(lo / binHz)), k1 = Math.min(n / 2, Math.ceil(hi / binHz));
      const w = [];
      for (let k = k0; k <= k1; k++) {
        const f = k * binHz;
        let v = 0;
        if (f > lo && f <= mid) v = (f - lo) / (mid - lo);
        else if (f > mid && f < hi) v = (hi - f) / (hi - mid);
        w.push(v);
      }
      this.bands.push({ k0, w: Float64Array.from(w) });
    }
    // DCT-II rows 1..NCEPS
    this.dct = [];
    for (let c = 1; c <= NCEPS; c++) {
      const row = new Float64Array(nb);
      for (let b = 0; b < nb; b++) row[b] = Math.cos((Math.PI * c * (b + 0.5)) / nb) * Math.sqrt(2 / nb);
      this.dct.push(row);
    }
    this.mel = new Float64Array(nb);
    this.smooth = new Float64Array(nb);
    this.noise = new Float64Array(nb);
    this.noiseInit = false;
    this.hist = [new Float32Array(NCEPS), new Float32Array(NCEPS)]; // c[t-1], c[t-2]
    this.floor = 1e-9;
  }

  // Feed mono samples; calls onFrame(frame) for every completed 20 ms hop.
  push(chunk, onFrame) {
    const n = this.N;
    for (let i = 0; i < chunk.length; i++) {
      const x = chunk[i];
      const y = x - 0.97 * this.prevSample;
      this.prevSample = x;
      this.ring[this.ringPos] = y;
      this.ringPos = (this.ringPos + 1) % n;
      this.sampleCount++;
      if (this.filled < n) this.filled++;
      if (++this.sinceHop >= this.hop) {
        this.sinceHop = 0;
        if (this.filled >= n) onFrame(this._frame());
      }
    }
  }

  _frame() {
    const n = this.N, re = this.re, im = this.im;
    let p = this.ringPos;
    for (let i = 0; i < n; i++) {
      re[i] = this.ring[p] * this.win[i];
      im[i] = 0;
      p = p + 1 === n ? 0 : p + 1;
    }
    this.fft.transform(re, im);
    let total = 0, noiseTotal = 0;
    for (let b = 0; b < this.nb; b++) {
      const { k0, w } = this.bands[b];
      let e = 0;
      for (let j = 0; j < w.length; j++) {
        const k = k0 + j;
        e += w[j] * (re[k] * re[k] + im[k] * im[k]);
      }
      e = e / n + this.floor;
      this.mel[b] = e;
      // minimum-statistics noise tracking on a lightly smoothed band power
      const s = (this.smooth[b] = this.noiseInit ? 0.7 * this.smooth[b] + 0.3 * e : e);
      if (!this.noiseInit) this.noise[b] = s;
      else if (s < this.noise[b]) this.noise[b] = s;
      else this.noise[b] *= s < 3 * this.noise[b] ? 1.02 : 1.002;
      total += e;
      noiseTotal += this.noise[b];
    }
    this.noiseInit = true;
    // spectral subtraction, floored at a fraction of the noise so silent bands are constant
    const logm = new Float64Array(this.nb);
    for (let b = 0; b < this.nb; b++) {
      const clean = Math.max(this.mel[b] - this.noise[b], 0.05 * this.noise[b]) + this.floor;
      logm[b] = Math.log(clean);
    }
    const f = new Float32Array(DIMS);
    const c2 = this.hist[1];
    for (let c = 0; c < NCEPS; c++) {
      const row = this.dct[c];
      let v = 0;
      for (let b = 0; b < this.nb; b++) v += row[b] * logm[b];
      f[c] = v;
      f[NCEPS + c] = (v - c2[c]) * 0.5;
    }
    // shift history
    const old = this.hist[1];
    this.hist[1] = this.hist[0];
    old.set(f.subarray(0, NCEPS));
    this.hist[0] = old;
    const energyDb = 10 * Math.log10(total);
    const snrDb = 10 * Math.log10(total / noiseTotal);
    return { t: this.sampleCount / this.sr, f, e: energyDb, snr: snrDb };
  }
}

// Voice activity from SNR against the tracked noise floor, adaptive margin and hangover.
export class Vad {
  constructor(opts = {}) {
    this.onsetFrames = opts.onset ?? 2;
    this.hangFrames = opts.hangover ?? 7;
    this.minMargin = opts.minMargin ?? 5;
    this.maxMargin = opts.maxMargin ?? 12;
    this.speechSnr = opts.speechSnr ?? 20;
    this.above = 0;
    this.hang = 0;
    this.active = false;
  }
  get margin() {
    return Math.min(this.maxMargin, Math.max(this.minMargin, 0.35 * this.speechSnr));
  }
  update(snr) {
    const m = this.margin;
    if (snr > m) {
      this.above++;
      if (this.above >= this.onsetFrames) {
        this.active = true;
        this.hang = this.hangFrames;
      }
      if (this.active) this.speechSnr += 0.01 * (Math.min(snr, 45) - this.speechSnr);
    } else {
      this.above = 0;
      if (this.active && --this.hang <= 0) this.active = false;
    }
    return this.active;
  }
}

// Syllable nuclei: prominent peaks in the (voiced-only) frame energy contour.
export function countPeaks(e, prom = 2.5) {
  const n = e.length;
  if (n < 5) return 0;
  const sm = new Float64Array(n);
  for (let i = 0; i < n; i++) sm[i] = (e[Math.max(0, i - 1)] + e[i] + e[Math.min(n - 1, i + 1)]) / 3;
  let count = 0, last = -10;
  for (let i = 2; i < n - 2; i++) {
    const v = sm[i];
    if (v < sm[i - 1] || v < sm[i - 2] || v <= sm[i + 1] || v <= sm[i + 2]) continue;
    let lmin = v, rmin = v;
    for (let k = Math.max(0, i - 10); k < i; k++) lmin = Math.min(lmin, sm[k]);
    for (let k = i + 1; k <= Math.min(n - 1, i + 10); k++) rmin = Math.min(rmin, sm[k]);
    if (v - Math.max(lmin, rmin) >= prom && i - last >= 4) { count++; last = i; }
  }
  return count;
}
