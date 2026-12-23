// Guided voice setup: learns how this person chants (about one minute).
import { earFiles, learnProfile } from './ear/voice.js';
import { SCRIPTS } from './texts.js';
import { Take, TAKE_CFG } from './ear/take.js';
import { MicPicker } from './mics.js';
import { SoundCheck, issueText } from './soundcheck.js';
import * as layers from './layers.js';

const $ = (s) => document.querySelector(s);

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
    this.extra = [];
    this.redoReturn = false;
    await this.app.testing?.leave();
    earFiles().catch(() => {}); // start loading the listener
    this.root.classList.add('show'); this.app.stage.reglass(60);
    if (!this.layer) { this.layer = true; layers.push(() => { this.layer = false; this.shut(); }); }
    this.offFrames = this.app.listener.on('frames', (m) => this.onFrames(m.frames));
    this.offLevel = this.app.listener.on('level', (m) => this.onLevel(m));
    this.sound = new SoundCheck();
    this.offQuality = this.app.listener.on('quality', (q) => this.onQuality(q));
    this.offClock = this.app.listener.on('clock', (m) => this.sound.setClock(m.ratio));
    this.offLost = this.app.listener.on('mic-lost', () => this.lost('The microphone was taken away, perhaps by another app.'));
    this.offGone = this.app.listener.on('sound-gone', (m) => m.sec >= 4 && this.lost('The sound was interrupted.'));
    if (mode === 'add') return this.recordStep({ kind: 'natural', index: 0, addCount: 2 });
    this.intro();
  }

  // close() from a button goes the way of the back gesture; shut() does the work
  close() { if (this.layer) layers.pop(); else return this.shut(); return new Promise((r) => (this.closed = r)); }
  async shut() {
    clearTimeout(this.next);
    this.take = null;
    this.offLost?.();
    this.offGone?.();
    await this.app.testing?.leave();
    this.offFrames?.();
    this.offLevel?.();
    this.offQuality?.();
    this.offClock?.();
    this.app.listener.setMode('idle');
    await this.app.listener.stop();
    this.run = null;
    this.root.classList.remove('show'); this.app.stage.reglass(60);
    this.app.lockScreen(false);
    this.closed?.(); this.closed = null;
  }

  // The microphone went away in the middle of a step: that step is recorded again, the others are kept.
  async lost(why) {
    if (!this.app.listener.listening) return;
    clearTimeout(this.next);
    this.take = null;
    await this.app.listener.stop();
    this.inner.innerHTML = `<div class="grow"></div><h2>The microphone stopped</h2><p>${why} What you have already recorded is kept.</p>
      <button class="btn main wide" id="su-again">Record this step again</button><button class="btn wide" id="su-cancel" style="margin-top:10px">Cancel setup</button><div class="grow"></div>`;
    $('#su-again').onclick = () => this.recordStep(this.step);
    $('#su-cancel').onclick = () => this.close();
  }

  stepsBar(now) {
    const names = ['clear0', 'clear1', 'clear2', 'natural', 'pt'];
    return `<div class="steps">${names.map((n, i) => `<i class="${i < now ? 'done' : i === now ? 'now' : ''}"></i>`).join('')}</div>`;
  }

  intro() {
    this.inner.innerHTML = `
      ${this.stepsBar(-1)}
      <h2>Let me learn your voice</h2>
      <p>Sit as you usually do when chanting, with the phone or computer where it will stay.</p>
      <div class="group" id="su-mic"></div>
      <ol class="result-list">
        <li><span>1.</span><span>Chant <b>one</b> mahā-mantra slowly and clearly, then stop. We do this three times.</span></li>
        <li><span>2.</span><span>Chant <b>three</b> mantras one after another at your usual pace.</span></li>
        <li><span>3.</span><span>Optional: chant the <b>Pañca-tattva</b> mantra once.</span></li>
      </ol>
      <p class="note">No audio is saved or sent anywhere. Only a small pattern of your voice stays on this device.</p>
      <div class="grow"></div>
      <button class="btn main wide" id="su-go">I'm ready</button>
      <button class="btn wide" id="su-cancel" style="margin-top:10px">Not now</button>`;
    this.mics = new MicPicker(this.app, $('#su-mic'));
    $('#su-go').onclick = async () => { await this.app.testing?.leave(); this.recordStep({ kind: 'clear', index: 0 }); };
    $('#su-cancel').onclick = () => this.close();
  }

  async startListening() {
    try {
      const { general } = await earFiles();
      await this.app.listener.start(this.app.micOptions());
      this.app.listener.setVoice(general);
      this.app.listener.setMode('capture');
      this.app.lockScreen(true);
      return true;
    } catch (e) {
      if (e.message === 'cancelled') return false;
      this.inner.innerHTML = `<h2>Microphone needed</h2><p>${this.app.micErrorText(e)}</p><button class="btn main wide" id="su-back">Close</button>`;
      $('#su-back').onclick = () => this.close();
      return false;
    }
  }

  async recordStep(step) {
    this.step = step;
    const { kind, index } = step;
    const n = kind === 'clear' ? index : kind === 'natural' ? 3 : 4;
    const pause = this.app.settings.takePause || 2;
    this.take = new Take(TAKE_CFG(kind, pause));
    const add = this.mode === 'add';
    const title =
      kind === 'clear'
        ? `Mantra ${index + 1} of 3, slowly and clearly`
        : kind === 'natural' ? (add ? `Three mantras at your usual pace (${index + 1} of ${step.addCount})` : 'Now three mantras at your usual pace') : 'Pañca-tattva mantra (optional)';
    const help =
      kind === 'clear' ? 'Chant <b>one</b> full mantra the way you most want to be heard, every word clear. Then stop and wait.'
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
      <div class="sound-note" id="su-sound" hidden></div>
      <div class="grow"></div>
      <div class="btn-row">
        <button class="btn" id="su-redo">Start again</button>
        <button class="btn" id="su-done">I've finished</button>
      </div>
      ${kind === 'pt' ? '<button class="btn wide" id="su-skip" style="margin-top:10px;width:100%">Skip this</button>' : ''}
      <button class="btn wide" id="su-cancel" style="margin-top:10px;width:100%">Cancel setup</button>`;
    $('#su-redo').onclick = () => { clearTimeout(this.next); this.recordStep(step); };
    $('#su-done').onclick = () => {
      if (!this.take) return; // it has just been taken
      if (this.take.started && this.take.voiced >= 1) this.finishTake();
      else { this.setStatus('I have not heard enough yet. Please chant first, then press this.'); this.telling = performance.now() + 5000; }
    };
    if ($('#su-skip')) $('#su-skip').onclick = () => { clearTimeout(this.next); this.take = null; this.afterTake(null); };
    $('#su-cancel').onclick = () => this.close();
    if (!this.app.listener.listening) { if (!(await this.startListening())) return; }
    else this.app.listener.setMode('capture');
    this.setStatus('Waiting for you to begin…');
    this.showSound(this.sound.issue());
  }

  setStatus(html) {
    const s = $('#su-status');
    if (s) s.innerHTML = html;
  }

  // While a take is being recorded: say plainly if the microphone can't hear well. Bluetooth
  // microphones get a note up front, since they are the usual cause.
  onQuality(q) {
    if (!this.take) return;
    this.showSound(this.sound.push(q));
  }
  showSound(issue) {
    const el = $('#su-sound');
    if (!el) return;
    const bt = this.app.listener.info?.bluetooth;
    const text = issue ? issueText(issue, bt, 'setup') : bt ? 'You are using a Bluetooth microphone. These often cut the sound; if counting misses later, the phone’s own microphone works better.' : '';
    el.hidden = !text;
    el.textContent = text;
    el.classList.toggle('warn', !!issue);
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
      else if (st === 'waiting' && !this.take.started && performance.now() > (this.telling || 0)) this.setStatus('Waiting for you to begin…');
      if (st === 'done') return this.finishTake();
    }
  }

  finishTake() {
    const E = this.take.picture();
    this.take = null;
    this.setStatus('✓ Got it');
    this.next = setTimeout(() => this.afterTake(E), 700);
  }

  afterTake(E) {
    const { kind, index } = this.step;
    if (this.mode === 'add') {
      this.extra.push({ kind: 'natural', mantras: 3, E });
      if (this.extra.length < this.step.addCount) return this.recordStep({ ...this.step, index: index + 1 });
      return this.process();
    }
    if (kind === 'clear') this.takes.clear[index] = E;
    if (kind === 'natural') this.takes.natural = E;
    if (kind === 'pt') this.takes.pt = E ? [E] : [];
    if (this.redoReturn) { this.redoReturn = false; return this.process(); }
    if (kind === 'clear' && index < 2) return this.recordStep({ kind: 'clear', index: index + 1 });
    if (kind === 'clear') return this.recordStep({ kind: 'natural', index: 0 });
    if (kind === 'natural') return this.recordStep({ kind: 'pt', index: 0 });
    return this.process();
  }

  allTakes() {
    if (this.mode === 'add') return [...this.app.profile.takes, ...this.extra];
    const { clear, natural, pt } = this.takes;
    return [...clear.filter(Boolean).map((E) => ({ kind: 'clear', mantras: 1, E })), ...(natural ? [{ kind: 'natural', mantras: 3, E: natural }] : []), ...pt.map((E) => ({ kind: 'pt', mantras: 0, E }))];
  }

  // Learning happens on this device, in the background. It takes under a minute on a computer and
  // longer on a phone, so show how far it is and roughly how long is left.
  async process() {
    await this.app.listener.stop();
    this.inner.innerHTML = `<div class="grow"></div>
      <h2 class="center">Learning your voice…</h2>
      <div class="meter voice"><i id="su-prog"></i></div>
      <p class="center muted" id="su-left">This happens on your device. Please keep this page open.</p>
      <div class="grow"></div><button class="btn wide" id="su-cancel" style="width:100%">Cancel setup</button>`;
    const run = (this.run = {}), t0 = performance.now();
    $('#su-cancel').onclick = () => { this.run = null; this.close(); };
    this.app.lockScreen(true);
    try {
      const res = await learnProfile(this.allTakes(), (v) => {
        if (this.run !== run || !$('#su-prog')) return;
        $('#su-prog').style.width = Math.max(2, v * 100) + '%';
        const left = ((performance.now() - t0) / 1000) * (1 / Math.max(v, 0.001) - 1);
        if (v > 0.03) $('#su-left').textContent = left > 75 ? `About ${Math.round(left / 60)} minutes left. Please keep this page open.` : left > 40 ? 'About a minute left. Please keep this page open.' : left > 12 ? 'Less than a minute left…' : 'Nearly there…';
      });
      if (this.run !== run) return;
      this.result = res;
    } catch (e) {
      if (this.run !== run) return;
      this.result = { error: e.message || String(e), failed: true };
    }
    this.showResult();
  }

  showResult() {
    const { profile, report, error } = this.result;
    if (error) {
      this.inner.innerHTML = `<h2>Let's try once more</h2><p>${this.result.failed ? 'The learning stopped before it was finished. Closing other apps can help.' : 'I could not hear full mantras in those recordings. Please sit a little closer and chant each mantra fully.'}</p>
        <button class="btn main wide" id="su-again">Start again</button><button class="btn wide" id="su-cancel" style="margin-top:10px">Cancel</button>`;
      $('#su-again').onclick = () => { if (this.result.failed) return this.process(); this.mode = 'full'; this.takes = { clear: [], natural: null, pt: [] }; this.recordStep({ kind: 'clear', index: 0 }); };
      $('#su-cancel').onclick = () => this.close();
      return;
    }
    const items = [], add = this.mode === 'add';
    const roundMin = ((profile.naturalDur || profile.clearDur) * 108) / 60;
    items.push(`<li><span>✓</span><span>One clear mantra takes you about <b>${profile.clearDur.toFixed(1)} s</b>${profile.naturalDur ? `; at your usual pace about <b>${profile.naturalDur.toFixed(1)} s</b>` : ''}. A round of 108 would take about <b>${Math.round(roundMin)} minutes</b>.</span></li>`);
    const by = (k) => report.takes.filter((t) => t.kind === k), redo = (what, text) => (add ? '' : ` <button class="btn" data-redo="${what}">${text}</button>`);
    if (!add) by('clear').forEach((t, i) => {
      if (t.chanted === 0) items.push(`<li><span>•</span><span>I heard only part of mantra ${i + 1}, so I didn't use it.${redo(i, 'Record it again')}</span></li>`);
      else if (t.chanted !== t.asked) items.push(`<li><span>•</span><span>Mantra ${i + 1} sounded like ${t.chanted} mantras, so I learned it that way.${redo(i, 'Record it again')}</span></li>`);
    });
    const nat = by('natural'), said = nat.reduce((n, t) => n + t.chanted, 0), heard = nat.reduce((n, t) => n + Math.min(t.counted, t.chanted), 0);
    if (nat.length) items.push(heard >= said && said ? `<li><span>✓</span><span>In your usual-pace mantras I counted <b>${heard} of ${said}</b>.</span></li>` : `<li><span>•</span><span>In your usual-pace mantras I counted ${heard} of ${said}. Counting may miss some.${redo('natural', 'Repeat that step')}</span></li>`);
    if (report.fooled) items.push('<li><span>!</span><span>In my own check I sometimes heard mantras in an empty room. Please watch the count during your first round, and learn again somewhere quieter if it runs ahead.</span></li>');
    // anything the sound check saw while learning, worst first, said once
    for (const issue of ['breaking', 'silent', 'loud', 'unclear']) {
      if (this.sound.seen.has(issue)) items.push(`<li><span>!</span><span>${issueText(issue, this.app.listener.info?.bluetooth, 'result')}</span></li>`);
    }
    const pt = by('pt')[0];
    if (pt) items.push(pt.pt && !pt.counted ? '<li><span>✓</span><span>Pañca-tattva mantra learned. I will recognise it between rounds and never count it as a mahā-mantra.</span></li>' : `<li><span>•</span><span>I couldn't learn the Pañca-tattva clearly.${redo('pt', 'Try again')}</span></li>`);
    else items.push(`<li><span>•</span><span>Pañca-tattva skipped.${redo('pt', 'Add it now')}</span></li>`);
    this.inner.innerHTML = `
      ${this.stepsBar(5)}
      <h2>I know your voice now</h2>
      <ul class="result-list">${items.join('')}</ul>
      <p class="note">This first recording is your <b>clear baseline</b>. While you chant, each mantra is compared with it and shown gently as “clarity”, only to help you see, never to judge.</p>
      <div class="grow"></div>
      <button class="btn main wide" id="su-save">Save and start chanting</button>
      <button class="btn wide" id="su-cancel" style="margin-top:10px">Discard</button>`;
    this.inner.querySelectorAll('[data-redo]').forEach((b) => (b.onclick = () => {
      const r = b.dataset.redo;
      this.redoReturn = true;
      if (r === 'natural') this.recordStep({ kind: 'natural', index: 0 });
      else if (r === 'pt') this.recordStep({ kind: 'pt', index: 0 });
      else this.recordStep({ kind: 'clear', index: +r });
    }));
    $('#su-save').onclick = async () => {
      if (add) Object.assign(profile, { createdAt: this.app.profile.createdAt, updatedAt: Date.now() });
      await this.app.saveProfile(profile, !add);
      await this.close();
      this.app.toast(`Voice saved. Press “${$('#btn-start-label').textContent}” whenever you are ready.`);
    };
    $('#su-cancel').onclick = () => this.close();
  }
}
