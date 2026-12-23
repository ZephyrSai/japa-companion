// Audio in, events out. Runs inside the AudioWorklet (and in Node for tests).
// Two things listen side by side: a light sound check (is there a voice, how far above the room, is
// sound going missing) and the word listener that counts. mode: 'idle' | 'capture' | 'count'
import { FeatureExtractor, Vad, Conceal, FRAME_SEC } from './dsp.js';
import { Net, BANDS } from './net.js';
import { Resampler, Bands, Level } from './sound.js';
import { Follower } from './follow.js';

const QUALITY_FRAMES = Math.round(2 / FRAME_SEC); // how often the sound-quality report is sent
const ODDS = Math.log(0.5); // surer than not that this is one of the words
const RING = 6000; // two minutes of voice flags, for the gaps between mantras
const median = (a) => { if (!a.length) return null; const b = a.slice().sort((p, q) => p - q); return b[b.length >> 1]; };

export class Engine {
  constructor(sampleRate, emit) {
    this.emit = emit;
    this.fx = new FeatureExtractor(sampleRate);
    this.conceal = new Conceal(sampleRate);
    this.vad = new Vad();
    this.rs = new Resampler(sampleRate);
    this.bands = new Bands();
    this.mode = 'idle';
    this.sens = 'normal';
    this.n = 0;
    this.voice = new Uint8Array(RING);
    this.energy = new Float32Array(RING);
    this.batch = [];
    this.pic = []; // 40-band frames since the last captured frame
    this._resetQuality();
    this._resetLevel();
  }
  setWeights(weights) {
    this.net = new Net(weights);
    this._restart();
  }
  setSensitivity(s) {
    this.sens = s || 'normal';
    this.follow?.setSensitivity(this.sens);
  }
  setMode(mode) {
    if (this.mode === 'capture' && this.batch.length) this._flushBatch();
    if (mode !== 'idle' && mode !== this.mode) this._restart();
    if (mode === 'capture') { this.pic = []; this.word = false; }
    this.mode = mode;
  }
  _restart() {
    this.net?.reset();
    this.level = new Level();
    this.follow = new Follower(this.sens);
    this.t0 = this.n * FRAME_SEC;
    this.lastEnd = this.t0; // end of the last thing counted
    this.lastStart = null; // when the last counted mantra began
    this.pt = null; // the last Pañca-tattva: when it began, and the two above as they were before it
    this.told = -1;
  }
  finish() {
    if (this.mode === 'count' && this.net) this._count(this.follow.finish());
  }
  process(samples) {
    let clip = 0;
    for (let i = 0; i < samples.length; i++) if (samples[i] >= 0.999 || samples[i] <= -0.999) clip++;
    this.q.clip += clip;
    this.q.samples += samples.length;
    const { x, flags } = this.conceal.push(samples);
    if (this.mode !== 'idle') this.bands.push(this.rs.push(x), (E) => this._hear(E));
    this.fx.push(x, (fr) => this._frame(fr), flags);
  }

