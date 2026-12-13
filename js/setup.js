// Guided voice setup: learns how this person chants (about one minute).
import { buildProfile, addTakes } from './engine/calib.js';
import { SCRIPTS } from './texts.js';
import { FRAME_SEC } from './engine/dsp.js';

const $ = (s) => document.querySelector(s);

// Records one "take": starts at the first voice, ends after a pause of `endSilence` seconds.
class Take {
  constructor({ minVoiced = 1.5, endSilence = 2.0, maxSec = 75 }) {
    Object.assign(this, { minVoiced, endSilence, maxSec });
    this.reset();
  }
  reset() {
    this.pre = [];
    this.frames = [];
    this.started = false;
    this.voiced = 0;
    this.silent = 0;
  }
  push(fr) {
    if (!this.started) {
      this.pre.push(fr);
      if (this.pre.length > 25) this.pre.shift();
      if (fr.voiced) { this.started = true; this.frames = this.pre.slice(); this.t0 = fr.t; }
      return 'waiting';
    }
    this.frames.push(fr);
    if (fr.voiced) { this.voiced += FRAME_SEC; this.silent = 0; } else this.silent += FRAME_SEC;
    if (this.silent >= this.endSilence) {
      if (this.voiced >= this.minVoiced) return 'done';
      this.reset(); // just a cough or a word: keep waiting
      return 'waiting';
    }
    if (fr.t - this.t0 > this.maxSec) return 'done';
    return 'speaking';
  }
}

export class VoiceSetup {
  constructor(app) {
    this.app = app;
    this.root = $('#setup');
    this.inner = $('#setup-inner');
  }

  lines(kind = 'mm') {
    const sc = SCRIPTS[this.app.settings.script] || SCRIPTS.roman;
    return sc[kind];
  }

  async open(mode = 'full') {
    this.mode = mode; // 'full' | 'add'
    this.takes = { clear: [], natural: null, pt: [] };
    this.root.classList.add('show');
    this.offFrames = this.app.listener.on('frames', (m) => this.onFrames(m.frames));
    this.offLevel = this.app.listener.on('level', (m) => this.onLevel(m));
    if (mode === 'add') return this.recordStep({ kind: 'clear', index: this.app.profile.templates.filter((t) => t.kind === 'clear' && !t.reduced).length, addCount: 2 });
    this.intro();
  }

  async close() {
    this.take = null;
    this.offFrames?.();
    this.offLevel?.();
    this.app.listener.setMode('idle');
    await this.app.listener.stop();
    this.root.classList.remove('show');
    this.app.lockScreen(false);
  }

  stepsBar(now) {
    const names = ['clear0', 'clear1', 'clear2', 'natural', 'pt'];
    return `<div class="steps">${names.map((n, i) => `<i class="${i < now ? 'done' : i === now ? 'now' : ''}"></i>`).join('')}</div>`;
  }

  intro() {
    this.inner.innerHTML = `
      ${this.stepsBar(-1)}
      <h2>Let's learn your voice</h2>
      <p>Sit as you usually do when chanting, with the phone where it will stay while you chant.</p>
      <ol class="result-list">
        <li><span>1.</span><span>Chant <b>one</b> mahā-mantra slowly and clearly, then stop. We do this three times.</span></li>
        <li><span>2.</span><span>Chant <b>three</b> mantras one after another at your usual pace.</span></li>
        <li><span>3.</span><span>Optional: chant the <b>Pañca-tattva</b> mantra once.</span></li>
      </ol>
      <p class="note">Nothing is recorded or saved as audio. Only a small pattern of your voice stays on this phone.</p>
      <div class="grow"></div>
      <button class="btn big" id="su-go">I'm ready</button>
      <button class="btn line" id="su-cancel" style="margin-top:10px">Not now</button>`;
    $('#su-go').onclick = () => this.recordStep({ kind: 'clear', index: 0 });
    $('#su-cancel').onclick = () => this.close();
  }

  async startListening() {
    try {
      await this.app.listener.start({ processing: this.app.settings.micProcessing });
      this.app.listener.setMode('capture');
      this.app.lockScreen(true);
      return true;
    } catch (e) {
      this.inner.innerHTML = `<h2>Microphone needed</h2><p>${this.app.micErrorText(e)}</p><button class="btn big" id="su-back">Close</button>`;
      $('#su-back').onclick = () => this.close();
      return false;
    }
  }

