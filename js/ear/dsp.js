// Feature extraction shared by the AudioWorklet, the main thread and the Node test harness.
// Produces 50 frames/s: 12 cepstra (noise-subtracted log-mel) + 12 deltas, frame energy and SNR.

export const FRAME_SEC = 0.02;
export const NCEPS = 12;
export const DIMS = NCEPS * 2;
// Background (noise) tracking, per band: the quietest moment of the last NOISE_SUBS half-seconds
// that held no voice, raised by NOISE_BIAS (the quietest moment of steady noise sits below its
// average). A half-second holds a voice when at least SPEECH_FRAC of its frames have a pitch
// (VOICED_PV); it only counts as background once a whole second has passed without one. So chanting
// that goes on for minutes, however softly, never becomes "background", while a fan that starts
// still does. A background that turns out at least JUMP_DB louder (a fan switched on) replaces the
// old one at once. What is heard in the first BG_STARTUP_SEC is only a guess (some microphones start
// with a moment of near-silence): the first voice-free second after it replaces it, and only then is
// the background "known" (setup waits for that before it listens for a mantra). If a voice never
// stops for BG_WAIT_SEC after the start-up, the best guess so far is taken as known.
const NOISE_SUB_SEC = 0.5, NOISE_SUBS = 10, NOISE_BIAS = 1.5, SPEECH_FRAC = 0.25, JUMP_DB = 10;
const BG_STARTUP_SEC = 1.5, BG_WAIT_SEC = 4;
export const VOICED_PV = 0.45;
// Spectral subtraction leaves each band at least SS_FLOOR of the background: where the voice is close
// to the background the band then sits still instead of flickering with the noise. Measured (test
// voices, simulated microphones and a real soft voice): 0.05 let a soft voice drown in the flicker,
// 0.3 and up began to blur the voice itself; 0.15 was best overall.
const SS_FLOOR = 0.15;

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

