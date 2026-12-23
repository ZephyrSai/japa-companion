// Japa Companion — main controller.
import { kv, rounds as roundsDB, details as detailsDB, events as eventsDB, localDate } from './store.js';
import { Listener } from './audio.js';
import { scoreRecord, maybeMissed, learnProfile, PROFILE_VERSION, EAR } from './ear/voice.js';
import { SoundCheck, issueText } from './soundcheck.js';
import { summarize, packDetails, fmtDur, activeMs, roundMs } from './stats.js';
import { SCRIPTS, clarityWord } from './texts.js';
import { VoiceSetup } from './setup.js';
import { Views } from './views.js';

const $ = (s) => document.querySelector(s);

export const DEFAULTS = {
  name: '',
  goalRounds: 16,
  beads: 108,
  script: 'roman',
  textSize: 'large',
  theme: 'auto',
  countMode: 'voice',
  sensitivity: 'normal',
  takePause: 2,
  bell: true,
  announce: true,
  vibrate: true,
  ptCloses: false,
  wakeLock: true,
  autoStopMin: 20,
  micProcessing: false,
  micId: '', // '' = the device's own choice
};

class App {
  constructor() {
    this.listener = new Listener();
    this.sound = new SoundCheck();
    this.setup = new VoiceSetup(this);
    this.views = new Views(this);
    this.cur = null;
    this.todayRounds = [];
    this.state = 'idle'; // idle | listening | starting
    this.lastVoiceAt = 0;
    this.wl = null;
  }

