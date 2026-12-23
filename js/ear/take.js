// One setup "take": starts when chanting is heard, ends after a pause. Shared by the voice setup
// screen and tools/learn.mjs, so recordings are split exactly as the app splits them.
//
// "Heard" means the word listener recognised a word, or the simpler loudness check is sure there is a
// voice. Loudness alone missed a soft voice for the first 6-9 seconds (measured), the words did not.
import { FRAME_SEC } from './dsp.js';

const PRE = Math.round(1 / FRAME_SEC); // keep a second from before the first word: the start of it, and the room
const WORD_HOLD = 0.4; // a word heard counts as this much voice

export const TAKE_CFG = (kind, pause = 2) =>
  kind === 'natural' ? { minVoiced: 3, endSilence: pause + 0.5 } : { minVoiced: 1.2, endSilence: pause };

export class Take {
  constructor({ minVoiced = 1.2, endSilence = 2.0, maxSec = 90 }) {
    Object.assign(this, { minVoiced, endSilence, maxSec });
    this.reset();
  }
  reset() {
    this.pre = [];
    this.frames = [];
    this.started = false;
    this.voiced = 0;
    this.silent = 0;
    this.wordless = 0;
    this.words = 0;
    this.hold = 0;
  }
  push(fr) {
    if (fr.word) { this.hold = WORD_HOLD; this.wordless = 0; this.words++; } else { this.hold = Math.max(0, this.hold - FRAME_SEC); this.wordless += FRAME_SEC; }
    const heard = this.hold > 0 || (fr.bg !== false && fr.voiced);
    if (!this.started) {
      this.pre.push(fr);
      if (this.pre.length > PRE) this.pre.shift();
      if (!heard) return 'waiting';
      this.started = true;
      this.frames = this.pre.slice();
      this.t0 = fr.t;
      return 'speaking';
    }
    this.frames.push(fr);
    if (heard) { this.voiced += FRAME_SEC; this.silent = 0; } else this.silent += FRAME_SEC;
    // a fan or traffic can sound like a voice to the loudness check: then go by the words alone
    if (this.silent >= this.endSilence || (this.words >= 2 && this.wordless >= this.endSilence + 1.5)) {
      if (this.voiced >= this.minVoiced) return 'done';
      this.reset(); // just a cough or a word: keep waiting
      return 'waiting';
    }
    return fr.t - this.t0 > this.maxSec ? 'done' : 'speaking';
  }
  // the take as one 40-band picture (no audio is kept)
  picture() {
    const out = new Float32Array(this.frames.reduce((a, f) => a + f.E.length, 0));
    let o = 0;
    for (const f of this.frames) { out.set(f.E, o); o += f.E.length; }
    return out;
  }
}
