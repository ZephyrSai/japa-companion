// Japa Companion: main controller. Counting, rounds and listening live here; js/ear hears, js/stage.js draws.
import { kv, rounds as roundsDB, details as detailsDB, events as eventsDB, localDate } from './store.js';
import { Listener } from './audio.js';
import { scoreRecord, maybeMissed, learnProfile, PROFILE_VERSION, EAR } from './ear/voice.js';
import { SoundCheck, issueText } from './soundcheck.js';
import { summarize, packDetails, fmtDur, activeMs, roundMs, withSkipped } from './stats.js';
import { SCRIPTS } from './texts.js';
import { VoiceSetup } from './setup.js';
import { Views } from './views.js';
import { Stage, still } from './stage.js';
import { Reading } from './read.js';
import { Practice } from './practice.js';
import * as layers from './layers.js';

const $ = (s) => document.querySelector(s), root = document.documentElement;

export const DEFAULTS = {
  name: '',
  soulful: false, // the Soulful Japa course, practice and daily thoughts, on top of counting
  goalRounds: 16,
  beads: 108,
  script: 'roman',
  textSize: 'large',
  theme: 'auto',
  ground: 'leaf', // what the mala lies on: leaf | water | cloth | stars | clouds | plain
  sky: 'auto', // the hour of the light when light or dark is on auto: follows the sun, or one hour of the day
  motion: 'full',
  fullScreen: true,
  countMode: 'voice',
  sensitivity: 'normal',
  clarityGoal: 0, // 0 = off, else 50-95: how close each mantra should be to the person's own clear chanting
  belowGoal: 'mark', // 'mark' = count it and mark it, 'skip' = don't count it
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
const installed = () => ['fullscreen', 'standalone', 'minimal-ui'].some((m) => matchMedia(`(display-mode: ${m})`).matches) || navigator.standalone === true;
const canFill = () => !!(root.requestFullscreen || root.webkitRequestFullscreen);

class App {
  constructor() {
    this.listener = new Listener();
    this.sound = new SoundCheck();
    this.cur = null;
    this.todayRounds = [];
    this.state = 'idle'; // idle | listening | starting | stopping
    this.lastVoiceAt = 0;
    this.wl = null;
    this.place = 'cover';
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
    this.cur = (await kv.get('current')) || null;
    if (!this.cur || this.cur.beads !== this.settings.beads) this.cur = this.newRound(this.cur?.ptBefore);
    root.dataset.motion = this.settings.motion === 'still' ? 'still' : 'full';
    root.dataset.size = this.settings.textSize;
    this.stage = new Stage();
    this.setup = new VoiceSetup(this);
    this.views = new Views(this);
    this.reading = new Reading(this);
    this.practice = new Practice(this);
    this.applyLook();
    await this.refreshToday();
    this.bind();
    this.cover();
    this.render();
    this.notes();
    addEventListener('resize', () => this.notes());
    if (this.profile && (this.profile.ear !== EAR || !this.profile.weights)) this.refreshVoice();
    this.listener.on('mantras', (m) => this.onRecords(m.recs));
    this.listener.on('level', (m) => this.onLevel(m));
    this.listener.on('quality', (q) => { if (this.state === 'listening') this.showSound(this.sound.push(q)); });
    this.listener.on('clock', (m) => this.sound.setClock(m.ratio));
    this.listener.on('mic-lost', () => { this.pause(); this.toast('The microphone was taken by another app. Press “Go on” to continue.'); });
    this.listener.on('file-ended', () => this.state === 'listening' && setTimeout(() => this.pause(), 1500));
    setInterval(() => this.tick(), 1000);
    setInterval(() => { if (this.settings.sky === 'auto' && !document.hidden) this.light(); }, 300000);
    if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
    if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      if (this.state === 'listening') this.lockScreen(true);
      if (this.settings.sky === 'auto') this.light();
    });
    window.japa = this; // for testing from the console
  }

  // ---------- opening ----------
  cover() {
    const s = this.settings, h = new Date().getHours(), touch = s.fullScreen && canFill() && !installed() && !document.fullscreenElement;
    $('#cover-hi').textContent = `Hare Kṛṣṇa${s.name ? `, ${s.name}` : ''}`;
    $('#cover-go').textContent = touch ? 'Touch to begin' : h < 5 ? 'Before the dawn' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
    $('#cover-window').hidden = !touch;
    if (s.soulful) fetch('course/day.json').then((r) => r.json()).then((d) => { const n = Math.floor(Date.now() / 864e5) % d.length; this.thought = d[n]; $('#cover-word').innerHTML = ''; $('#cover-word').append(`“${d[n][0]}”`); }).catch(() => {});
    root.dataset.place = 'cover';
    this.stage.show('cover');
    this.stage.reglass(50);
    if (!touch) this.coverTimer = setTimeout(() => this.enter(false), still() ? 700 : 2600); // nothing to ask for: just go in
  }
  async enter(fill = true) {
    if (this.place !== 'cover') return;
    clearTimeout(this.coverTimer);
    if (fill && this.settings.fullScreen && canFill() && !installed()) this.fill(true);
    this.place = 'japa';
    root.dataset.place = 'japa';
    this.stage.rounds16(this.petalCount());
    this.stage.show('japa', { beads: this.settings.beads, count: this.cur.mantras.length });
    this.stage.reglass(700);
    this.render();
  }
  async fill(on) {
    try {
      if (on) await (root.requestFullscreen ? root.requestFullscreen({ navigationUI: 'hide' }) : root.webkitRequestFullscreen());
      else if (document.fullscreenElement) await document.exitFullscreen();
    } catch { /* the browser said no: carry on in the window */ }
  }

  // Japa alone, or japa with the Soulful Japa course. Counts, rounds and voice are the same either way.
  async soulful(on) {
    this.practice.quiet();
    await this.saveSettings({ soulful: on });
    if (!on && ['read', 'practice', 'find'].includes(this.place)) this.go('japa');
    this.stage.reglass(500);
    $('#bar [data-tab=read]').classList.toggle('new', on); // the new tab lights up, so it is seen
  }

  // ---------- places ----------
  // japa and read are the mala itself; the others are pages that come up over it.
  go(place, arg) {
    if (!this.settings.soulful && ['read', 'practice', 'find'].includes(place)) place = 'japa';
    if (place === this.place && place !== 'round') { this.views.top(place); return; }
    if (place === 'japa') { if (layers.depth()) layers.home(); else this.arrive('japa'); return; }
    const inner = ['round', 'practice', 'find']; // opened from another page, and closing back to it
    if (inner.includes(place) && !['japa', 'cover'].includes(this.place)) { const back = this.place; layers.push(() => this.arrive(back)); this.arrive(place, arg); return; }
    if (inner.includes(this.place) && layers.depth() > 1) { this.then = () => this.go(place, arg); layers.pop(); return; } // step out of it first
    if (this.place === 'cover') { this.place = 'japa'; clearTimeout(this.coverTimer); }
    if (this.place === 'japa') layers.push(() => this.arrive('japa'));
    this.arrive(place, arg);
  }
  arrive(place, arg) {
    const paged = !['japa', 'read'].includes(place);
    this.place = place;
    root.dataset.place = paged ? 'page' : place;
    root.classList.toggle('paged', paged);
    document.querySelectorAll('#bar [data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === ({ round: 'journey', practice: 'read', find: 'read' }[place] || place))));
    document.querySelectorAll('.page').forEach((p) => (p.hidden = p.id !== 'scr-' + place));
    this.stage.cover(paged ? 1 : 0);
    if (place === 'japa') { this.stage.rounds16(this.petalCount(), true); this.stage.show('japa', { beads: this.settings.beads, count: this.cur.mantras.length }); this.render(); }
    if (['read', 'practice', 'find'].includes(place) && !this.keeping) { this.keeping = true; navigator.serviceWorker?.controller?.postMessage('keep-text'); } // the course is kept for offline once someone uses it
    if (place === 'read') this.reading.show();
    if (place === 'practice') this.practice.show();
    if (place === 'find') this.practice.find();
    if (['journey', 'round', 'settings'].includes(place)) this.views.show(place, arg);
    this.stage.reglass(500);
    const then = this.then; this.then = null; then?.();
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
      this.toast('Your voice pattern is up to date.');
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
    const s = this.settings, dark = s.theme === 'dark' || (s.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    root.dataset.theme = dark ? 'dark' : 'light';
    root.dataset.size = s.textSize;
    root.dataset.soul = s.soulful ? 'on' : 'off';
    $('#soul').setAttribute('aria-checked', String(!!s.soulful));
    root.dataset.motion = s.motion === 'still' ? 'still' : 'full';
    this.stage.theme(!dark);
    this.light();
    this.renderMantraText();
    this.stage.layout();
  }
  light() {
    const s = this.settings;
    this.stage.ground = s.ground;
    this.stage.sky(s.theme === 'light' ? 'day' : s.theme === 'dark' ? 'night' : s.sky);
  }

  renderMantraText(kind = 'mm') {
    const sc = SCRIPTS[this.settings.script] || SCRIPTS.roman, box = $('#mantra-text');
    box.classList.toggle('pt', kind === 'pt');
    box.classList.toggle('long', kind === 'mm' && Math.max(...sc.mm.map((l) => l.length)) > 23);
    box.innerHTML = sc[kind].map((l, i) => `<span class="ln" data-i="${i}">${l}</span>`).join('');
    this.textKind = kind;
  }
  petalCount() { const n = this.todayRounds.filter((r) => r.complete).length, g = this.settings.goalRounds; return Math.min(16, n >= g ? 16 : Math.round((n * 16) / g)); }

  // ---------- rounds ----------
  newRound(ptBefore = false) {
    return { id: 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), beads: this.settings.beads, mantras: [], below: [], ptBefore: !!ptBefore, removed: 0 };
  }
  async saveCur() { await kv.set('current', this.cur); }
  async refreshToday() {
    const d = localDate();
    this.todayRounds = (await roundsDB.between(d, d)).sort((a, b) => a.startedAt - b.startedAt);
  }
  get roundNumber() { return this.todayRounds.filter((r) => r.complete).length + 1; }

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
        const m = this.mantraFromRecord(r), goal = this.settings.clarityGoal;
        // The person's own goal. A mantra that could not be scored is never held back.
        if (goal && m.c != null && m.c < goal && this.settings.belowGoal === 'skip') {
          (this.cur.below ||= []).push(m);
          this.lastMantraAt = Date.now();
          this.showBelow();
          this.stage.forming(0);
          await this.saveCur();
        } else await this.addMantra(m);
      }
    }
    this.showMissed(0);
  }

  // seconds per mantra: how it has been going, or the setup's usual pace
  pace() {
    const all = withSkipped(this.cur), t = all.slice(-24).map((m, i, a) => (i ? (m.s - a[i - 1].s) / 1000 : 0)).filter((d) => d > 1.2 && d < 30).sort((a, b) => a - b), set = this.profile?.naturalDur || this.profile?.clearDur || 5;
    return t.length >= 8 ? Math.min(t[t.length >> 1], set * 1.6) : set;
  }
  // An honest hint instead of a wrong number: chanting was heard that did not become a count.
  showMissed(open) {
    const n = (this.missed || 0) + (open >= 2 ? open : 0), b = $('#missed'), was = b.hidden;
    b.hidden = !n || this.state !== 'listening';
    if (!b.hidden) b.textContent = `I may have missed ${n === 1 ? 'one mantra' : `about ${n} mantras`}. Tap to add ${n === 1 ? 'it' : 'them'}`;
    if (was !== b.hidden) this.notes();
  }
  // One note at a time, the most useful first.
  notes() {
    const list = ['#below', '#missed', '#sound-note'].map($), short = window.innerHeight < 700, open = list.filter((e) => !e.hidden);
    list.forEach((e) => e.classList.toggle('wait', open.indexOf(e) > 0));
    $('.notes').classList.toggle('none', !open.length);
    $('#japa').classList.toggle('crowded', short && !!open.length);
    const now = open.map((e) => e.id + e.textContent).join() + short;
    if (now !== this.noted) { this.noted = now; this.stage.reglass(100); }
  }
  async addMissed() {
    const n = this.missed || 0;
    this.missed = 0;
    this.showMissed(0);
    for (let i = 0; i < n; i++) await this.plusOne();
  }
  // Mantras under the person's own clarity goal, kept aside until they say.
  showBelow() {
    const l = this.cur.below || [], b = $('#below'), was = b.hidden, last = l[l.length - 1], goal = this.settings.clarityGoal;
    b.hidden = !l.length;
    if (last) b.textContent = l.length === 1 ? `That one was ${last.c}%, below your ${goal}%. Tap to count it anyway` : `${l.length} were below your ${goal}% (the last was ${last.c}%). Tap to count them anyway`;
    if (was !== b.hidden) this.notes();
  }
  async countBelow() {
    const l = this.cur.below || [];
    this.cur.below = [];
    this.showBelow();
    let round = this.cur.id, from = 0;
    for (const m of l) {
      if (this.cur.id !== round) { round = this.cur.id; from = Date.now(); } // the round filled up: the rest belong to the next one
      await this.addMantra(from ? { ...m, s: from, e: from } : m);
    }
  }

  async addMantra(m) {
    const list = this.cur.mantras;
    list.push(m);
    if (list.length > 1 && list[list.length - 2].s > m.s) list.sort((a, b) => a.s - b.s);
    this.lastMantraAt = Date.now();
    this.render(true);
    if (list.length >= this.cur.beads) await this.completeRound('count');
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
      this.toast('Pañca-tattva mantra');
    } else if (this.settings.ptCloses && straightAfter && n >= this.cur.beads - 8) {
      await this.completeRound('pt');
      this.cur.ptBefore = true;
      await this.saveCur();
    } else {
      this.toast('Pañca-tattva mantra (not counted)');
    }
  }

  async completeRound(by) {
    const done = this.cur;
    if (!done.mantras.length) return;
    done.closedBy = by;
    const sum = summarize(done, this.profile, this.settings.clarityGoal);
    await roundsDB.put(sum);
    await detailsDB.put(packDetails(done));
    await this.refreshToday();
    this.cur = this.newRound();
    this.missed = 0;
    this.showMissed(0);
    this.showBelow();
    await this.saveCur();
    if (sum.complete && this.place === 'japa') {
      this.hold = done.mantras.length; // the full count stays until the beads have turned back
      this.stage.gather(this.petalCount(), () => { this.hold = null; this.render(); });
    }
    this.render();
    if (sum.complete) this.celebrate(sum);
    else this.toast(`Round saved with ${sum.count} mantras`);
    this.views.invalidate();
  }

  celebrate(sum) {
    const n = this.todayRounds.filter((r) => r.complete).length, goal = this.settings.goalRounds, panel = $('#overlay-panel'), reached = sum.goal ? `${sum.reached} of ${sum.scored} reached ${sum.goal}%` : '';
    panel.innerHTML = `
      <h2>Round ${n} complete</h2>
      <p class="muted">${fmtDur(roundMs(sum), true)}${sum.clarity != null ? `, clarity ${sum.clarity}%` : ''}</p>
      ${reached ? `<p class="muted">${reached}</p>` : ''}
      <p style="margin-top:10px">${n >= goal ? `All ${goal} rounds done today. Hari bol!` : `${goal - n} more to reach ${goal} today.`}</p>
      <div class="btn-row"><button class="btn main" id="ov-ok">Continue</button></div>`;
    const lotus = this.stage.leaf.lotusStill(this.petalCount(), 170);
    if (lotus) panel.prepend(lotus);
    const wait = still() ? 0 : 1500;
    clearTimeout(this.ovTimer); clearTimeout(this.ovOpen);
    const close = () => $('#overlay').classList.remove('show');
    this.ovOpen = setTimeout(() => $('#overlay').classList.add('show'), wait);
    $('#ov-ok').onclick = close;
    this.ovTimer = setTimeout(close, wait + 7000);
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
  // tapping the round's name: what can be done with it
  roundMenu() {
    const n = this.cur.mantras.length, done = this.todayRounds.filter((r) => r.complete).length, goal = this.settings.goalRounds;
    this.sheet(`Round ${this.roundNumber} of ${goal}`, `${done} done today${n ? `, ${n} of ${this.cur.beads} in this one` : ''}.`, [
      n ? ['End this round here', 'Saved as an unfinished round', () => this.completeRound('manual')] : null,
      n ? ['Start this round again', 'Back to zero, nothing saved', async () => { if (await this.confirm(`Clear these ${n}?`, 'They will not be saved.', 'Clear', true)) { this.cur = this.newRound(this.cur.ptBefore); this.missed = 0; await this.saveCur(); this.showBelow(); this.render(); } }] : null,
      ['See today’s rounds', done ? 'Time and clarity of each' : 'Nothing finished yet', () => this.go('journey')],
    ]);
  }

  // ---------- listening ----------
  async start() {
    if (this.state !== 'idle') return;
    if (this.settings.countMode === 'tap') return;
    if (!this.profile) return this.refreshing ? this.toast('One moment, I am still learning your voice.') : this.setup.open('full');
    this.state = 'starting';
    this.practice.quiet(); // nothing may play while the microphone counts
    this.reading.hush();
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
    this.stage.forming(0);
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
    this.notes();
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
    if (this.state === 'listening') {
      const btn = $('#btn-start');
      btn.classList.toggle('voice', m.voiced);
      const lv = Math.max(0, Math.min(1, m.snr / 30));
      if (Math.abs(lv - (this.lv ?? -1)) > 0.08) { this.lv = lv; btn.style.setProperty('--lv', lv.toFixed(2)); }
    }
    if (m.open && this.state === 'listening') this.showMissed(maybeMissed(m.open, this.pace()));
    const p = m.progress;
    if (p && this.textKind !== 'pt' && this.state === 'listening') {
      const mm = p.inMantra && p.cls !== 'pt', on = mm ? p.line : -1;
      if (on !== this.line) { this.line = on; document.querySelectorAll('#mantra-text .ln').forEach((l, i) => l.classList.toggle('on', i === on)); }
      this.stage.forming(mm ? p.pos : 0);
    }
  }

  tick() {
    if (this.pendingSay) this._maybeSay();
    const t = activeMs(withSkipped(this.cur), this.state === 'listening' ? Date.now() : null), text = fmtDur(t);
    if ($('#chip-round-time').textContent !== text) $('#chip-round-time').textContent = text;
    if (this.state === 'listening' && this.settings.autoStopMin && Date.now() - this.lastVoiceAt > this.settings.autoStopMin * 60000) {
      this.pause();
      this.toast(`No chanting heard for ${this.settings.autoStopMin} minutes, so I stopped listening.`, 6000);
    }
  }

  // ---------- render ----------
  render(newBead = false) {
    const s = this.settings, real = this.cur.mantras.length, n = this.hold ?? real, tap = s.countMode === 'tap', on = this.state === 'listening';
    const welcome = !this.profile && !tap;
    $('#welcome').classList.toggle('hidden', !welcome);
    $('#welcome-relearn').hidden = !this.relearn;
    $('#btn-setup-start').disabled = !!this.refreshing;
    $('#btn-setup-start').textContent = this.refreshing ? 'Learning your saved voice again…' : 'Learn my voice';
    $('#chant').classList.toggle('hidden', welcome);
    $('#count').textContent = n;
    $('#count-of').textContent = `of ${this.cur.beads}`;
    $('#calm-count').textContent = n;
    const rn = this.roundNumber;
    $('#round-line').textContent = `Round ${rn} of ${s.goalRounds}`;
    $('#calm-round').textContent = `Round ${rn}`;
    // the beads
    const goal = s.clarityGoal, st = this.stage;
    if (!st.gathering && st.rounds !== this.petalCount()) st.rounds16((st.rounds = this.petalCount()));
    if (!st.gathering) this.cur.mantras.forEach((m, i) => (st.low[i] = goal && m.c != null && m.c < goal ? 1 : 0));
    if (this.place === 'japa') { st.beads = this.cur.beads; if (st.count !== real || newBead) st.drop(real, newBead); else st.aim(); st.wake(); }
    const last = this.cur.mantras.findLast((m) => m.c != null);
    $('#chip-clarity').textContent = last ? `${last.c}% clear` : '';
    const btn = $('#btn-start');
    btn.classList.toggle('hidden', tap);
    $('#btn-start-label').textContent = { idle: n ? 'Go on' : 'Begin', starting: 'Starting…', listening: 'Pause', stopping: 'Pausing…' }[this.state];
    if (root.classList.contains('chanting') !== on) { root.classList.toggle('chanting', on); root.classList.toggle('listening', on); st.follow(750); setTimeout(() => (st.calm = this.state === 'listening'), 800); }
    if (!on) {
      btn.classList.remove('voice');
      this.line = -1;
      document.querySelectorAll('#mantra-text .ln').forEach((l) => l.classList.remove('on'));
    }
    $('#chant-hint').textContent = on || real || this.todayRounds.length ? '' : tap ? 'Tap anywhere to count one mantra' : 'Sit where you sat when I learned your voice';
    st.reglass(60);
    this.showBelow();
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

  dialog(fillPanel) {
    return new Promise((resolve) => {
      const panel = $('#overlay-panel'), ov = $('#overlay');
      clearTimeout(this.ovTimer); clearTimeout(this.ovOpen);
      let out;
      layers.push(() => { ov.classList.remove('show'); ov.onclick = null; resolve(out); });
      const done = (v) => { out = v; layers.pop(); };
      ov.onclick = (e) => { if (e.target === ov) done(); };
      fillPanel(panel, done);
      ov.classList.add('show');
      panel.querySelector('button')?.focus({ preventScroll: true });
    });
  }
  confirm(title, body, okText = 'OK', danger = false) {
    return this.dialog((panel, done) => {
      panel.innerHTML = `<h2></h2><p class="muted"></p><div class="btn-row"><button class="btn" id="cf-no">Cancel</button><button class="btn ${danger ? 'danger' : 'main'}" id="cf-yes"></button></div>`;
      panel.querySelector('h2').textContent = title;
      panel.querySelector('p').textContent = body;
      $('#cf-yes').textContent = okText;
      $('#cf-no').onclick = () => done(false);
      $('#cf-yes').onclick = () => done(true);
    });
  }
  // a short list of things to do; items: [title, detail, action]
  async sheet(title, body, items) {
    items = items.filter(Boolean);
    const pick = await this.dialog((panel, done) => {
      panel.innerHTML = `<h2></h2><p class="muted"></p><div class="rows">${items.map((_, i) => `<button class="row-b" data-i="${i}"><span></span><span><b></b><small></small></span></button>`).join('')}</div><div class="btn-row"><button class="btn" id="cf-no">Close</button></div>`;
      panel.querySelector('h2').textContent = title;
      const p = panel.querySelector('p'); p.textContent = body; p.hidden = !body;
      panel.querySelectorAll('.row-b').forEach((b, i) => { b.firstElementChild.remove(); b.querySelector('b').textContent = items[i][0]; const sm = b.querySelector('small'); sm.textContent = items[i][1] || ''; sm.hidden = !items[i][1]; b.onclick = () => done(i); });
      $('#cf-no').onclick = () => done();
    });
    if (pick != null) await items[pick][2]?.();
    return pick;
  }

  async saveSettings(patch) {
    const before = this.settings;
    this.settings = { ...this.settings, ...patch };
    await kv.set('settings', this.settings);
    if (patch.beads && patch.beads !== before.beads) {
      if (!this.cur.mantras.length) this.cur = this.newRound(this.cur.ptBefore);
      else this.cur.beads = patch.beads;
      await this.saveCur();
      this.stage.path = null;
    }
    if (patch.sensitivity && this.state === 'listening') this.listener.send({ type: 'sens', sensitivity: patch.sensitivity });
    if ('fullScreen' in patch && !installed()) this.fill(patch.fullScreen);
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
    $('#cover').onclick = (e) => this.enter(!e.target.closest('#cover-window'));
    $('#btn-start').onclick = () => (this.state === 'listening' ? this.pause() : this.start());
    $('#btn-plus').onclick = () => this.plusOne();
    $('#missed').onclick = () => this.addMissed();
    $('#below').onclick = () => this.countBelow();
    $('#btn-minus').onclick = () => this.minusOne();
    $('#round-line').onclick = () => this.roundMenu();
    $('#btn-setup-start').onclick = () => this.setup.open('full');
    $('#btn-tap-mode').onclick = () => this.saveSettings({ countMode: 'tap' });
    $('#btn-calm').onclick = () => $('#calm').classList.add('show');
    $('#calm').onclick = () => $('#calm').classList.remove('show');
    $('#btn-settings').onclick = () => this.go('settings');
    $('#pages').addEventListener('click', (e) => { if (e.target.closest('[data-back]')) layers.pop(); });
    $('#soul').onclick = () => this.soulful(!this.settings.soulful);
    document.querySelectorAll('#bar [data-tab]').forEach((b) => (b.onclick = () => this.go(b.dataset.tab)));
    this.stage.ontap = () => { if (this.place === 'japa' && this.settings.countMode === 'tap') this.plusOne(); };
    this.stage.onpick = (i, settled) => this.reading.pick(i, settled);
    this.stage.onswipe = (d) => { if (this.place === 'read') this.reading.swipe(d); };
    document.addEventListener('keydown', (e) => {
      if (e.target.closest('input,select,textarea') || layers.depth() > (this.place === 'read' ? 1 : 0)) return;
      if (this.place === 'cover') { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); this.enter(true); } return; }
      if (this.place === 'read') { this.reading.key(e); return; }
      if (this.place !== 'japa' || $('#setup').classList.contains('show')) return;
      if (e.key === ' ' && e.target.closest('button')) return;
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
  const p = document.createElement('p');
  p.style.cssText = 'position:fixed;z-index:99;inset:auto 16px 16px;padding:16px;background:#fff;color:#8c1d18;border-radius:16px';
  p.textContent = `Could not start: ${e.message || e}`;
  document.body.append(p);
});
