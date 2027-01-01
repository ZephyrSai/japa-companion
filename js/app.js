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
import { course } from './course.js';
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
const DEDICATION = 5500; // how long the opening screen stays when it goes in by itself, ms: long enough to read it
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
    this.missed = 0; // mantras that may have gone by uncounted, in stretches that have ended
    this.open = null; // what was heard in the stretch going on now: judged when it has ended
    this.byHand = 0; // added by hand since the last counted mantra
    this.unsaved = []; // finished rounds the device has not taken yet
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
    await this.rescue();
    if (!this.cur || (this.cur.beads !== this.settings.beads && !this.cur.mantras.length)) this.cur = this.newRound(this.cur?.ptBefore);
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
    this.listener.on('quality', (q) => { if (this.state === 'listening' && !this.trouble) this.showSound(this.sound.push(q)); });
    this.listener.on('clock', (m) => this.sound.setClock(m.ratio));
    this.listener.on('mic-lost', () => { if (this.state === 'listening') this.halt('The microphone was taken away, perhaps by another app.'); });
    this.listener.on('sound-gone', (m) => this.soundGone(m.sec));
    this.listener.on('sound-back', () => { if (this.state === 'listening') this.showTrouble(''); });
    // closing or leaving the page lets go of the microphone and the sound at once
    addEventListener('pagehide', () => { if (this.state === 'listening') { this.over(); this.state = 'idle'; this.lockScreen(false); this.render(); } this.listener.stop(); });
    this.listener.on('file-ended', () => this.state === 'listening' && setTimeout(() => this.pause(), 1500));
    setInterval(() => this.tick(), 1000);
    setInterval(() => { if (this.settings.sky === 'auto' && !document.hidden) this.light(); }, 300000);
    if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
    if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
    this.others();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      this.tick();
      if (this.state === 'listening') this.lockScreen(true);
      if (this.settings.sky === 'auto') this.light();
    });
    window.japa = this; // for testing from the console
    if (this.rescued) this.saveCur().then(() => this.refreshToday()).then(() => this.render());
  }

  // ---------- opening ----------
  // the dedication: Śrīla Prabhupāda, and in small type Sri Madhu Pandit Dasa. A touch goes in at any moment.
  cover() {
    const s = this.settings, touch = s.fullScreen && canFill() && !installed() && !document.fullscreenElement, hi = s.name ? `Hare Kṛṣṇa, ${s.name}` : 'Hare Kṛṣṇa';
    $('#cover-go').textContent = !touch ? hi : s.name ? `${hi}. Touch to begin` : 'Touch to begin';
    $('#cover-more').hidden = !touch;
    root.dataset.place = 'cover';
    this.stage.show('cover');
    this.stage.reglass(50);
    if (!touch) this.coverTimer = setTimeout(() => this.enter(false), DEDICATION); // nothing to ask for: just go in
  }
  async enter(fill = true) {
    if (this.place !== 'cover') return;
    clearTimeout(this.coverTimer);
    if (fill && this.settings.fullScreen && canFill() && !installed()) this.fill(true);
    this.place = 'japa';
    root.dataset.place = 'japa';
    this.stage.rounds16(this.petalCount());
    this.stage.show('japa', { beads: this.cur.beads, count: this.cur.mantras.length });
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
    this.testing?.leave(); // a microphone test belongs to the page it was started on
    this.place = place;
    root.dataset.place = paged ? 'page' : place;
    root.classList.toggle('paged', paged);
    document.querySelectorAll('#bar [data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === ({ round: 'journey', practice: 'read', find: 'read' }[place] || place))));
    document.querySelectorAll('.page').forEach((p) => (p.hidden = p.id !== 'scr-' + place));
    this.stage.cover(paged ? 1 : 0);
    if (place === 'japa') { this.stage.rounds16(this.petalCount(), true); this.stage.show('japa', { beads: this.cur.beads, count: this.cur.mantras.length }); this.render(); }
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
    this.notes();
  }
  petalCount() { const n = this.todayRounds.filter((r) => r.complete).length, g = this.settings.goalRounds; return Math.min(16, n >= g ? 16 : Math.round((n * 16) / g)); }

  // ---------- rounds ----------
  newRound(ptBefore = false) {
    return { id: 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), beads: this.settings.beads, mantras: [], below: [], ptBefore: !!ptBefore, removed: 0 };
  }
  // Saves the round in progress, and first any finished round that is still waiting. If the device refuses,
  // everything stays here, a second copy goes where there may still be room, and the person is told.
  async saveCur() {
    try {
      while (this.unsaved.length) {
        const u = this.unsaved[0];
        await roundsDB.put(u.round);
        await detailsDB.put(u.detail);
        this.unsaved = this.unsaved.filter((x) => x !== u);
      }
      await kv.set('current', this.cur);
      if (this.unsafe) { this.unsafe = false; localStorage.removeItem('japa-rescue'); this.showSound(this.issue); }
      this.channel?.postMessage('saved');
    } catch (e) {
      console.warn('not saved:', e);
      this.unsafe = true;
      try { localStorage.setItem('japa-rescue', JSON.stringify({ cur: this.cur, unsaved: this.unsaved })); } catch {}
      this.showSound(this.issue);
    }
  }
  // the second copy from last time, if the device had refused
  async rescue() {
    let r = null;
    try { r = JSON.parse(localStorage.getItem('japa-rescue')); } catch {}
    if (!r?.cur) return;
    this.cur = r.cur;
    this.unsaved = r.unsaved || [];
    this.unsafe = true;
    this.rescued = true;
  }
  // The app can be open twice (installed, and in a browser tab): a copy that isn't listening follows the other.
  others() {
    if (!('BroadcastChannel' in window)) return;
    this.channel = new BroadcastChannel('japa');
    this.channel.onmessage = () => { if (this.state === 'idle' && !this.unsafe) this.catching = this.catchUp().finally(() => (this.catching = null)); };
  }
  async catchUp() {
    const cur = await kv.get('current').catch(() => null);
    if (!cur || this.state !== 'idle') return;
    if (cur.id !== this.cur.id) this.last = null;
    this.cur = cur;
    await this.refreshToday();
    this.render();
  }
  async refreshToday() {
    const d = localDate();
    let list;
    try { list = await roundsDB.between(d, d); } catch { list = this.todayRounds.filter((r) => r.date === d); }
    for (const u of this.unsaved) if (u.round.date === d && !list.some((r) => r.id === u.round.id)) list.push(u.round);
    this.today = d;
    this.todayRounds = list.sort((a, b) => a.startedAt - b.startedAt);
  }
  // Left open over midnight: the new day begins at round 1. The mantras of the round in progress stay.
  async newDay() {
    if (this.state === 'idle') this.missed = 0;
    this.last = null;
    await this.refreshToday();
    this.showMissed();
    this.render();
    this.views.invalidate();
  }
  roundName() { const n = this.roundNumber, goal = this.settings.goalRounds; return n > goal ? `Round ${n}` : `Round ${n} of ${goal}`; }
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
    // what went by before each of these is over now: it can be offered, less what was added by hand meanwhile
    this.open = null;
    for (const r of recs) if (r.rest) this.again(r); else if (r.gap) this.ended(maybeMissed(r.gap, this.pace()));
    for (const r of recs) {
      if (r.cls === 'pt') await this.onPanchaTattva(r);
      else {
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
    this.showMissed();
  }
  ended(n) {
    this.told = { before: 0, by: this.byHand, put: Math.max(0, n - this.byHand) };
    this.missed += this.told.put;
    this.byHand = 0;
  }
  // A mantra became sure only after the Pañca-tattva that followed it. It was part of what was offered then,
  // so that stretch is judged again without it.
  again(r) {
    const t = this.told ||= { before: 0, by: 0, put: 0 }, pace = this.pace();
    t.before += maybeMissed(r.gap, pace);
    const now = Math.max(0, t.before + maybeMissed(r.rest, pace) - t.by);
    this.missed = Math.max(0, this.missed + now - t.put);
    t.put = now;
  }

  // seconds per mantra: how it has been going, or the setup's usual pace
  pace() {
    const all = withSkipped(this.cur), t = all.slice(-24).map((m, i, a) => (i ? (m.s - a[i - 1].s) / 1000 : 0)).filter((d) => d > 1.2 && d < 30).sort((a, b) => a - b), set = this.profile?.naturalDur || this.profile?.clearDur || 5;
    return t.length >= 8 ? Math.min(t[t.length >> 1], set * 1.6) : set;
  }
  // An honest hint instead of a wrong number: chanting was heard that did not become a count. Only what is
  // over is offered, never the mantras still being chanted, and each of them once.
  showMissed() {
    const n = this.missed;
    this.question('#missed', n > 0, n === 1 ? 'I may have missed one mantra.' : `I may have missed about ${n} mantras.`, n === 1 ? 'Add it' : `Add ${n}`);
  }
  question(id, on, text, yes) {
    const b = $(id), was = b.hidden + b.firstElementChild.textContent;
    b.hidden = !on;
    if (on) { b.firstElementChild.textContent = text; b.querySelector('.yes').textContent = yes; }
    if (was !== b.hidden + b.firstElementChild.textContent) this.notes();
  }
  // An answer. The second tap of a double tap is not meant for the next question, nor for the mala.
  answer(act) {
    if (performance.now() < (this.deaf || 0)) return;
    this.deaf = performance.now() + 600;
    act();
  }
  // One note at a time: first why nothing is being counted, then what can be put right, then how well it hears.
  notes() {
    const first = this.trouble || this.unsafe || this.issue === 'silent';
    const list = (first ? ['#sound-note', '#missed', '#below'] : ['#missed', '#below', '#sound-note']).map($), open = list.filter((e) => !e.hidden), at = $('#japa');
    list.forEach((e) => e.classList.toggle('wait', open.indexOf(e) > 0));
    $('.notes').classList.toggle('none', !open.length);
    // Everything stays inside the mala: if it does not fit, the mantra shrinks to the line being chanted, then goes,
    // then the number gets smaller.
    // On a phone on its side the note takes the mantra's place.
    const side = window.innerHeight <= 520 && window.innerWidth >= 600, need = side && open.length ? (open[0].id === 'sound-note' ? 2 : 1) : 0;
    let step = need;
    const less = () => { at.classList.toggle('crowded', step > 0); at.classList.toggle('told', step > 1); at.classList.toggle('tight', step > 2); };
    less();
    if (!side) { at.classList.add('sizing'); while (at.offsetHeight > $('#room').offsetHeight && step < 3) { step++; less(); } at.classList.remove('sizing'); }
    const now = open.map((e) => e.id + e.textContent).join() + step;
    if (now !== this.noted) { this.noted = now; this.stage.reglass(100); }
  }
  async addMissed() {
    const n = this.missed;
    this.missed = 0;
    this.showMissed();
    for (let i = 0; i < n; i++) await this.one();
  }
  leaveMissed() {
    this.missed = 0;
    this.showMissed();
  }
  // Mantras under the person's own clarity goal, kept aside until they say.
  showBelow() {
    const l = (this.cur.below || []).slice(this.cur.left || 0), n = l.length;
    this.question('#below', n > 0, n === 1 ? `One was ${l[0].c}%, below your clarity goal.` : `${n} were below your clarity goal.`, n === 1 ? 'Count it' : 'Count them');
    if (n) $('#below .leave').textContent = n === 1 ? 'Leave it' : 'Leave them';
  }
  async leaveBelow() {
    this.cur.left = (this.cur.below || []).length; // they stay in the round's record as left out
    this.showBelow();
    await this.saveCur();
  }
  async countBelow() {
    const l = (this.cur.below || []).slice(this.cur.left || 0);
    this.cur.below = (this.cur.below || []).slice(0, this.cur.left || 0);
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
    await eventsDB.add({ type: 'pt', t, date: localDate(t), dur: Math.round((rec.end - rec.start) * 1000) }).catch(() => {});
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
    // the new round first, so that a mantra counted while this one is being saved goes into it
    this.cur = this.newRound();
    this.last = by === 'count' ? done : null; // can still be opened again by taking one off
    const sum = summarize(done, this.profile, this.settings.clarityGoal), d = localDate();
    this.unsaved.push({ round: sum, detail: packDetails(done) });
    if (this.today !== d) { this.today = d; this.todayRounds = []; }
    if (sum.date === d) this.todayRounds.push(sum);
    this.showBelow();
    if (sum.complete && this.place === 'japa') {
      this.hold = done.mantras.length; // the full count stays until the beads have turned back
      this.stage.gather(this.petalCount(), () => { this.hold = null; this.render(); });
    }
    this.render();
    if (sum.complete) this.celebrate(sum);
    await this.saveCur();
    if (!sum.complete && !this.unsafe) this.toast(`Round saved with ${sum.count} mantras`);
    this.views.invalidate();
  }

  celebrate(sum) {
    const n = this.todayRounds.filter((r) => r.complete).length, goal = this.settings.goalRounds, panel = $('#overlay-panel'), reached = sum.goal && sum.scored ? `${sum.reached} of ${sum.scored} reached ${sum.goal}%` : '';
    const left = n >= goal ? `All ${goal} rounds done today. Hari bol!` : `${goal - n} more to reach ${goal} today.`;
    if (this.settings.vibrate && navigator.vibrate) navigator.vibrate([180, 120, 180]);
    if (this.settings.bell) this.bell();
    if (this.settings.announce && 'speechSynthesis' in window) {
      const mins = Math.round(roundMs(sum) / 60000);
      this.sayAtPause(`Round ${n} complete. ${mins} minute${mins === 1 ? '' : 's'}.`);
    }
    if (this.asking) { this.toast(`Round ${n} complete. ${left}`, 5000); return; } // a menu is open: leave it be
    panel.innerHTML = `
      <h2>Round ${n} complete</h2>
      <p class="muted">${fmtDur(roundMs(sum), true)}${sum.clarity != null ? `, clarity ${sum.clarity}%` : ''}</p>
      ${reached ? `<p class="muted">${reached}</p>` : ''}
      <p style="margin-top:10px">${left}</p>
      <div class="btn-row"><button class="btn main" id="ov-ok">Continue</button></div>`;
    const lotus = this.stage.leaf.lotusStill(this.petalCount(), 170);
    if (lotus) panel.prepend(lotus);
    const wait = still() ? 0 : 1500;
    clearTimeout(this.ovTimer); clearTimeout(this.ovOpen);
    // It never stands in the way of counting: touches go through to the mala, all but the button.
    this.ovOpen = setTimeout(() => $('#overlay').classList.add('show', 'done'), wait);
    $('#ov-ok').onclick = () => this.closeDone();
    this.ovTimer = setTimeout(() => this.closeDone(), wait + 7000);
  }
  closeDone() {
    clearTimeout(this.ovTimer); clearTimeout(this.ovOpen);
    if (!this.asking) $('#overlay').classList.remove('show', 'done');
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
    let ctx = this.listener.ctx;
    if (!ctx || ctx.state !== 'running') { // not listening: a sound of its own, closed again when it has rung
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const own = (ctx = new AC());
      own.resume().catch(() => {});
      setTimeout(() => own.close().catch(() => {}), 3000);
    }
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
    // tapped for while listening: one that is already offered, or one that would be offered later
    if (this.missed) { this.missed--; this.showMissed(); } else if (this.state === 'listening') this.byHand++;
    await this.one();
  }
  async one() {
    if (this.catching) await this.catching;
    const now = Date.now();
    await this.addMantra({ s: now, e: now, c: null, m: 1, L: [] });
  }
  async minusOne() {
    if (!this.cur.mantras.length) {
      // the round has only just ended: open it again
      const last = this.last;
      if (!last || Date.now() - this.lastMantraAt > 300000) return;
      this.last = null;
      this.closeDone();
      delete last.closedBy;
      this.cur = last;
      this.unsaved = this.unsaved.filter((u) => u.round.id !== last.id);
      this.todayRounds = this.todayRounds.filter((r) => r.id !== last.id);
      await roundsDB.del(last.id).catch(() => {});
      await detailsDB.del(last.id).catch(() => {});
      this.views.invalidate();
    }
    this.cur.mantras.pop();
    this.cur.removed = (this.cur.removed || 0) + 1;
    await this.saveCur();
    this.render();
  }
  // tapping the round's name: what can be done with it
  roundMenu() {
    const n = this.cur.mantras.length, done = this.todayRounds.filter((r) => r.complete).length, goal = this.settings.goalRounds;
    this.sheet(this.roundName(), `${done} done today${n ? `, ${n} of ${this.cur.beads} in this one` : ''}.`, [
      n ? ['End this round here', 'Saved as an unfinished round', () => this.completeRound('manual')] : null,
      n ? ['Start this round again', 'Back to zero, nothing saved', async () => { if (await this.confirm(`Clear these ${n}?`, 'They will not be saved.', 'Clear', true)) { this.cur = this.newRound(this.cur.ptBefore); this.leaveMissed(); await this.saveCur(); this.showBelow(); this.render(); } }] : null,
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
    this.trouble = '';
    this.showSound(null);
    this.render();
    try {
      await this.testing?.leave();
      await this.openMic();
      if (this.listener.fellBack) this.toast('The microphone you chose is not connected, so I am using the usual one.', 5000);
      this.state = 'listening';
      this.lastVoiceAt = Date.now();
      this.lockScreen(true);
    } catch (e) {
      this.state = 'idle';
      if (e.message !== 'cancelled') this.toast(this.micErrorText(e), 6000);
    }
    this.render();
  }
  async openMic() {
    await this.listener.start(this.micOptions());
    this.listener.setVoice(this.profile.weights, this.settings.sensitivity);
    this.listener.setMode('count');
    this.sound.reset();
    this.open = null;
    this.byHand = 0;
  }

  async pause() {
    if (this.state !== 'listening') return;
    this.state = 'stopping';
    await this.listener.finish();
    this.over();
    this.listener.setMode('idle');
    await this.listener.stop();
    this.state = 'idle';
    this.trouble = '';
    this.showSound(null);
    this.stage.forming(0);
    this.lockScreen(false);
    this.render();
  }
  // Listening has ended, and with it the stretch that was going on.
  over() {
    if (this.open) this.ended(maybeMissed(this.open, this.pace()));
    this.open = null;
    this.showMissed();
  }
  // Listening ended by itself. The reason stays on the screen until the person goes on.
  async halt(why) {
    await this.pause();
    this.showTrouble(`${why} I have stopped counting. Press “${$('#btn-start-label').textContent}”.`);
  }
  showTrouble(text) {
    this.trouble = text;
    this.showSound(this.issue);
  }
  // Nothing has come from the microphone for some seconds: a phone call, or another app. Say so at once,
  // then open the microphone afresh, and if that fails stop honestly.
  async soundGone(sec) {
    if (this.state !== 'listening' || this.reopening) return;
    if (sec >= 2 && !this.trouble) this.showTrouble('The sound has stopped, so nothing is being counted. I am trying to listen again…');
    if (sec < 6 || document.hidden) return;
    this.reopening = true;
    this.over();
    const again = Date.now() - (this.reopened || 0) < 60000; // once a minute at most: never keep knocking
    this.reopened = Date.now();
    try {
      await this.listener.stop();
      if (again) throw new Error('gone again');
      await this.openMic();
      this.showTrouble('');
    } catch {
      if (this.state === 'listening') { // not when the person pressed Pause meanwhile
        this.state = 'idle';
        await this.listener.stop();
        this.lockScreen(false);
        this.render();
        this.showTrouble(`The sound was interrupted. I have stopped counting. Press “${$('#btn-start-label').textContent}”.`);
      }
    }
    this.reopening = false;
  }

  // A plain note under the count when the microphone can't hear well (see soundcheck.js).
  showSound(issue) {
    this.issue = issue;
    const text = this.trouble || (this.unsafe ? 'This device could not save your count. Please keep the app open and free some space.' : issue ? issueText(issue, this.listener.info?.bluetooth) : '');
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
    if (m.open && this.state === 'listening') this.open = m.open;
    const p = m.progress;
    if (p && this.textKind !== 'pt' && this.state === 'listening') {
      const mm = p.inMantra && p.cls !== 'pt', on = mm ? p.line : -1;
      if (on !== this.line) { this.line = on; document.querySelectorAll('#mantra-text .ln').forEach((l, i) => l.classList.toggle('on', i === on)); }
      this.stage.forming(mm ? p.pos : 0);
    }
  }

  tick() {
    if (this.today && this.today !== localDate()) this.newDay();
    if (this.pendingSay) this._maybeSay();
    const t = activeMs(withSkipped(this.cur), this.state === 'listening' ? Date.now() : null), text = fmtDur(t);
    if ($('#chip-round-time').textContent !== text) $('#chip-round-time').textContent = text;
    if (this.state === 'listening' && this.settings.autoStopMin && Date.now() - this.lastVoiceAt > this.settings.autoStopMin * 60000) {
      this.halt(`I heard no chanting for ${this.settings.autoStopMin} minutes.`);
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
    $('#round-line').textContent = this.roundName();
    $('#calm-round').textContent = `Round ${this.roundNumber}`;
    this.mood();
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
    this.notes();
    st.reglass(60);
    this.showBelow();
    this.tick();
  }

  // With the course on: the name of this round and what it is for, also while listening.
  mood() {
    const m = this.settings.soulful && course.malas?.[(this.roundNumber - 1) % 16], el = $('#mood'), was = el.hidden + el.textContent;
    if (this.settings.soulful && !course.malas && performance.now() > (this.moodAt || 0)) { this.moodAt = performance.now() + 30000; course.load().then(() => this.mood(), () => {}); }
    el.hidden = !m;
    if (m) { el.firstElementChild.textContent = m.name; el.lastElementChild.textContent = m.mean; }
    if (was !== el.hidden + el.textContent) { this.notes(); this.stage.reglass(100); }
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
      this.closeDone();
      this.asking = true;
      let out;
      layers.push(() => { this.asking = false; ov.classList.remove('show'); ov.onclick = null; resolve(out); });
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

  // the Mac and Android apps, the one for this device first; always the newest release
  getApp() {
    const from = 'https://github.com/ZephyrSai/japa-companion/releases/latest/download/', android = /Android/.test(navigator.userAgent), apple = /iPhone|iPad/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
    const list = [
      ['JapaCompanion-Mac.zip', 'For Mac', 'macOS 13 or later. Open the file, then drag the app into Applications. If the Mac will not open it: System Settings, Privacy & Security, Open Anyway.'],
      ['SoulfulJapa-Android.apk', 'For Android', 'Android 12 or later. Open the file, and allow the installation when the phone asks.'],
    ];
    if (android) list.reverse();
    return this.dialog((panel, done) => {
      panel.innerHTML = `<h2>Get the app</h2><p class="muted small">Works without internet. It keeps its own count and learns your voice once.</p>
        <div class="apps">${list.map(([file, name, how], i) => `<a class="btn ${i ? '' : 'main '}wide" href="${from}${file}">${name}</a><p class="small muted">${how}</p>`).join('')}${apple ? '<p class="small muted">On an iPhone or iPad use this website: press Share, then Add to Home Screen.</p>' : ''}</div>
        <div class="btn-row"><button class="btn" id="cf-no">Close</button></div>`;
      $('#cf-no').onclick = () => done();
    });
  }

  async saveSettings(patch) {
    const before = this.settings;
    this.settings = { ...this.settings, ...patch };
    await kv.set('settings', this.settings).catch(() => this.toast('This device could not save that choice.'));
    if (patch.beads && patch.beads !== before.beads) {
      const n = this.cur.mantras.length;
      if (!n) this.cur = this.newRound(this.cur.ptBefore);
      else if (n < patch.beads) this.cur.beads = patch.beads;
      else this.toast(`This round keeps its ${this.cur.beads} mantras. The next one will have ${patch.beads}.`, 5000);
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
    $('#cover').onclick = (e) => { const apps = e.target.closest('#cover-apps'); this.enter(!apps && !e.target.closest('#cover-window')); if (apps) this.getApp(); };
    $('#btn-start').onclick = () => (this.state === 'listening' ? this.pause() : this.start());
    $('#btn-plus').onclick = () => this.plusOne();
    for (const [q, yes, no] of [['#missed', () => this.addMissed(), () => this.leaveMissed()], ['#below', () => this.countBelow(), () => this.leaveBelow()]]) {
      $(q + ' .yes').onclick = () => this.answer(yes);
      $(q + ' .leave').onclick = () => this.answer(no);
    }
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
    this.stage.ontap = () => {
      if (this.place !== 'japa' || performance.now() < (this.deaf || 0)) return;
      this.closeDone();
      if (this.settings.countMode === 'tap') this.one();
    };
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
