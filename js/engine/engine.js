// Glue shared by the AudioWorklet and the Node test harness.
import { FeatureExtractor, Vad, FRAME_SEC, DIMS, countPeaks } from './dsp.js';
import { MantraDecoder, Normalizer, decoderConfig } from './decoder.js';

const FLUSH_FRAMES = Math.round(0.45 / FRAME_SEC); // pause after which a finished mantra is counted

// Turns a stream of frames (with voiced flags) into committed mantra records.
export class Counter {
  constructor(profile, sensitivity = 'normal', cfgOverride = null) {
    this.profile = profile;
    this.cfg = cfgOverride || decoderConfig(profile, sensitivity);
    this.norm = new Normalizer(profile);
    this.dec = new MantraDecoder(profile, this.cfg);
    this.silent = 0;
    this.voicedSinceFlush = false;
    this.peak = profile.snrDb || 25; // upper envelope of speech SNR: how quiet is the room?
    this.ringT = new Float64Array(4096); // recent decoded frames (time, energy) for the syllable check
    this.ringE = new Float32Array(4096);
    this.ringX = new Float32Array(4096 * DIMS); // the same frames, normalised, for clarity scoring
    this.ringN = 0;
    this.nv = 0;
    this._updateRoom();
  }
  _updateRoom() {
    const c = this.cfg;
    const q = Math.min(1, Math.max(0, (this.peak - c.redSnrLo) / (c.redSnrHi - c.redSnrLo)));
    this.dec.redPen = c.pRed * q;
    this.quiet = q;
  }
  // voiced: speech incl. hangover (drives pause detection); strong: clearly above the noise (fed to the decoder)
  push(fr, voiced, strong = voiced) {
    if (voiced) {
      this.silent = 0;
      this.voicedSinceFlush = true;
      this.peak += (fr.snr > this.peak ? 0.05 : 0.004) * (Math.min(fr.snr, 50) - this.peak);
      if (++this.nv % 25 === 0) this._updateRoom();
      if (!strong) return null;
      const x = this.norm.apply(fr.f);
      const i = this.ringN++ & 4095;
      this.ringT[i] = fr.t;
      this.ringE[i] = fr.e;
      this.ringX.set(x, i * DIMS);
      return this._check(this.dec.step(x, fr.t, fr.e));
    }
    this.silent++;
    if (this.silent === FLUSH_FRAMES && this.voicedSinceFlush) {
      this.voicedSinceFlush = false;
      return this._check(this.dec.flush());
    }
    return null;
  }
  // Syllable check: a counted maha-mantra should have roughly as many syllables as the
  // template it matched (fast chanting keeps all 32; half a mantra has 16).
  _check(recs) {
    if (!recs || !recs.length) return recs;
    const minR = this.cfg.minSylRatio;
    return recs.filter((r) => {
      const ref = this.profile.sylRef;
      const e = [], idx = [];
      const n = Math.min(this.ringN, 4096);
      for (let j = this.ringN - n; j < this.ringN; j++) {
        const t = this.ringT[j & 4095];
        if (t >= r.start - 1e-6 && t <= r.end + 1e-6) { e.push(this.ringE[j & 4095]); idx.push(j & 4095); }
      }
      if (ref) {
        r.syl = countPeaks(e);
        r.sylRatio = r.syl / ref;
        // weak syllables vanish in a noisy room, so be gentler there
        if (r.cls === 'mm' && r.sylRatio < minR * (0.75 + 0.25 * this.quiet)) { this.rejected = (this.rejected || 0) + 1; return false; }
      }
      // hand the frames over so clarity can be scored off the audio thread
      r.nx = idx.length;
      r.x = new Float32Array(idx.length * DIMS);
      idx.forEach((k, q) => r.x.set(this.ringX.subarray(k * DIMS, k * DIMS + DIMS), q * DIMS));
      return true;
    });
  }
  progress() {
    return this.silent > FLUSH_FRAMES ? { inMantra: false, pos: 0, line: -1, paused: true } : this.dec.progress();
  }
  finish() {
    return this._check(this.dec.finish());
  }
}

// Replays captured frames through a Counter (used by calibration and tests).
export function countFrames(profile, frames, sensitivity = 'normal', cfgOverride = null) {
  const c = new Counter(profile, sensitivity, cfgOverride);
  const recs = [];
  for (const fr of frames) {
    const r = c.push(fr, fr.voiced, fr.strong ?? fr.voiced);
    if (r) recs.push(...r);
  }
  recs.push(...c.finish());
  return recs;
}

// Audio in, events out. mode: 'idle' | 'capture' | 'count'
export class Engine {
  constructor(sampleRate, emit) {
    this.emit = emit;
    this.fx = new FeatureExtractor(sampleRate);
    this.vad = new Vad();
    this.mode = 'idle';
    this.counter = null;
    this.muteUntil = 0;
    this.n = 0;
    this.batch = [];
    this.levelAcc = { e: -120, snr: 0, voiced: 0, n: 0 };
  }
  setProfile(profile, sensitivity) {
    this.profile = profile;
    this.sensitivity = sensitivity || 'normal';
    this.vad.speechSnr = profile.snrDb || this.vad.speechSnr;
    this.counter = new Counter(profile, this.sensitivity);
  }
  setSensitivity(s) {
    if (!this.profile) return;
    this.sensitivity = s;
    this.counter.cfg = this.counter.dec.cfg = decoderConfig(this.profile, s);
  }
  setMode(mode) {
    if (this.mode === 'capture' && this.batch.length) this._flushBatch();
    this.mode = mode;
  }
  mute(seconds) {
    this.muteUntil = this.fx.sampleCount / this.fx.sr + seconds;
  }
  finish() {
    if (!this.counter) return;
    const recs = this.counter.finish();
    if (recs.length) this.emit({ type: 'mantras', recs });
  }
  process(samples) {
    this.fx.push(samples, (fr) => this._frame(fr));
  }
  _frame(fr) {
    const muted = fr.t < this.muteUntil;
    const voiced = this.vad.update(fr.snr) && !muted;
    const strong = voiced; // all voiced frames feed the decoder (SNR gating hurt noisy rooms)
    this.n++;
    const L = this.levelAcc;
    L.e = Math.max(L.e, fr.e);
    L.snr = Math.max(L.snr, fr.snr);
    L.voiced += voiced ? 1 : 0;
    L.n++;
    if (L.n >= 5) {
      const msg = { type: 'level', t: fr.t, e: L.e, snr: L.snr, voiced: L.voiced > 0, margin: this.vad.margin };
      if (this.mode === 'count' && this.counter) msg.progress = this.counter.progress();
      this.emit(msg);
      this.levelAcc = { e: -120, snr: 0, voiced: 0, n: 0 };
    }
    if (this.mode === 'capture') {
      this.batch.push({ t: fr.t, f: fr.f, e: fr.e, snr: fr.snr, voiced, strong });
      if (this.batch.length >= 10) this._flushBatch();
    } else if (this.mode === 'count' && this.counter && !muted) {
      const recs = this.counter.push(fr, voiced, strong);
      if (recs && recs.length) this.emit({ type: 'mantras', recs });
    }
  }
  _flushBatch() {
    this.emit({ type: 'frames', frames: this.batch });
    this.batch = [];
  }
}