  async init() {
    this.settings = { ...DEFAULTS, ...((await kv.get('settings')) || {}) };
    this.profile = (await kv.get('profile')) || null;
    if (this.profile && (this.profile.version || 1) < PROFILE_VERSION) {
      // learned by an older version that heard differently: keep it aside, ask for the setup again
      await kv.set('profileOld', this.profile);
      await kv.set('profile', null);
      this.profile = null;
      this.relearn = true;
    }
    if (this.profile && (this.profile.ear !== EAR || !this.profile.weights)) this.refreshVoice();
    this.cur = (await kv.get('current')) || null;
    if (!this.cur || this.cur.beads !== this.settings.beads) this.cur = this.newRound(this.cur?.ptBefore);
    this.applyLook();
    this.buildMala();
    await this.refreshToday();
    this.bind();
    this.render();
    this.listener.on('mantras', (m) => this.onRecords(m.recs));
    this.listener.on('level', (m) => this.onLevel(m));
    this.listener.on('quality', (q) => { if (this.state === 'listening') this.showSound(this.sound.push(q)); });
    this.listener.on('clock', (m) => this.sound.setClock(m.ratio));
    this.listener.on('mic-lost', () => { this.pause(); this.toast('The microphone was taken by another app. Press Begin to continue.'); });
    this.listener.on('file-ended', () => this.state === 'listening' && setTimeout(() => this.pause(), 1500));
    setInterval(() => this.tick(), 1000);
    if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
    if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.state === 'listening') this.lockScreen(true);
    });
    window.japa = this; // for testing from the console
  }

  // The listener that ships with the app has improved (or this voice came from a backup): learn the voice
  // again from the kept setup patterns, quietly. Until then the old one, if any, goes on counting.
  async refreshVoice() {
    const old = this.profile;
    if (!old.weights) this.profile = null;
    this.refreshing = true;
    this.render();
    try {
      const { profile } = await learnProfile(old.takes);
      if (!profile) throw new Error('could not learn from the kept samples');
      await this.saveProfile({ ...profile, createdAt: old.createdAt, updatedAt: old.updatedAt }, false);
      this.toast('Your voice pattern is up to date 🙏');
    } catch (e) {
      console.warn('voice refresh:', e);
      this.relearn = !old.weights;
    }
    this.refreshing = false;
    this.render();
  }
  micOptions() { return { processing: this.settings.micProcessing, micId: this.settings.micId }; }

  // ---------- look ----------
  applyLook() {
    const s = this.settings;
    const dark = s.theme === 'dark' || (s.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.documentElement.dataset.size = s.textSize;
    document.querySelector('meta[name=theme-color]').content = dark ? '#14110d' : '#faf6ef';
    $('#greeting').textContent = s.name ? `Hare Kṛṣṇa, ${s.name}` : 'Japa Companion';
    $('#today-date').textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
    this.renderMantraText();
  }

  renderMantraText(kind = 'mm') {
    const sc = SCRIPTS[this.settings.script] || SCRIPTS.roman;
    const box = $('#mantra-text');
    box.classList.toggle('pt', kind === 'pt');
    box.innerHTML = sc[kind].map((l, i) => `<span class="ln" data-i="${i}">${l}</span>`).join('');
    this.textKind = kind;
  }

  buildMala() {
    const svg = $('#mala');
    const n = this.settings.beads;
    const cx = 150, cy = 150, R = 132;
    const parts = [];
    // head bead (sumeru) at the top
    parts.push(`<circle cx="${cx}" cy="${cy - R}" r="9" fill="var(--gold)"/>`);
    const r = Math.max(2.2, Math.min(5.2, (Math.PI * 2 * R) / (n + 2) / 2.5));
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + ((i + 1) * 2 * Math.PI) / (n + 1.5);
      parts.push(`<circle class="bead" data-i="${i}" cx="${(cx + R * Math.cos(a)).toFixed(1)}" cy="${(cy + R * Math.sin(a)).toFixed(1)}" r="${r.toFixed(1)}" fill="var(--bead)"/>`);
    }
    svg.innerHTML = parts.join('');
    this.beadEls = [...svg.querySelectorAll('.bead')];
  }

  // ---------- rounds ----------
  newRound(ptBefore = false) {
    return { id: 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), beads: this.settings.beads, mantras: [], ptBefore: !!ptBefore, removed: 0 };
  }

  async saveCur() {
    await kv.set('current', this.cur);
  }

  async refreshToday() {
    const d = localDate();
    this.todayRounds = (await roundsDB.between(d, d)).sort((a, b) => a.startedAt - b.startedAt);
  }

  get roundNumber() {
    return this.todayRounds.filter((r) => r.complete).length + 1;
  }

  mantraFromRecord(rec) {
    const sc = scoreRecord(rec, this.profile);
    return {
      s: this.listener.toEpoch(rec.start),
      e: this.listener.toEpoch(rec.end),
      c: sc.c,
      v: Math.round(rec.voicedFrames * 20),
      l: rec.level != null ? Math.round(rec.level) : null,
      L: sc.L,
    };
  }

  async onRecords(recs) {
    for (const r of recs) {
      if (r.cls === 'pt') await this.onPanchaTattva(r);
      else {
        this.missed = (this.missed || 0) + (r.gap ? maybeMissed(r.gap, this.pace()) : 0);
        await this.addMantra(this.mantraFromRecord(r));
      }
    }
    this.showMissed(0);
  }

  // seconds per mantra: how it has been going, or the setup's usual pace
  pace() {
    const t = this.cur.mantras.slice(-24).map((m, i, a) => (i ? (m.s - a[i - 1].s) / 1000 : 0)).filter((d) => d > 1.2 && d < 30).sort((a, b) => a - b), set = this.profile?.naturalDur || this.profile?.clearDur || 5;
    return t.length >= 8 ? Math.min(t[t.length >> 1], set * 1.6) : set;
  }
  // An honest hint instead of a wrong number: chanting was heard that did not become a count.
  showMissed(open) {
    const n = (this.missed || 0) + (open >= 2 ? open : 0), b = $('#missed');
    b.hidden = !n || this.state !== 'listening';
    if (!b.hidden) b.textContent = `I may have missed ${n === 1 ? 'one mantra' : `about ${n} mantras`} — tap to add ${n === 1 ? 'it' : 'them'}`;
  }
  async addMissed() {
    const n = this.missed || 0;
    this.missed = 0;
    this.showMissed(0);
    for (let i = 0; i < n; i++) await this.plusOne();
  }

  async addMantra(m) {
    this.cur.mantras.push(m);
    this.lastMantraAt = Date.now();
    this.render(true);
    if (this.cur.mantras.length >= this.cur.beads) await this.completeRound('count');
    else await this.saveCur();
  }

  async onPanchaTattva(rec) {
    const t = this.listener.toEpoch(rec.start);
    await eventsDB.add({ type: 'pt', t, date: localDate(t), dur: Math.round((rec.end - rec.start) * 1000) });
    this.renderMantraText('pt');
    clearTimeout(this.ptTimer);
    this.ptTimer = setTimeout(() => this.renderMantraText('mm'), 6000);
    const n = this.cur.mantras.length, last = this.cur.mantras[n - 1];
    // talk can sound like it for some voices, so it only closes a round when it follows straight after a mantra
    const straightAfter = last && t - last.e < 8000;
    if (n === 0) {
      this.cur.ptBefore = true;
      await this.saveCur();
      this.toast('Pañca-tattva mantra 🙏');
    } else if (this.settings.ptCloses && straightAfter && n >= this.cur.beads - 8) {
      await this.completeRound('pt');
      this.cur.ptBefore = true;
      await this.saveCur();
    } else {
      this.toast('Pañca-tattva mantra 🙏 (not counted)');
    }
  }

  async completeRound(by) {
    const done = this.cur;
    if (!done.mantras.length) return;
    done.closedBy = by;
    const sum = summarize(done, this.profile);
    await roundsDB.put(sum);
    await detailsDB.put(packDetails(done));
    await this.refreshToday();
    this.cur = this.newRound();
    this.missed = 0;
    this.showMissed(0);
    await this.saveCur();
    this.render();
    if (sum.complete) this.celebrate(sum);
    else this.toast(`Round saved with ${sum.count} mantras`);
    this.views.invalidate();
  }

  celebrate(sum) {
    const n = this.todayRounds.filter((r) => r.complete).length;
    const goal = this.settings.goalRounds;
    const panel = $('#overlay-panel');
    panel.innerHTML = `
      <div style="font-size:42px">🙏</div>
      <h2>Round ${n} complete</h2>
      <p class="muted">${fmtDur(roundMs(sum), true)}${sum.clarity != null ? ` · clarity ${sum.clarity}` : ''}</p>
      <p>${n >= goal ? `All ${goal} rounds done today. Hari bol!` : `${goal - n} more to reach ${goal} today.`}</p>
      <button class="btn big" id="ov-ok">Continue</button>`;
    $('#overlay').classList.add('show');
    const close = () => $('#overlay').classList.remove('show');
    $('#ov-ok').onclick = close;
    clearTimeout(this.ovTimer);
    this.ovTimer = setTimeout(close, 8000);
    if (this.settings.vibrate && navigator.vibrate) navigator.vibrate([180, 120, 180]);
    if (this.settings.bell) this.bell();
    if (this.settings.announce && 'speechSynthesis' in window) {
      const mins = Math.round(roundMs(sum) / 60000);
      this.sayAtPause(`Round ${n} complete. ${mins} minute${mins === 1 ? '' : 's'}.`);
    }
  }

  // Speak only when the chanter pauses, so the voice never talks over a mantra (which would then be
  // missed). The microphone is not muted: tests showed muting lost far more mantras than the sound did.
  sayAtPause(text) {
    this.pendingSay = { text, from: Date.now() + 1500, until: Date.now() + 45000 };
  }
  _maybeSay() {
    const p = this.pendingSay;
    if (!p) return;
    const now = Date.now();
    if (now > p.until) { this.pendingSay = null; return; }
    if (now < p.from) return;
    if (this.state === 'listening' && now - this.lastVoiceAt < 1000) return;
    this.pendingSay = null;
    const u = new SpeechSynthesisUtterance(p.text);
    u.lang = 'en-IN';
    u.rate = 0.95;
    speechSynthesis.speak(u);
  }

  bell() {
    const ctx = this.listener.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime + 0.05;
    for (const [f, g] of [[528, 0.22], [1056, 0.08], [1584, 0.04]]) {
      const o = ctx.createOscillator(), v = ctx.createGain();
      o.frequency.value = f;
      v.gain.setValueAtTime(0, t);
      v.gain.linearRampToValueAtTime(g, t + 0.01);
      v.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
      o.connect(v).connect(ctx.destination);
      o.start(t);
      o.stop(t + 1.9);
    }
  }

  // ---------- manual adjustments ----------
  async plusOne() {
    const now = Date.now();
    await this.addMantra({ s: now, e: now, c: null, m: 1, L: [] });
  }
  async minusOne() {
    if (!this.cur.mantras.length) return;
    this.cur.mantras.pop();
    this.cur.removed = (this.cur.removed || 0) + 1;
    await this.saveCur();
    this.render();
  }
  async endRoundNow() {
    const n = this.cur.mantras.length;
    if (!n) return this.toast('Nothing counted in this round yet');
    const ok = await this.confirm(`End this round at ${n}?`, 'It will be saved as an unfinished round.', 'End round');
    if (ok) await this.completeRound('manual');
  }

  // ---------- listening ----------
  async start() {
    if (this.state !== 'idle') return;
    if (this.settings.countMode === 'tap') return;
    if (!this.profile) return this.refreshing ? this.toast('One moment — I am still learning your voice.') : this.setup.open('full');
    this.state = 'starting';
    this.render();
    try {
      await this.listener.start(this.micOptions());
      if (this.listener.fellBack) this.toast('The microphone you chose is not connected, so I am using the usual one.', 5000);
      this.listener.setVoice(this.profile.weights, this.settings.sensitivity);
      this.listener.setMode('count');
      this.sound.reset();
      this.state = 'listening';
      this.lastVoiceAt = Date.now();
      this.lockScreen(true);
    } catch (e) {
      this.state = 'idle';
      this.toast(this.micErrorText(e), 6000);
    }
    this.render();
  }

  async pause() {
    if (this.state !== 'listening') return;
    this.state = 'stopping';
    await this.listener.finish();
    this.listener.setMode('idle');
    await this.listener.stop();
    this.state = 'idle';
    this.showSound(null);
    this.showMissed(0);
    this.lockScreen(false);
    this.render();
  }

  // A plain note under the count when the microphone can't hear well (see soundcheck.js).
  showSound(issue) {
    const text = issue ? issueText(issue, this.listener.info?.bluetooth) : '';
    for (const id of ['#sound-note', '#calm-sound']) {
      const el = $(id);
      if (!el || el.textContent === text) continue;
      el.textContent = text;
      el.hidden = !text;
    }
  }

  micErrorText(e) {
    if (e && e.name === 'NotAllowedError') return 'Microphone permission was refused. Allow the microphone for this site in the browser settings, then try again.';
    if (e && e.name === 'NotFoundError') return 'No microphone was found on this device.';
    if (e && e.message === 'audio-suspended') return 'The browser kept the sound switched off. Please press Begin again.';
    if (e && e.message === 'no-audio') return 'This browser cannot process audio. Please use a recent Chrome or Safari.';
    return 'Could not start the microphone' + (e && e.message ? `: ${e.message}` : '.');
  }

  async lockScreen(on) {
    try {
      if (on && this.settings.wakeLock && 'wakeLock' in navigator) {
        if (!this.wl) this.wl = await navigator.wakeLock.request('screen');
        this.wl.onrelease = () => (this.wl = null);
      } else if (!on && this.wl) {
        await this.wl.release();
        this.wl = null;
      }
    } catch {}
  }

  onLevel(m) {
    if (m.voiced) this.lastVoiceAt = Date.now();
    if (this.pendingSay) this._maybeSay();
    const lt = $('#listen');
    if (this.state === 'listening') {
      lt.classList.toggle('voice', m.voiced);
      const bars = lt.querySelectorAll('i');
      const lv = Math.max(0, Math.min(1, m.snr / 30));
      bars.forEach((b, i) => (b.style.height = Math.max(3, 14 * Math.min(1, lv * (0.6 + 0.4 * Math.sin(i * 1.7 + Date.now() / 150) ** 2))) + 'px'));
      $('#listen-text').textContent = m.voiced ? 'Hearing you' : 'Listening';
    }
    if (m.open && this.state === 'listening') this.showMissed(maybeMissed(m.open, this.pace()));
    const p = m.progress;
    if (p && this.textKind !== 'pt') {
      const on = p.inMantra && p.cls !== 'pt' ? p.line : -1;
      document.querySelectorAll('#mantra-text .ln').forEach((l, i) => l.classList.toggle('on', i === on));
      $('#mantra-progress').style.width = (p.inMantra && p.cls !== 'pt' ? Math.round(p.pos * 100) : 0) + '%';
    }
  }

  tick() {
    if (this.pendingSay) this._maybeSay();
    const t = activeMs(this.cur.mantras, this.state === 'listening' ? Date.now() : null);
    $('#chip-round-time').textContent = fmtDur(t);
    if (this.state === 'listening' && this.settings.autoStopMin && Date.now() - this.lastVoiceAt > this.settings.autoStopMin * 60000) {
      this.pause();
      this.toast(`No chanting heard for ${this.settings.autoStopMin} minutes, so I stopped listening.`, 6000);
    }
  }

  // ---------- render ----------
  render(newBead = false) {
    const s = this.settings, n = this.cur.mantras.length;
    const tap = s.countMode === 'tap';
    $('#welcome').classList.toggle('hidden', !!this.profile || tap);
    $('#welcome-relearn').hidden = !this.relearn;
    $('#btn-setup-start').disabled = !!this.refreshing;
    $('#btn-setup-start').textContent = this.refreshing ? 'Learning your saved voice again…' : 'Learn my voice';
    $('#chant-main').classList.toggle('hidden', !this.profile && !tap);
    $('#count').textContent = n;
    $('#count-of').textContent = `of ${this.cur.beads}`;
    $('#calm-count').textContent = n;
    const rn = this.roundNumber;
    $('#round-line').textContent = `Round ${rn} of ${s.goalRounds}`;
    $('#calm-round').textContent = `Round ${rn}`;
    this.beadEls.forEach((b, i) => {
      b.setAttribute('fill', i < n ? 'var(--tulasi)' : 'var(--bead)');
      if (newBead && i === n - 1) { b.classList.remove('new'); void b.getBBox(); b.classList.add('new'); }
    });
    const last = [...this.cur.mantras].reverse().find((m) => m.c != null);
    $('#chip-clarity').textContent = last ? `${clarityWord(last.c)} · ${last.c}` : 'Clarity —';
    $('#chip-clarity-dot').style.background = last ? (last.c >= 70 ? 'var(--tulasi)' : 'var(--soft)') : 'var(--bead)';
    const btn = $('#btn-start');
    btn.classList.toggle('hidden', tap);
    const label = { idle: 'Begin chanting', starting: 'Starting…', listening: 'Pause', stopping: 'Pausing…' }[this.state];
    $('#btn-start-label').textContent = label;
    btn.classList.toggle('ghost', this.state === 'listening');
    const lt = $('#listen');
    if (this.state !== 'listening') {
      lt.classList.remove('voice');
      $('#listen-text').textContent = tap ? 'Tap the beads to count' : this.state === 'idle' ? (n ? 'Paused' : 'Ready') : '…';
      lt.querySelectorAll('i').forEach((b) => (b.style.height = '3px'));
      $('#mantra-progress').style.width = '0%';
      document.querySelectorAll('#mantra-text .ln').forEach((l) => l.classList.remove('on'));
    }
    $('#chant-hint').textContent = tap
      ? 'Tap anywhere on the beads to count one mantra.'
      : this.state === 'listening'
        ? 'Chant at your own pace. Pauses are fine — the count waits for you.'
        : 'Sit where you sat when I learned your voice. The count follows your voice — no need to touch anything.';
    this.tick();
  }

  // ---------- small UI helpers ----------
  toast(text, ms = 3200) {
    const t = $('#toast');
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => t.classList.remove('show'), ms);
  }

  confirm(title, body, okText = 'OK', danger = false) {
    return new Promise((resolve) => {
      const panel = $('#overlay-panel');
      panel.innerHTML = `<h2></h2><p class="muted"></p><div class="btn-row"><button class="btn ghost" id="cf-no">Cancel</button><button class="btn ${danger ? 'danger' : ''}" id="cf-yes"></button></div>`;
      panel.querySelector('h2').textContent = title;
      panel.querySelector('p').textContent = body;
      $('#cf-yes').textContent = okText;
      $('#overlay').classList.add('show');
      const done = (v) => { $('#overlay').classList.remove('show'); resolve(v); };
      $('#cf-no').onclick = () => done(false);
      $('#cf-yes').onclick = () => done(true);
    });
  }

  async saveSettings(patch) {
    const before = this.settings;
    this.settings = { ...this.settings, ...patch };
    await kv.set('settings', this.settings);
    if (patch.beads && patch.beads !== before.beads) {
      if (!this.cur.mantras.length) this.cur = this.newRound(this.cur.ptBefore);
      else this.cur.beads = patch.beads;
      await this.saveCur();
      this.buildMala();
    }
    if (patch.sensitivity && this.state === 'listening') this.listener.send({ type: 'sens', sensitivity: patch.sensitivity });
    this.applyLook();
    this.render();
  }

  async saveProfile(profile, isNew) {
    this.profile = profile;
    this.relearn = false;
    await kv.set('profile', profile);
    if (isNew) {
      const hist = (await kv.get('profileHistory')) || [];
      hist.push({ at: profile.createdAt, clearDur: profile.clearDur, naturalDur: profile.naturalDur });
      await kv.set('profileHistory', hist);
    }
    if (this.listener.ready && this.state === 'listening') this.listener.setVoice(profile.weights, this.settings.sensitivity);
    this.render();
  }

  bind() {
    $('#btn-start').onclick = () => (this.state === 'listening' ? this.pause() : this.start());
    $('#btn-plus').onclick = () => this.plusOne();
    $('#missed').onclick = () => this.addMissed();
    $('#btn-minus').onclick = () => this.minusOne();
    $('#btn-end').onclick = () => this.endRoundNow();
    $('#btn-setup-start').onclick = () => this.setup.open('full');
    $('#btn-tap-mode').onclick = () => this.saveSettings({ countMode: 'tap' });
    $('#mala-wrap').onclick = () => { if (this.settings.countMode === 'tap') this.plusOne(); };
    $('#btn-calm').onclick = () => $('#calm').classList.add('show');
    $('#calm').onclick = () => $('#calm').classList.remove('show');
    document.querySelectorAll('nav.tabs button').forEach((b) => (b.onclick = () => this.views.show(b.dataset.tab)));
    document.addEventListener('keydown', (e) => {
      if (e.target.closest('input,select,textarea')) return;
      if (this.views.current !== 'chant') return;
      if (e.key === ' ' && this.settings.countMode === 'tap') { e.preventDefault(); this.plusOne(); }
      else if (e.key === ' ') { e.preventDefault(); $('#btn-start').click(); }
      else if (e.key === '+' || e.key === '=') this.plusOne();
      else if (e.key === '-') this.minusOne();
    });
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.applyLook());
  }
}

const app = new App();
app.init().catch((e) => {
  console.error(e);
  document.body.insertAdjacentHTML('afterbegin', `<p style="padding:20px;color:#b3261e">Could not start: ${String(e.message || e)}</p>`);
});