// Lost-sound repair. A working microphone never delivers exact digital silence, so a run of exact
// zeros is sound that the browser or a Bluetooth link failed to deliver. Short holes are filled by
// repeating the last 10 ms with a cross-fade (what phones do in calls), so a 7 ms hole doesn't
// become a click that changes how the whole frame sounds. Samples that were filled are flagged, so
// the noise tracker ignores them. Lost time is counted for the "sound is breaking up" warning;
// runs longer than GATE_SEC are a muted or gated microphone, not breaking up, and stay silent. So are
// runs that follow near-silence (the last 10 ms below QUIET_DBFS): some earbuds mute themselves
// between words, which loses nothing.
const MIN_RUN_SEC = 0.0005, FILL_SEC = 0.06, GATE_SEC = 0.3, REPEAT_SEC = 0.01, STARTUP_SEC = 2, QUIET_DBFS = -80;
export class Conceal {
  constructor(sr) {
    this.minRun = Math.max(8, Math.round(sr * MIN_RUN_SEC));
    this.maxFill = Math.round(sr * FILL_SEC);
    this.gate = Math.round(sr * GATE_SEC);
    this.L = Math.round(sr * REPEAT_SEC);
    this.hist = new Float32Array(this.L); // last L delivered (or filled) samples
    this.hpos = 0;
    this.hE = 0; // energy of the last L samples
    this.quietE = this.L * 10 ** (QUIET_DBFS / 10);
    this.started = false; // zeros before the first sound are just the microphone starting
    this.startup = Math.round(sr * STARTUP_SEC); // holes this early are the microphone starting too
    this.seen = 0;
    this.gating = false; // inside a long silence
    this.held = 0; // zeros seen at the end of the last chunk, not yet released
    this.lost = 0; // samples lost in short runs (breaking up), since last read
    this.gated = 0; // samples in long runs (silent microphone), since last read
    this.out = new Float32Array(0);
    this.flags = new Uint8Array(0);
  }
  _keep(v) {
    const old = this.hist[this.hpos];
    this.hE = Math.max(0, this.hE + v * v - old * old);
    this.hist[this.hpos] = v;
    this.hpos = this.hpos + 1 === this.L ? 0 : this.hpos + 1;
  }
  // Returns { x, flags } to feed on; may hold back trailing zeros until the run's end is known.
  push(chunk) {
    const need = this.held + chunk.length;
    if (this.out.length < need) { this.out = new Float32Array(need * 2); this.flags = new Uint8Array(need * 2); }
    const x = this.out, fl = this.flags, L = this.L;
    let n = 0;
    const fill = (run) => { // fading copy of the last 10 ms, then silence; all flagged
      const fade = Math.min(run, this.maxFill), xf = Math.min(48, L >> 2), base = this.hpos;
      for (let i = 0; i < run; i++) {
        let v = 0;
        if (i < fade) { v = this.hist[(base + (i % L)) % L] * (1 - i / fade); if (i < xf) v *= i / xf; }
        x[n] = v; fl[n++] = 1;
      }
    };
    const zeros = (run, flag) => { for (let i = 0; i < run; i++) { x[n] = 0; fl[n++] = flag; } };
    let run = this.held;
    this.held = 0;
    for (let i = 0; i < chunk.length; i++) {
      const v = chunk[i];
      const starting = !this.started || ++this.seen < this.startup;
      if (v === 0) {
        if (this.gating) { x[n] = 0; fl[n++] = 1; this.gated++; continue; }
        if (++run >= this.gate) { // a silent microphone, not a hole
          if (starting) zeros(run, 1);
          else { if (this.hE > this.quietE) fill(run); else zeros(run, 1); this.gated += run; this.gating = true; }
          run = 0;
        }
        continue;
      }
      if (run) {
        if (starting || this.hE <= this.quietE) zeros(run, 1); // starting up, or muting itself in a pause: keep it out of the noise estimate
        else if (run < this.minRun) { zeros(run, 0); for (let k = 0; k < run; k++) this._keep(0); } // ordinary quiet samples
        else { fill(run); this.lost += run; } // a hole: sound that never arrived
        run = 0;
      }
      this.gating = false;
      this.started = true;
      x[n] = v; fl[n++] = 0; this._keep(v);
    }
    this.held = run; // may be the start of a hole: decide when it ends
    return { x: x.subarray(0, n), flags: fl.subarray(0, n) };
  }
  // lost and gated sample counts since the last call
  take() { const r = { lost: this.lost, gated: this.gated }; this.lost = this.gated = 0; return r; }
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
    this.lostRing = new Uint8Array(n); // 1 where the sample was filled in by Conceal
    this.lostInWin = 0;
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
    // background tracking (see NOISE_SUB_SEC): this half-second's minimum, and a ring of the last
    // NOISE_SUBS voice-free half-seconds' minima
    this.subLen = Math.round(NOISE_SUB_SEC / FRAME_SEC);
    this.subs = NOISE_SUBS;
    this.subMin = new Float64Array(nb).fill(Infinity);
    this.subRing = new Float64Array(nb * this.subs).fill(Infinity);
    this.ringMin = new Float64Array(nb).fill(Infinity);
    this.subPos = 0;
    this.subCount = 0;
    this.subVoiced = 0;
    this.prevSpeech = false;
    this.admitted = 0;
    this.bgKnown = false;
    this.blocks = 0; // half-seconds so far
    this.waited = 0; // half-seconds with a voice since the start-up, while the background is unknown
    this.voicing = new Voicing(sampleRate);
    this.vAcc = 0;
    this.vK = 0;
    this.hist = [new Float32Array(NCEPS), new Float32Array(NCEPS)]; // c[t-1], c[t-2]
    this.floor = 1e-9;
  }

  // Feed mono samples; calls onFrame(frame) for every completed 20 ms hop. `flags` (optional) marks
  // samples that were filled in for lost sound.
  push(chunk, onFrame, flags = null) {
    const n = this.N;
    for (let i = 0; i < chunk.length; i++) {
      const x = chunk[i];
      this.vAcc += x;
      if (++this.vK === this.voicing.D) { this.voicing.add(this.vAcc / this.vK); this.vAcc = 0; this.vK = 0; }
      const y = x - 0.97 * this.prevSample;
      this.prevSample = x;
      this.ring[this.ringPos] = y;
      const lf = flags ? flags[i] : 0;
      this.lostInWin += lf - this.lostRing[this.ringPos];
      this.lostRing[this.ringPos] = lf;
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
    const lost = this.lostInWin / n; // share of this window that was filled in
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
      if (!lost) { // filled-in sound says nothing about the room's noise
        const s = (this.smooth[b] = this.noiseInit ? 0.7 * this.smooth[b] + 0.3 * e : e);
        if (s < this.subMin[b]) this.subMin[b] = s;
        this.noise[b] = NOISE_BIAS * Math.min(this.subMin[b], this.ringMin[b]); // never above the quietest sound now
      }
      total += e;
      noiseTotal += this.noise[b];
    }
    const pv = this.voicing.score();
    if (!lost) {
      this.noiseInit = true;
      if (pv > VOICED_PV) this.subVoiced++;
      if (++this.subCount === this.subLen) this._rotate();
    }
    // spectral subtraction, floored at a fraction of the noise so silent bands are constant
    const logm = new Float64Array(this.nb);
    for (let b = 0; b < this.nb; b++) {
      const clean = Math.max(this.mel[b] - this.noise[b], SS_FLOOR * this.noise[b]) + this.floor;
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
    const snrDb = noiseTotal > 0 ? 10 * Math.log10(total / noiseTotal) : 0; // no background known yet: no voice either
    return { t: this.sampleCount / this.sr, f, e: energyDb, snr: snrDb, noiseDb: 10 * Math.log10(noiseTotal), lost, pv, bg: this.bgKnown };
  }
}