  async recordStep(step) {
    this.step = step;
    const { kind, index } = step;
    const n = kind === 'clear' ? index : kind === 'natural' ? 3 : 4;
    const pause = this.app.settings.takePause || 2;
    const cfg =
      kind === 'natural' ? { minVoiced: 4, endSilence: pause + 0.5 } : kind === 'pt' ? { minVoiced: 1.5, endSilence: pause } : { minVoiced: 1.5, endSilence: pause };
    this.take = new Take(cfg);
    const add = this.mode === 'add';
    const title =
      kind === 'clear'
        ? add ? `Extra mantra ${index - (this.addStart ??= index) + 1} of ${step.addCount}` : `Mantra ${index + 1} of 3 — slowly and clearly`
        : kind === 'natural' ? 'Now three mantras at your usual pace' : 'Pañca-tattva mantra (optional)';
    const help =
      kind === 'clear' ? 'Chant <b>one</b> full mantra the way you most want to be heard — every word clear. Then stop and wait.'
        : kind === 'natural' ? 'Chant <b>three</b> mantras one after another, as you normally do. Stop after the third.'
        : 'Chant it once as you do after each round. Then stop and wait.';
    const text = this.lines(kind === 'pt' ? 'pt' : 'mm');
    this.inner.innerHTML = `
      ${add ? '' : this.stepsBar(n)}
      <h2>${title}</h2>
      <p>${help}</p>
      <div class="say">${text.map((l) => `<div>${l}</div>`).join('')}</div>
      ${kind === 'clear' && !add ? `<div class="takes">${[0, 1, 2].map((i) => `<span class="${this.takes.clear[i] ? 'ok' : i === index ? 'now' : ''}">${this.takes.clear[i] ? '✓' : i + 1}</span>`).join('')}</div>` : ''}
      <div class="meter" id="su-meter"><i></i></div>
      <div class="status" id="su-status">Starting the microphone…</div>
      <div class="grow"></div>
      <div class="btn-row">
        <button class="btn ghost" id="su-redo">Start again</button>
        <button class="btn ghost" id="su-done">I've finished</button>
      </div>
      ${kind === 'pt' ? '<button class="btn line" id="su-skip" style="margin-top:10px;width:100%">Skip this</button>' : ''}
      <button class="btn line" id="su-cancel" style="margin-top:10px;width:100%">Cancel setup</button>`;
    $('#su-redo').onclick = () => { this.take.reset(); this.setStatus('Waiting for you to begin…'); };
    $('#su-done').onclick = () => { if (this.take.started && this.take.voiced >= 1) this.finishTake(); };
    if ($('#su-skip')) $('#su-skip').onclick = () => this.afterTake(null);
    $('#su-cancel').onclick = () => this.close();
    if (!this.app.listener.listening) { if (!(await this.startListening())) return; }
    else this.app.listener.setMode('capture');
    this.setStatus('Waiting for you to begin…');
  }

  setStatus(html) {
    const s = $('#su-status');
    if (s) s.innerHTML = html;
  }

  onLevel(m) {
    const meter = $('#su-meter');
    if (!meter) return;
    meter.querySelector('i').style.width = Math.max(2, Math.min(100, (m.snr / 30) * 100)) + '%';
    meter.classList.toggle('voice', m.voiced);
  }

  onFrames(frames) {
    if (!this.take) return;
    for (const fr of frames) {
      const st = this.take.push(fr);
      if (st === 'speaking') this.setStatus('<span class="pulse"></span> Listening…');
      else if (st === 'waiting' && !this.take.started) this.setStatus('Waiting for you to begin…');
      if (st === 'done') return this.finishTake();
    }
  }

  finishTake() {
    const frames = this.take.frames;
    this.take = null;
    this.setStatus('✓ Got it');
    setTimeout(() => this.afterTake(frames), 700);
  }

  afterTake(frames) {
    const { kind, index } = this.step;
    if (this.mode === 'add') {
      (this.extra ||= []).push(frames);
      if (this.extra.length < this.step.addCount) return this.recordStep({ ...this.step, index: index + 1 });
      return this.finishAdd();
    }
    if (kind === 'clear') this.takes.clear[index] = frames;
    if (kind === 'natural') this.takes.natural = frames;
    if (kind === 'pt') this.takes.pt = frames ? [frames] : [];
    if (this.redoReturn) { this.redoReturn = false; return this.process(); }
    if (kind === 'clear' && index < 2) return this.recordStep({ kind: 'clear', index: index + 1 });
    if (kind === 'clear') return this.recordStep({ kind: 'natural', index: 0 });
    if (kind === 'natural') return this.recordStep({ kind: 'pt', index: 0 });
    return this.process();
  }

