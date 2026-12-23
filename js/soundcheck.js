// Plain-language sound check. The engine reports every 2 s how well it hears (engine.js _quality);
// this looks at the last ~10 s and names one problem, if any, with what to do about it.
// Levels are from tools/eval.mjs --quality: normal chanting gives a voice 12–14 dB above the
// background; counting starts to miss below about 5 dB. Short holes in the sound are repaired up to
// a few per cent, but the person should still know the microphone is breaking up.

const WINDOW = 5; // reports (≈ 10 s)
const LOST_PCT = 2; // sound that never arrived
const SILENT_PCT = 80; // pure digital silence: a muted or disconnected microphone
const CLIP_PCT = 1; // too loud
const UNCLEAR_SNR = 5; // dB of voice above the background
const CLOCK_SLOW = 0.95; // audio running slower than the clock: sound is being dropped

// Bluetooth headsets switch to call quality when their microphone is used, and often drop sound.
const BLUETOOTH = /bluetooth|airpods|buds|hands-?free|\bhfp\b|headset/i;
export const isBluetooth = (label) => BLUETOOTH.test(label || '');

const median = (a) => { if (!a.length) return null; const b = a.slice().sort((p, q) => p - q); return b[b.length >> 1]; };

export class SoundCheck {
  constructor() { this.reset(); }
  reset() { this.win = []; this.clock = null; this.seen = new Set(); }
  push(q) {
    this.win.push(q);
    if (this.win.length > WINDOW) this.win.shift();
    const i = this.issue();
    if (i) this.seen.add(i);
    return i;
  }
  setClock(ratio) { this.clock = ratio; }
  issue() {
    const w = this.win;
    if (w.length < 3) return null;
    const sec = w.reduce((a, q) => a + q.sec, 0) || 1;
    const avg = (k) => w.reduce((a, q) => a + q[k] * q.sec, 0) / sec;
    if (avg('lost') >= LOST_PCT || (this.clock != null && this.clock < CLOCK_SLOW)) return 'breaking';
    if (avg('gated') >= SILENT_PCT) return 'silent';
    if (avg('clip') >= CLIP_PCT) return 'loud';
    const voiced = w.reduce((a, q) => a + q.voicedSec, 0);
    const snr = median(w.filter((q) => q.voicedSec >= 0.3 && q.snr != null).map((q) => q.snr));
    if (voiced >= 2 && snr != null && snr < UNCLEAR_SNR) return 'unclear';
    return null;
  }
}

// where: 'chant' (counting screen), 'setup' (recording a setup step), 'result' (setup summary) or
// 'record' (the voice-sample capture page)
export function issueText(issue, bluetooth, where = 'chant') {
  const bt = 'Bluetooth earbuds often do this — the phone’s own microphone works better.';
  const again = { setup: 'then press “Start again”', result: 'then do the setup again', chant: 'then press Pause and Begin again', record: 'then record again' }[where];
  return {
    breaking: `The sound from the microphone is breaking up, so words get lost. ${bluetooth ? bt : `Close other apps that use sound, ${again}.`}`,
    silent: `The microphone is sending no sound. Check that it isn’t muted${bluetooth ? ' and that the earbuds are connected' : ''}.`,
    loud: 'The sound is too loud and gets distorted. Move the phone a little further away.',
    unclear: 'Your voice is close to the background sound, so I can’t hear every word. Bring the phone a little closer, or find a quieter spot.',
  }[issue];
}