// End of a half-second. Voice-free after a voice-free one (or the very first): its minimum joins the
// background ring and the oldest leaves. Held a voice: the background stays as it was, except that
// before anything was admitted the quietest sound so far is the best guess there is.
FeatureExtractor.prototype._rotate = function () {
  const nb = this.nb, U = this.subs, sub = this.subMin;
  const speech = this.subVoiced >= SPEECH_FRAC * this.subLen;
  const startup = ++this.blocks * NOISE_SUB_SEC <= BG_STARTUP_SEC;
  const admit = (entry, fresh) => {
    if (fresh) { this.subRing.fill(Infinity); this.subPos = 0; }
    this.subRing.set(entry, this.subPos * nb);
    this.subPos = (this.subPos + 1) % U;
    this.admitted++;
    for (let b = 0; b < nb; b++) {
      let m = Infinity;
      for (let u = 0; u < U; u++) m = Math.min(m, this.subRing[u * nb + b]);
      this.ringMin[b] = m;
    }
  };
  if (!speech && (!this.admitted || !this.prevSpeech)) {
    let louder = 0;
    for (let b = 0; b < nb; b++) if (sub[b] > this.ringMin[b] * 10 ** (JUMP_DB / 10)) louder++;
    const first = !startup && !this.bgKnown; // the first real look at the room replaces the start-up guess
    admit(sub, first || louder >= 0.6 * nb);
    if (!startup) this.bgKnown = true;
  } else if (!this.admitted) {
    for (let b = 0; b < nb; b++) this.ringMin[b] = Math.min(this.ringMin[b], sub[b]); // a guess: the quietest so far
  }
  if (!startup && !this.bgKnown && speech && ++this.waited * NOISE_SUB_SEC >= BG_WAIT_SEC) {
    if (!this.admitted) admit(Float64Array.from(this.ringMin), false);
    this.bgKnown = true;
  }
  this.prevSpeech = speech;
  sub.fill(Infinity);
  this.subCount = 0;
  this.subVoiced = 0;
};

// Pitch detector, kept lean: the sound box-filtered down to about 4 kHz, then the normalised
// autocorrelation of the last 40 ms over pitch periods for 70–400 Hz. A pitch is a peak that rises
// out of a dip at a shorter period, so low rumble (whose correlation only falls) doesn't count.
// Returns 0–1: steady noise stays near 0.2, a voice 0.5–0.95.
export class Voicing {
  constructor(sr) {
    this.D = Math.max(1, Math.round(sr / 4000));
    const fs = sr / this.D;
    this.W = Math.round(0.04 * fs);
    this.lo = Math.floor(fs / 400);
    this.hi = Math.ceil(fs / 70);
    this.len = this.W + this.hi + 1;
    this.ring = new Float32Array(this.len);
    this.pos = 0;
    this.buf = new Float32Array(this.len);
  }
  add(v) { this.ring[this.pos] = v; this.pos = this.pos + 1 === this.len ? 0 : this.pos + 1; }
  score() {
    const n = this.len, b = this.buf, W = this.W;
    let mean = 0;
    for (let i = 0, p = this.pos; i < n; i++, p = p + 1 === n ? 0 : p + 1) { b[i] = this.ring[p]; mean += b[i]; }
    mean /= n;
    for (let i = 0; i < n; i++) b[i] -= mean;
    let e0 = 0;
    for (let k = 0; k < W; k++) e0 += b[k] * b[k];
    if (e0 <= 1e-14) return 0;
    let best = 0, low = 1, p1 = -2, p2 = -2;
    for (let L = this.lo - 1; L <= this.hi + 1; L++) {
      let c = 0, e1 = 0;
      for (let k = 0; k < W; k++) { const q = b[k + L]; c += b[k] * q; e1 += q * q; }
      const r = c / Math.sqrt(e0 * e1 + 1e-20);
      if (p1 > p2 && p1 >= r && L - 1 >= this.lo && p1 - low >= 0.2 && p1 > best) best = p1;
      low = Math.min(low, r);
      p2 = p1;
      p1 = r;
    }
    return best;
  }
}

// Voice activity from SNR against the tracked noise floor, adaptive margin and hangover. A frame with
// a voice's pitch only needs to be PITCH_SNR above the background: a soft or distant voice is still
// a voice, and steady noise has no pitch.
const PITCH_SNR = 3;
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
  update(snr, pv = 0) {
    const m = this.margin;
    if (snr > m || (pv > VOICED_PV && snr > PITCH_SNR)) {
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