  async finishAdd() {
    this.setStatus('Learning…');
    const { profile, added } = addTakes(this.app.profile, this.extra);
    this.extra = null;
    this.addStart = undefined;
    await this.app.saveProfile(profile, false);
    await this.close();
    this.app.toast(added ? `Added ${added} more sample${added > 1 ? 's' : ''} — counting will follow you better` : 'Those were too short to use');
  }

  process() {
    this.app.listener.setMode('idle');
    this.inner.innerHTML = `<div class="grow"></div><div class="status"><span class="pulse"></span> Learning your voice…</div><div class="grow"></div>`;
    setTimeout(() => {
      const res = buildProfile(this.takes.clear.filter(Boolean), this.takes.natural, { ptTakes: this.takes.pt });
      this.result = res;
      this.showResult();
    }, 50);
  }

  showResult() {
    const { profile, report, error } = this.result;
    if (error) {
      this.inner.innerHTML = `<h2>Let's try once more</h2><p>The mantras were too short or too quiet for me to learn from. Please sit a little closer to the phone and chant each mantra fully.</p>
        <button class="btn big" id="su-again">Start again</button><button class="btn line" id="su-cancel" style="margin-top:10px">Cancel</button>`;
      $('#su-again').onclick = () => { this.takes = { clear: [], natural: null, pt: [] }; this.recordStep({ kind: 'clear', index: 0 }); };
      $('#su-cancel').onclick = () => this.close();
      return;
    }
    const nat = report.natural;
    const items = [];
    const roundMin = profile.naturalDur ? (profile.naturalDur * 108) / 60 : (profile.clearDur * 108) / 60;
    items.push(`<li><span>⏱</span><span>One clear mantra takes you about <b>${profile.clearDur.toFixed(1)} s</b>${profile.naturalDur ? `; at your usual pace about <b>${profile.naturalDur.toFixed(1)} s</b>` : ''}. A round of 108 would take about <b>${Math.round(roundMin)} minutes</b>.</span></li>`);
    report.takes.forEach((t, i) => {
      if (t.tooShort) items.push(`<li><span>•</span><span>Mantra ${i + 1} was very short, so I didn't use it. <button class="btn ghost" data-redo="${i}">Record it again</button></span></li>`);
      else if (t.outlier) items.push(`<li><span>•</span><span>Mantra ${i + 1} sounded different from the other two. <button class="btn ghost" data-redo="${i}">Record it again</button></span></li>`);
    });
    if (nat) {
      if (nat.ok) items.push(`<li><span>✓</span><span>In your usual-pace mantras I counted <b>${nat.count} of 3</b>.</span></li>`);
      else items.push(`<li><span>•</span><span>In your usual-pace mantras I counted ${nat.count} of 3. Counting may miss some. <button class="btn ghost" data-redo="natural">Repeat that step</button></span></li>`);
    }
    const ptOk = report.pt && report.pt.length && report.pt[0].pt === 1 && report.pt[0].mm === 0;
    if (this.takes.pt.length) items.push(ptOk ? `<li><span>✓</span><span>Pañca-tattva mantra learned — I will recognise it between rounds and never count it as a mahā-mantra.</span></li>` : `<li><span>•</span><span>I couldn't learn the Pañca-tattva clearly. <button class="btn ghost" data-redo="pt">Try again</button></span></li>`);
    else items.push(`<li><span>•</span><span>Pañca-tattva skipped. <button class="btn ghost" data-redo="pt">Add it now</button></span></li>`);
    this.inner.innerHTML = `
      ${this.stepsBar(5)}
      <h2>Your voice is learned 🙏</h2>
      <ul class="result-list">${items.join('')}</ul>
      <p class="note">This first recording is your <b>clear baseline</b>. While you chant, each mantra is compared with it and shown gently as “clarity” — only to help you see, never to judge.</p>
      <div class="grow"></div>
      <button class="btn big" id="su-save">Save and start chanting</button>
      <button class="btn line" id="su-cancel" style="margin-top:10px">Discard</button>`;
    this.inner.querySelectorAll('[data-redo]').forEach((b) => (b.onclick = () => {
      const r = b.dataset.redo;
      this.redoReturn = true;
      if (r === 'natural') this.recordStep({ kind: 'natural', index: 0 });
      else if (r === 'pt') this.recordStep({ kind: 'pt', index: 0 });
      else this.recordStep({ kind: 'clear', index: +r });
    }));
    $('#su-save').onclick = async () => {
      await this.app.saveProfile(profile, true);
      await this.close();
      this.app.toast('Voice saved. Press “Begin chanting” whenever you are ready.');
    };
    $('#su-cancel').onclick = () => this.close();
  }
}
