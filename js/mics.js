// Choosing a microphone: a list, a live meter while the person chants, and "find the clearest", which
// listens through each one in turn and picks the one through which the listener makes out most of the
// mantra's words. How far the voice stands above the room only breaks ties: measured, a soft voice that
// is counted well and an empty room both come to 4-7 dB, but 11-20 words in six seconds against 0-1.
import { listMics } from './audio.js';
import { earFiles } from './ear/voice.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const SECONDS = 6;
const CLEAR = 8, SOME = 2; // words heard in that time

// how far the chanting stands above the quiet moments between words, in dB
export function clearness(hi, lo) {
  if (hi.length < 20) return null;
  const at = (a, q) => a.slice().sort((x, y) => x - y)[Math.floor(q * (a.length - 1))];
  return Math.max(0, at(hi, 0.8) - at(lo, 0.1));
}
export function verdict(r) {
  if (!r || r.db == null || r.silent) return 'sends no sound';
  if (r.lost >= 2) return 'keeps cutting out';
  return r.words >= CLEAR ? 'hears your words clearly' : r.words >= SOME ? 'hears you softly, bring it closer if you can' : 'can hardly make out your words, bring it closer';
}
const score = (r) => (r.silent || r.db == null ? -1 : Math.min(r.words, 10) + Math.min(r.db, 24) / 3 - (r.lost >= 2 ? 20 : 0));

export class MicPicker {
  constructor(app, box) {
    this.app = app;
    this.box = box;
    this.busy = false;
    this.draw();
  }
  async draw(note = '') {
    const mics = (this.mics = await listMics()), cur = this.app.settings.micId, named = mics.some((m) => m.named);
    if (!this.box.isConnected) return;
    this.box.innerHTML = `
      ${named ? `<label class="mic-pick"><span>Microphone</span><select id="mic-sel"><option value="">Automatic</option>${mics.map((m) => `<option value="${esc(m.id)}" ${m.id === cur ? 'selected' : ''}>${esc(m.label)}</option>`).join('')}</select></label>` : ''}
      <div class="meter" id="mic-meter" hidden><i></i></div>
      <p class="small ${note ? '' : 'muted'}" id="mic-note" role="status">${note || (mics.length > 1 || !named ? 'Not sure which is best? I can listen through each one while you chant.' : 'I can check how well it hears you while you chant.')}</p>
      <button class="btn wide" id="mic-test">${named && mics.length < 2 ? 'Test the microphone' : 'Find the clearest microphone'}</button>`;
    const sel = this.box.querySelector('#mic-sel');
    if (sel) sel.onchange = () => this.app.saveSettings({ micId: sel.value });
    this.box.querySelector('#mic-test').onclick = () => this.test();
  }
  say(html) { const n = this.box.querySelector('#mic-note'); if (n) { n.innerHTML = html; n.classList.remove('muted'); } }

  async listen(id) {
    const L = this.app.listener, hi = [], lo = [], q = [], weights = this.app.profile?.weights || (await earFiles()).general;
    let words = 0, on = false;
    const meter = this.box.querySelector('#mic-meter');
    const off = [L.on('level', (m) => { if (m.t < 1) return; hi.push(m.e); lo.push(m.lo); if (meter) { meter.classList.add('voice'); meter.firstElementChild.style.width = Math.max(2, Math.min(100, ((m.e + 75) / 60) * 100)) + '%'; } }), L.on('quality', (m) => q.push(m)), L.on('frames', (m) => { for (const f of m.frames) { if (f.word && !on) words++; on = f.word; } })];
    try {
      await L.start({ processing: this.app.settings.micProcessing, micId: id });
      L.setVoice(weights);
      L.setMode('capture');
      await new Promise((r) => { this.wake = r; setTimeout(r, SECONDS * 1000); });
      if (this.off) throw new Error('left');
      const avg = (k) => (q.length ? q.reduce((a, m) => a + m[k], 0) / q.length : 0);
      return { id: L.fellBack ? '' : L.info?.id || id, label: L.info?.label, words, db: clearness(hi, lo), lost: avg('lost'), silent: avg('gated') > 80 };
    } finally {
      off.forEach((f) => f());
      await L.stop();
    }
  }
  // Leaving the page, or anything else that needs the microphone, ends the test; wait until it is free.
  leave() {
    this.off = true;
    this.wake?.();
    this.app.listener.stop();
    return this.done;
  }
  test() {
    if (this.busy) return;
    this.busy = true;
    this.off = false;
    this.app.testing = this;
    return (this.done = this.run().finally(() => { this.busy = false; if (this.app.testing === this) this.app.testing = null; }));
  }
  async run() {
    if (this.app.state === 'listening') await this.app.pause();
    const btn = this.box.querySelector('#mic-test');
    btn.disabled = true;
    this.box.querySelector('#mic-meter').hidden = false;
    try {
      this.say('<b>Please chant now, as you usually do.</b> Listening…');
      const first = await this.listen(this.app.settings.micId || ''); // also asks for permission, which gives the names
      const mics = await listMics(), got = [first];
      for (const m of mics) {
        if (m.id === first.id || !m.named) continue;
        this.say(`<b>Keep chanting.</b> Now listening through ${esc(m.label)}…`);
        try { got.push(await this.listen(m.id)); } catch { if (this.off) return; /* it would not open: skip it */ }
      }
      const best = got.slice().sort((a, b) => score(b) - score(a))[0];
      if (score(best) < 1 || !best.words) { await this.draw('I could not hear any chanting. Please check the microphone and try again.'); return; }
      if (best.id) await this.app.saveSettings({ micId: got.length > 1 ? best.id : this.app.settings.micId });
      const line = (r) => `${r === best && got.length > 1 ? '<b>' : ''}${esc(r.label || 'This microphone')} ${verdict(r)}${r === best && got.length > 1 ? '</b> (I will use this one)' : ''}`;
      await this.draw(got.map(line).join('<br>'));
    } catch (e) {
      await this.draw(this.off ? '' : esc(this.app.micErrorText(e)));
    }
  }
}