  _hear(E) {
    if (this.mode === 'capture') this.pic.push(E);
    if (!this.net) return;
    const lp = this.net.step(this.level.push(E));
    if (!lp) return;
    if (this.mode === 'capture') { if (lp[1] > ODDS || lp[2] > ODDS || lp[3] > ODDS || lp[5] > ODDS) this.word = true; return; }
    this._count(this.follow.push(lp));
    const pt = this.follow.panca();
    if (!pt) return;
    pt.gap = this._since(pt.start);
    pt.start += this.t0; pt.end += this.t0;
    this.pt = { start: pt.start, lastEnd: this.lastEnd, lastStart: this.lastStart };
    this.lastEnd = Math.max(this.lastEnd, pt.end);
    this.lastStart = null;
    this.emit({ type: 'mantras', recs: [pt] });
  }
  // What went by uncounted since the last count, up to a moment: how long, how long since that mantra
  // began, and the moments at which words of the mantra were heard.
  _since(end, { lastEnd, lastStart } = this) {
    const a = lastEnd - this.t0;
    return { sec: end - a, span: lastStart == null ? null : end + this.t0 - lastStart, words: this.follow.heardIn(a, end) };
  }
  _voiced(a, b) {
    let n = 0, e = 0;
    for (let i = Math.max(0, this.n - RING, Math.round(a / FRAME_SEC)), z = Math.min(this.n, Math.round(b / FRAME_SEC)); i < z; i++) if (this.voice[i % RING]) { n++; e += this.energy[i % RING]; }
    return { sec: n * FRAME_SEC, level: n ? e / n : null };
  }
  _count(recs) {
    if (!recs) return;
    for (const r of recs) {
      Object.assign(r, this.follow.judge(r));
      // A mantra can become sure only after the Pañca-tattva that followed it. Its place is before that one:
      // rest is what lies between the two, so that the stretch told with the Pañca-tattva can be judged again.
      const late = this.pt && r.start + this.t0 < this.pt.start ? this.pt : null;
      r.gap = this._since(r.start, late || this);
      r.start += this.t0; r.end += this.t0;
      const v = this._voiced(r.start, r.end);
      r.voicedFrames = Math.round(v.sec / FRAME_SEC); r.level = v.level;
      if (late) {
        late.lastEnd = r.end; late.lastStart = r.start;
        r.rest = this._since(late.start - this.t0, late);
        this.lastEnd = Math.max(this.lastEnd, r.end);
      } else { this.lastEnd = r.end; this.lastStart = r.start; }
    }
    this.emit({ type: 'mantras', recs });
  }

  _resetQuality() { this.q = { frames: 0, samples: 0, clip: 0, snr: [], e: [], noiseDb: null }; }
  _resetLevel() { this.lv = { e: -120, lo: 120, snr: 0, voiced: 0, n: 0 }; }
  // Every 2 s: how well the microphone is hearing. Lost = sound that never arrived (breaking up);
  // gated = the microphone sent pure silence for a while; snr = voice above background, in dB.
  _quality(fr) {
    const q = this.q, c = this.conceal.take(), n = Math.max(1, q.samples);
    this.emit({
      type: 'quality', t: fr.t, sec: q.frames * FRAME_SEC,
      lost: (100 * c.lost) / n, gated: (100 * c.gated) / n, clip: (100 * q.clip) / n,
      voicedSec: q.snr.length * FRAME_SEC, snr: median(q.snr), speechDb: median(q.e), noiseDb: q.noiseDb,
    });
    this._resetQuality();
  }
  _frame(fr) {
    const lost = fr.lost > 0.5; // mostly filled-in sound: nothing to hear
    const voiced = !lost && this.vad.update(fr.snr, fr.pv), q = this.q;
    this.voice[this.n % RING] = voiced ? 1 : 0;
    this.energy[this.n % RING] = fr.e;
    this.n++;
    if (voiced) { q.snr.push(fr.snr); q.e.push(fr.e); }
    if (!fr.lost) q.noiseDb = fr.noiseDb;
    if (++q.frames >= QUALITY_FRAMES) this._quality(fr);
    const L = this.lv;
    L.e = Math.max(L.e, fr.e);
    L.lo = Math.min(L.lo, fr.e);
    L.snr = Math.max(L.snr, fr.snr);
    L.voiced += voiced ? 1 : 0;
    if (++L.n >= 5) {
      const msg = { type: 'level', t: fr.t, e: L.e, lo: L.lo, snr: L.snr, voiced: L.voiced > 0 };
      if (this.mode === 'count' && this.net) {
        msg.progress = this.follow.progress();
        const word = this.follow.heard[this.follow.heard.length - 1] ?? 0;
        if (word !== this.told) { this.told = word; msg.open = this._since(word); } // up to the last word heard
      }
      this.emit(msg);
      this._resetLevel();
    }
    if (this.mode === 'capture') {
      const E = new Float32Array(this.pic.length * BANDS);
      this.pic.forEach((p, i) => E.set(p, i * BANDS));
      this.pic = [];
      this.batch.push({ t: fr.t, voiced, bg: fr.bg, word: this.word, E });
      this.word = false;
      if (this.batch.length >= 10) this._flushBatch();
    }
  }
  _flushBatch() {
    this.emit({ type: 'frames', frames: this.batch });
    this.batch = [];
  }
}
