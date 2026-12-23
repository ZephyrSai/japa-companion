// Journey (today and over time), one round, and Settings.
import { rounds as roundsDB, details as detailsDB, events as eventsDB, kv, exportAll, importAll, wipe, localDate } from './store.js';
import { dayAggregate, lastNDates, streak, fmtDur, fmtNum, unpackDetails, roundMs } from './stats.js';
import { barChart, lineChart, heatmap } from './charts.js';
import { SCRIPTS, LINE_NAMES, clarityWord, GURU } from './texts.js';
import { Engine } from './ear/engine.js';
import { scoreRecord } from './ear/voice.js';
import { MicPicker } from './mics.js';
import { HOURS, GROUNDS } from './leaf.js';
import { course, picture, mediaURL } from './course.js';
import * as layers from './layers.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const timeOf = (ms) => new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const dayLabel = (d) => new Date(d + 'T12:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const kpi = (label, value, sub = '') => `<div class="kpi"><div class="label">${label}</div><div class="value">${value}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;

const toText = (q) => { let o = ''; for (let i = 0; i < q.length; i += 8192) o += String.fromCharCode(...q.subarray(i, i + 8192)); return btoa(o); };
const fromText = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));

const icon = (n) => `<svg><use href="#i-${n}"/></svg>`;
const heads = (t, extra = '') => `<div class="head"><h1>${t}</h1>${extra}${GURU}</div>`;
const COURSE_CACHE = 'japa-course-1'; // same name in sw.js

// a chart behind "More" is drawn when it is opened
const when = (sel, draw) => {
  const e = $(sel), d = e?.closest('details');
  if (!e) return;
  if (!d || d.open) draw(e); else d.addEventListener('toggle', () => { if (d.open && !e.firstChild) draw(e); });
};

export class Views {
  constructor(app) {
    this.app = app;
    this.range = 30;
    this.opened = {}; // which "More" is open
  }
  invalidate() { if (this.app.place === 'journey') this.journey(); }
  show(place, arg) { this[place](arg); $('#scr-' + place).scrollTop = 0; }
  top(place) { $('#scr-' + place)?.scrollTo({ top: 0, behavior: 'smooth' }); }

  more(key, label, html) { return `<details class="more" data-more="${key}" ${this.opened[key] ? 'open' : ''}><summary>${label}</summary>${html}</details>`; }
  wireMore(el) { el.querySelectorAll('[data-more]').forEach((d) => d.addEventListener('toggle', () => (this.opened[d.dataset.more] = d.open))); }

  // ---------------- JOURNEY ----------------
  async journey() {
    const app = this.app, goal = app.settings.goalRounds, el = $('#scr-journey'), y = el.scrollTop, N = this.range;
    await app.refreshToday();
    const rs = app.todayRounds, d = localDate(), agg = dayAggregate(rs, goal), cur = app.cur.mantras.length;
    const pts = (await eventsDB.between(d, d)).filter((e) => e.type === 'pt').length;
    const dates = lastNDates(N), all = await roundsDB.all(), byDate = {}, days = {};
    for (const r of all) (byDate[r.date] ||= []).push(r);
    for (const [k, v] of Object.entries(byDate)) days[k] = dayAggregate(v, goal);
    const inRange = dates.map((x) => days[x] || null), active = inRange.filter((a) => a && (a.rounds || a.mantras)), st = streak(days, goal), hist = (await kv.get('profileHistory')) || [];
    const roundMins = all.filter((r) => r.complete && dates.includes(r.date)).map((r) => roundMs(r) / 60000), cl = active.filter((a) => a.clarity != null), mean = (a) => a.reduce((x, v) => x + v, 0) / a.length;
    // someone on their third day is measured over three days, not over the whole month
    const began = dates.findIndex((x) => x >= Object.keys(byDate).sort()[0]), span = N - Math.max(0, began);
    const g = rs.filter((r) => r.goal && r.scored), scored = g.reduce((n, r) => n + r.scored, 0), reached = g.reduce((n, r) => n + r.reached, 0);
    let nth = 0; // only whole rounds are numbered, as on the main screen
    el.innerHTML = `${heads('Journey')}
      <div class="group pad today"><span id="jr-lotus"></span><div>
        <strong>${agg.rounds}<small>of ${goal} rounds</small></strong>
        <p class="muted" style="margin-top:6px">${fmtNum(agg.mantras + cur)} mantras today${agg.minutes ? `, ${fmtDur(agg.minutes * 60000, true)}` : ''}</p>
        ${cur ? `<p class="muted small">${cur} of ${app.cur.beads} in this round</p>` : ''}${pts ? `<p class="muted small">Pañca-tattva chanted ${pts} time${pts > 1 ? 's' : ''}</p>` : ''}</div></div>
      ${rs.length ? `<div class="group pad"><div class="facts">
        ${kpi('Average round', agg.avgRoundMin ? fmtDur(agg.avgRoundMin * 60000, true) : '—', 'breaks not counted')}
        ${kpi('Clarity', agg.clarity != null ? agg.clarity + '%' : '—', agg.clarity != null ? `${clarityWord(agg.clarity)}, beside your own clear chanting` : '')}
        ${kpi('Held to the end', agg.sustain != null ? Math.round(agg.sustain) + '%' : '—', 'end of a round beside its start')}
        ${scored ? kpi(`Reached ${g[g.length - 1].goal}%`, Math.round((100 * reached) / scored) + '%', `${reached} of ${scored} mantras`) : kpi('Started', agg.firstStart ? timeOf(agg.firstStart) : '—', 'first round today')}</div></div>
      <h2>Today’s rounds</h2><div class="group">${rs.map((r) => this.roundRow(r, r.complete ? ++nth : '')).join('')}</div>` : ''}
      ${all.length ? `<h2>Rounds each day</h2>
      <div class="seg wide" id="tr-range" role="group" aria-label="Time range">${[[7, 'Week'], [30, 'Month'], [90, '3 months'], [365, 'Year']].map(([v, l]) => `<button aria-pressed="${v === N}" data-v="${v}">${l}</button>`).join('')}</div>
      <div class="group pad"><div id="ch-tr-rounds"></div></div>
      ${this.more('journey', 'All charts', `<div class="group pad"><div class="facts">
        ${kpi('Days in a row', st, `with ${goal} rounds or more`)}
        ${kpi('Rounds a day', (active.reduce((x, a) => x + a.rounds, 0) / span).toFixed(1), span < N ? 'average since you began' : `average, last ${N} days`)}
        ${kpi('Time for a round', roundMins.length ? fmtDur(mean(roundMins) * 60000, true) : '—', 'average')}
        ${kpi('Clarity', cl.length ? Math.round(mean(cl.map((a) => a.clarity))) + '%' : '—', 'average')}
        ${kpi('Mantras', fmtNum(all.reduce((x, r) => x + r.count, 0)), 'since you began')}
        ${kpi('Hours of japa', (all.reduce((x, r) => x + roundMs(r), 0) / 3600000).toFixed(1), 'since you began')}</div></div>
      <div class="wide-2" style="margin-top:12px">
      <div class="group pad"><h2>Minutes for a round</h2><div id="ch-tr-mins"></div></div>
      <div class="group pad"><h2>Clarity <small>100% is your own clear chanting</small></h2><div id="ch-tr-clarity"></div></div>
      <div class="group pad"><h2>Held to the end <small>100% means fully held</small></h2><div id="ch-tr-sustain"></div></div>
      <div class="group pad"><h2>Calendar <small>brighter is nearer to ${goal} rounds</small></h2><div id="ch-tr-cal"></div></div>
      <div class="group pad"><h2>Time of day</h2><div id="ch-tr-hours"></div></div></div>
      ${hist.length > 1 ? `<p class="note">Your voice was learned again on ${hist.slice(1).map((h) => new Date(h.at).toLocaleDateString()).join(', ')}. Clarity before and after that is measured against different recordings of you.</p>` : ''}`)}`
      : '<div class="group pad empty">Your rounds, their times and your clarity gather here after the first round.</div>'}`;
    const lotus = app.stage.leaf.lotusStill(app.petalCount(), 148);
    if (lotus) $('#jr-lotus').append(lotus);
    el.querySelectorAll('[data-round]').forEach((x) => (x.onclick = () => app.go('round', x.dataset.round)));
    this.wireMore(el);
    if (all.length) { el.querySelectorAll('#tr-range button').forEach((b) => (b.onclick = () => { this.range = +b.dataset.v; this.journey(); })); this.trends(dates, inRange, days, all, goal, N); }
    el.scrollTop = y;
  }
  trends(dates, inRange, agg, all, goal, N) {
    const lbl = (d) => (N <= 31 ? String(+d.slice(8)) : dayLabel(d));
    when('#ch-tr-rounds', (e) => barChart(e, dates.map((d, i) => ({ label: lbl(d), value: inRange[i]?.rounds || 0, tip: [`${inRange[i]?.rounds || 0} rounds`, dayLabel(d), inRange[i] ? `${fmtNum(inRange[i].mantras)} mantras` : ''].filter(Boolean) })), {
      title: 'Rounds per day', color: 'var(--series-1)', ref: { value: goal, label: `goal ${goal}` }, table: true, columns: ['Day', 'Rounds'],
    }));
    when('#ch-tr-mins', (e) => lineChart(e, dates.map((d, i) => ({ y: inRange[i]?.avgRoundMin != null ? +inRange[i].avgRoundMin.toFixed(1) : null, label: lbl(d), tip: [inRange[i]?.avgRoundMin ? fmtDur(inRange[i].avgRoundMin * 60000, true) : '—', dayLabel(d)] })), {
      title: 'Minutes per round', color: 'var(--series-3)', yMin: 0, fmtAxis: (v) => Math.round(v) + 'm', table: true, columns: ['Day', 'Minutes'],
    }));
    when('#ch-tr-clarity', (e) => lineChart(e, dates.map((d, i) => ({ y: inRange[i]?.clarity ?? null, label: lbl(d), tip: [String(inRange[i]?.clarity ?? '—'), dayLabel(d)] })), {
      title: 'Clarity per day', color: 'var(--series-2)', yMin: 0, yMax: 100, table: true, columns: ['Day', 'Clarity'],
    }));
    when('#ch-tr-sustain', (e) => lineChart(e, dates.map((d, i) => ({ y: inRange[i]?.sustain != null ? Math.round(inRange[i].sustain) : null, label: lbl(d), tip: [inRange[i]?.sustain != null ? Math.round(inRange[i].sustain) + '%' : '—', dayLabel(d)] })), {
      title: 'Sustain per day', color: 'var(--series-2)', yMin: 0, yMax: 120, ref: { value: 100, label: 'held fully' }, table: true, columns: ['Day', 'Sustain %'],
    }));
    const cal = lastNDates(18 * 7);
    when('#ch-tr-cal', (e) => heatmap(e, cal.map((d) => ({ date: d, value: agg[d] ? agg[d].rounds / goal : 0, tip: [`${agg[d]?.rounds || 0} rounds`, dayLabel(d)] }))));
    const hrs = new Array(24).fill(0);
    for (const r of all) if (dates.includes(r.date)) hrs[new Date(r.startedAt).getHours()]++;
    when('#ch-tr-hours', (e) => barChart(e, hrs.map((v, h) => ({ label: h % 6 === 0 ? `${(h % 12) || 12}${h < 12 ? 'am' : 'pm'}` : '', value: v, tip: [`${v} round${v === 1 ? '' : 's'}`, `${(h % 12) || 12}:00 ${h < 12 ? 'am' : 'pm'}`] })), {
      title: 'Rounds by starting hour', color: 'var(--series-1)', xEvery: 1, height: 140, table: true, columns: ['Hour', 'Rounds'],
    }));
  }

  roundRow(r, n) {
    return `<button class="row-b" data-round="${r.id}"><span class="no" style="--p:${Math.min(100, (100 * r.count) / r.beads)}">${n}</span>
      <span><b>${fmtDur(roundMs(r), true)}${r.complete ? '' : `, ${r.count} of ${r.beads}`}</b><small>${[timeOf(r.startedAt), r.clarity != null ? `clarity ${r.clarity}%` : '', r.goal && r.scored ? `${r.reached} of ${r.scored} reached ${r.goal}%` : ''].filter(Boolean).join(', ')}</small></span>${icon('next')}</button>`;
  }

  // ---------------- ROUND DETAIL ----------------
  async round(id) {
    const el = $('#scr-round');
    const r = await roundsDB.get(id);
    if (!r) { el.innerHTML = '<div class="empty">Round not found.</div>'; return; }
    const ms = unpackDetails(await detailsDB.get(id));
    const profile = this.app.profile;
    const ref = profile ? profile.naturalDur || profile.clearDur : null;
    el.innerHTML = `<div class="head"><button class="icon" id="rn-back" aria-label="Back">${icon('back')}</button><h1 style="font-size:1.5em">${new Date(r.startedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}, ${timeOf(r.startedAt)}</h1></div>
      <div class="group pad"><div class="facts">
        ${kpi('Round time', fmtDur(roundMs(r), true), r.complete ? `${r.count} mantras` : `${r.count} of ${r.beads}, unfinished`)}
        ${kpi('Clarity', r.clarity != null ? r.clarity + '%' : '—', r.clarity != null ? clarityWord(r.clarity) : '')}
        ${r.goal && r.scored ? kpi(`Reached ${r.goal}%`, `${r.reached} of ${r.scored}`, r.leftOut ? `${r.leftOut} below it not counted` : 'your clarity goal') : ''}
        ${kpi('Held to the end', r.sustain != null ? r.sustain + '%' : '—', 'last third beside the first')}</div></div>
      <div class="group pad" style="margin-top:12px"><h2>Clarity through the round <small>each dot is one mantra</small></h2><div id="ch-rd-clarity"></div></div>
      ${r.manual || r.removed ? `<p class="note">${r.manual ? `${r.manual} added by hand` : ''}${r.manual && r.removed ? ', ' : ''}${r.removed ? `${r.removed} taken off by hand` : ''}</p>` : ''}
      ${this.more('round', 'More about this round', `<div class="group pad"><div class="facts">
        ${kpi('Chanting', fmtDur(r.chantMs, true), `short pauses ${fmtDur(Math.max(0, roundMs(r) - r.chantMs), true)}${r.longPauses ? `; ${r.longPauses} break${r.longPauses > 1 ? 's' : ''} of ${fmtDur(r.longPauseMs, true)} left out` : ''}`)}
        ${kpi('Steadiness', r.steadiness ?? '—', 'how even the clarity was')}
        ${kpi('Each mantra', r.avgSec ? r.avgSec.toFixed(1) + ' s' : '—', r.pace ? `${r.pace.toFixed(2)} times your usual` : '')}</div></div>
      <div class="wide-2" style="margin-top:12px"><div class="group pad"><h2>Seconds for a mantra</h2><div id="ch-rd-dur"></div></div>
      <div class="group pad"><h2>Clarity by line of the mantra</h2><div id="ch-rd-lines"></div></div></div>`)}
      <button class="btn wide" id="rd-del" style="margin-top:14px">Delete this round</button>`;
    $('#rn-back').onclick = () => layers.pop();
    this.wireMore(el);
    $('#rd-del').onclick = async () => {
      if (await this.app.confirm('Delete this round?', 'This cannot be undone.', 'Delete', true)) {
        await roundsDB.del(id); await detailsDB.del(id);
        await this.app.refreshToday(); this.app.render();
        layers.pop();
      }
    };
    const auto = ms.map((m, i) => ({ ...m, i: i + 1 })).filter((m) => !m.m);
    const t0 = ms.length ? ms[0].s : r.startedAt;
    if (auto.some((m) => m.c != null)) {
      lineChart($('#ch-rd-clarity'), auto.map((m) => ({ y: m.c, label: String(m.i), tip: [m.c == null ? '—' : String(m.c), `Mantra ${m.i} · ${clarityWord(m.c)}`, `at ${fmtDur(m.s - t0)}`] })), {
        title: 'Clarity per mantra', yMin: 0, yMax: 100, smooth: 4, color: 'var(--series-2)', area: true, table: true, columns: ['Mantra', 'Clarity'],
        ref: r.goal ? { value: r.goal, label: `your goal ${r.goal}%` } : r.clarity != null ? { value: r.clarity, label: `average ${r.clarity}%` } : null,
      });
    } else $('#ch-rd-clarity').innerHTML = '<div class="empty">No clarity for hand-counted mantras.</div>';
    if (auto.length) {
      when('#ch-rd-dur', (e) => lineChart(e, auto.map((m) => ({ y: +((m.e - m.s) / 1000).toFixed(1), label: String(m.i), tip: [`${((m.e - m.s) / 1000).toFixed(1)} s`, `Mantra ${m.i}`] })), {
        title: 'Seconds per mantra', yMin: 0, smooth: 4, color: 'var(--series-3)', table: true, columns: ['Mantra', 'Seconds'], fmtAxis: (v) => v.toFixed(0) + 's',
        ref: ref ? { value: ref, label: `usual ${ref.toFixed(1)}s` } : null,
      }));
    } else $('#ch-rd-dur').innerHTML = '<div class="empty">—</div>';
    if (r.lines && r.lines.some((v) => v != null)) {
      when('#ch-rd-lines', (e) => {
      barChart(e, r.lines.map((v, i) => ({ label: `Line ${i + 1}`, value: v || 0, tip: [String(v ?? '—'), LINE_NAMES[i]] })), {
        title: 'Clarity by line', color: 'var(--series-2)', xEvery: 1, height: 150, max: 100, table: true, columns: ['Line', 'Clarity'],
      });
      const lows = r.lines.map((v, i) => ({ v, i })).filter((x) => x.v != null).sort((a, b) => a.v - b.v);
      if (lows.length === 4 && lows[3].v - lows[0].v >= 8) e.insertAdjacentHTML('beforeend', `<p class="muted small">“${esc(LINE_NAMES[lows[0].i].split(' · ')[1])}” was the softest line this round.</p>`);
      });
    } else $('#ch-rd-lines').innerHTML = '<div class="empty">—</div>';
  }

  // ---------------- SETTINGS ----------------
  settings() {
    const app = this.app, s = app.settings, p = app.profile;
    const el = $('#scr-settings');
    const sel = (key, opts) => `<select data-key="${key}">${opts.map(([v, l]) => `<option value="${v}" ${String(s[key]) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    const sw = (key) => `<label class="switch"><input type="checkbox" data-key="${key}" ${s[key] ? 'checked' : ''}><span></span></label>`;
    const seg = (key, opts) => `<div class="seg" data-seg="${key}">${opts.map(([v, l]) => `<button data-v="${v}" aria-pressed="${s[key] === v}">${l}</button>`).join('')}</div>`;
    const row = (label, ctl, sub = '', stack = false) => `<div class="set-row${stack ? ' stack' : ''}"><div class="lbl">${label}${sub ? `<small>${sub}</small>` : ''}</div>${ctl.replace(/<(select|input)(?![^>]*aria-label)/, `<$1 aria-label="${esc(label.replace(/<[^>]*>/g, ''))}"`)}</div>`;
    const samples = p ? p.takes.reduce((n, t) => n + (t.mantras || 0), 0) : 0;
    el.innerHTML = `<div class="head"><button class="icon" id="st-back" aria-label="Back">${icon('back')}</button><h1>Settings</h1>${GURU}</div>
      <div class="group">
        ${row('<b>Soulful Japa</b>', `<label class="switch"><input type="checkbox" id="st-soul" ${s.soulful ? 'checked' : ''}><span></span></label>`, 'Adds the course, practice and daily thoughts to your chanting')}
        ${row('Background', `<div class="grounds" role="radiogroup" aria-label="Background">${Object.entries(GROUNDS).map(([k, v]) => `<button role="radio" aria-checked="${s.ground === k}" data-ground="${k}"><i></i>${v}</button>`).join('')}</div>`, '', true)}
        ${row('Light or dark', seg('theme', [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']]))}
        ${row('Rounds each day', `<div class="stepper"><button data-step="-1" aria-label="Fewer rounds">${icon('minus')}</button><output id="goal-out">${s.goalRounds}</output><button data-step="1" aria-label="More rounds">${icon('plus')}</button></div>`)}
        ${row('Count by', seg('countMode', [['voice', 'Voice'], ['tap', 'Tap']]))}
        ${row('Text size', seg('textSize', [['normal', 'A'], ['large', 'A+'], ['xl', 'A++']]))}</div>
      <h2>Clarity goal</h2><div class="group pad" id="st-goal"></div>
      <h2>Your voice</h2><div class="group"><div id="st-mic"></div><div class="pad">
        ${p ? `<p class="muted small">Learned ${new Date(p.createdAt).toLocaleDateString()}${p.updatedAt ? `, more added ${new Date(p.updatedAt).toLocaleDateString()}` : ''}, from ${samples} mantras${p.pt ? ' and the Pañca-tattva' : ''}. A clear mantra takes you about ${p.clearDur.toFixed(1)} s${p.naturalDur ? `, your usual one ${p.naturalDur.toFixed(1)} s` : ''}.</p>` : '<p class="muted small">Not learned yet.</p>'}
        <div class="btn-col">${p ? '<button class="btn" id="st-add">Add more samples</button>' : ''}<button class="btn" id="st-relearn">${p ? 'Learn again from the start' : 'Learn my voice'}</button></div>
        <p class="muted small">If counting misses mantras, add samples: three at your usual pace, twice.</p></div></div>
      ${this.more('settings', 'More settings', `<div class="group">
        ${row('Your name', `<input type="text" data-key="name" value="${esc(s.name)}" placeholder="optional" maxlength="30">`, 'for the greeting')}
        ${row('Mantras in a round', sel('beads', [[108, '108, full mala'], [54, '54'], [27, '27'], [16, '16'], [8, '8']]))}
        ${row('Pañca-tattva ends a round', sw('ptCloses'), 'if I am within 8 of the end when you chant it')}
        ${row('Mantra script', sel('script', Object.entries(SCRIPTS).map(([k, v]) => [k, v.name])))}
        ${s.theme === 'auto' ? row('Hour of the light', sel('sky', Object.entries(HOURS))) : ''}
        ${row('Movement', seg('motion', [['full', 'Flowing'], ['still', 'Still']]))}
        ${row('Full screen', sw('fullScreen'), 'fills the screen from the first touch')}
        ${row('Keep the screen on while chanting', sw('wakeLock'))}</div>
      <h2>Listening</h2><div class="group">
        ${row('How carefully I count', seg('sensitivity', [['lenient', 'Gentle'], ['normal', 'Normal'], ['strict', 'Strict']]), 'Gentle also counts mantras that are hard to hear', true)}
        ${row('Stop after silence of', sel('autoStopMin', [[0, 'Never'], [10, '10 min'], [20, '20 min'], [40, '40 min']]))}
        ${row('Pause that ends a setup recording', sel('takePause', [[1.5, '1.5 s'], [2, '2 s'], [3, '3 s'], [4, '4 s']]))}
        ${row('The device’s own sound cleaning', sw('micProcessing'), 'learn your voice again after changing this')}</div>
      <h2>Check a recording</h2><div class="group pad"><p class="muted small">Pick any audio of your chanting and see how many I count. It is only read here.</p><div class="btn-col">
        <label class="btn${p ? '' : ' disabled'}">Check a recording<input type="file" accept="audio/*,video/*" id="st-file" hidden ${p ? '' : 'disabled'}></label></div>
        <div id="st-file-out" class="small" role="status"></div>
</div>
      <h2>When a round is complete</h2><div class="group">${row('Soft bell', sw('bell'))}${row('Say it aloud', sw('announce'))}${row('Vibrate', sw('vibrate'))}</div>
      ${s.soulful ? `<h2>The course without internet</h2><div class="group pad" id="st-off"><p class="muted small">Once you have opened the course, all its text is kept on this device. Pictures, recordings and videos are kept as you open them.</p><div class="btn-col"><button class="btn" id="st-keep">Keep everything (50 MB)</button></div></div>` : ''}
      ${window.webkit?.messageHandlers?.japa ? '' : `<h2>On your Mac or Android phone</h2><div class="group pad"><p class="muted small">The same counter as an app of its own, also without internet.</p><div class="btn-col"><button class="btn" id="st-apps">Get the app</button></div></div>`}
      <h2>Your data</h2><div class="group pad"><p class="muted small">Everything is stored only on this device. Save a backup now and then, and before changing phones.</p>
        <div class="btn-col"><button class="btn" id="st-export">Save a backup</button><button class="btn" id="st-csv">Export a spreadsheet</button><label class="btn">Restore a backup<input type="file" accept="application/json,.json" id="st-import" hidden></label><button class="btn" id="st-wipe">Delete all data</button></div></div>
      <h2>About</h2><div class="group pad small"><p>Japa Companion counts each Hare Kṛṣṇa mahā-mantra by listening for its words, tuned to how you chant. No account, no recordings kept, nothing sent anywhere. Clarity is a gentle guide against your own voice, never a judgement.</p><p class="muted" style="margin-top:10px">The course is Soulful Japa by Madhu Pandit Dasa, ISKCON Bangalore, included with permission.</p></div>`)}`;

    $('#st-back').onclick = () => layers.pop();
    if ($('#st-apps')) $('#st-apps').onclick = () => app.getApp();
    this.wireMore(el);
    this.goalBox();
    if (s.soulful) this.offline();
    $('#st-soul').onchange = (e) => { const y = el.scrollTop; app.soulful(e.target.checked).then(() => { this.settings(); el.scrollTop = y; }); };
    new MicPicker(app, $('#st-mic'));
    el.querySelectorAll('[data-ground]').forEach((b) => {
      const pic = app.stage.leaf.groundStill(b.dataset.ground, 104, 76);
      if (pic) b.firstChild.append(pic);
      b.onclick = () => { app.saveSettings({ ground: b.dataset.ground }); el.querySelectorAll('[data-ground]').forEach((x) => x.setAttribute('aria-checked', String(x === b))); };
    });
    const save = (patch) => app.saveSettings(patch).then(() => { const y = el.scrollTop; this.settings(); el.scrollTop = y; });
    el.querySelectorAll('select[data-key]').forEach((x) => (x.onchange = () => {
      const v = x.value;
      save({ [x.dataset.key]: isNaN(+v) ? v : +v });
    }));
    el.querySelectorAll('input[type=checkbox][data-key]').forEach((x) => (x.onchange = () => app.saveSettings({ [x.dataset.key]: x.checked })));
    el.querySelector('input[data-key=name]').onchange = (e) => app.saveSettings({ name: e.target.value.trim() });
    el.querySelectorAll('[data-seg]').forEach((g) => g.querySelectorAll('button').forEach((b) => (b.onclick = () => save({ [g.dataset.seg]: b.dataset.v }))));
    el.querySelectorAll('[data-step]').forEach((b) => (b.onclick = () => {
      const v = Math.max(1, Math.min(64, app.settings.goalRounds + +b.dataset.step));
      app.saveSettings({ goalRounds: v });
      $('#goal-out').textContent = v;
    }));
    $('#st-relearn').onclick = async () => {
      if (app.state === 'listening') await app.pause();
      if (p && !(await app.confirm('Learn your voice again?', 'Your past rounds stay. New clarity scores will use the new baseline.', 'Start'))) return;
      app.setup.open('full');
    };
    if ($('#st-add')) $('#st-add').onclick = async () => { if (app.state === 'listening') await app.pause(); app.setup.open('add'); };
    $('#st-file').onchange = (e) => e.target.files[0] && this.checkRecording(e.target.files[0]);
    $('#st-export').onclick = () => this.exportJSON();
    $('#st-csv').onclick = () => this.exportCSV();
    $('#st-import').onchange = (e) => e.target.files[0] && this.importJSON(e.target.files[0]);
    $('#st-wipe').onclick = async () => {
      if (!(await app.confirm('Delete all data?', 'All rounds, history and your voice profile will be erased from this phone. This cannot be undone.', 'Delete everything', true))) return;
      if (!(await app.confirm('Are you sure?', 'Last chance — consider saving a backup first.', 'Yes, delete', true))) return;
      if (app.state === 'listening') await app.pause();
      await wipe();
      localStorage.removeItem('japa-rescue');
      location.reload();
    };
  }

  // ---------- the clarity goal ----------
  // The last 108 scored mantras, so the person can pick a number that means something for them.
  async recent() {
    const out = [...this.app.cur.mantras, ...(this.app.cur.below || [])].map((m) => m.c).filter((c) => c != null);
    for (const r of (await roundsDB.all()).sort((a, b) => b.startedAt - a.startedAt)) {
      if (out.length >= 108) break;
      const d = await detailsDB.get(r.id);
      if (d) out.push(...d.m.map((m) => m[2]).filter((c) => c >= 0), ...(d.b || []).map((m) => m[2]));
    }
    return out.slice(0, 108);
  }
  async goalBox() {
    const box = $('#st-goal'), app = this.app, c = await this.recent(), n = c.length, bins = new Array(11).fill(0), s = c.slice().sort((a, b) => a - b);
    if (!box) return;
    for (const v of c) bins[Math.max(0, Math.min(10, Math.floor((v - 45) / 5)))]++;
    const top = Math.max(1, ...bins), g0 = app.settings.clarityGoal;
    box.innerHTML = `<p class="muted small">How close each mantra should be to your own clear chanting.</p>
      <div class="range"><output id="cg-out"></output><div class="spread" aria-hidden="true" ${n ? '' : 'hidden'}>${bins.map((b, i) => `<i style="left:${(i * 100) / 11 + 1}%;width:${100 / 11 - 2}%;height:${b ? 8 + (92 * b) / top : 0}%"></i>`).join('')}</div>
      <input type="range" id="cg" min="45" max="100" step="5" value="${g0 || 45}" aria-label="Clarity goal, per cent"><div class="scale"><span>Off</span><span>100%</span></div></div>
      <p class="small" id="cg-say" role="status"></p>
      <div id="cg-then"><div class="set-row stack"><div class="lbl">A mantra below it</div><div class="seg wide" id="cg-act" style="flex:1;margin:0"><button data-v="mark">Count and mark</button><button data-v="skip">Don’t count</button></div></div></div>
      <p class="muted small" style="margin-top:8px">It is measured against your own voice, so illness, tiredness or a noisy room lowers it.</p>`;
    const r = $('#cg'), draw = () => {
      r.style.setProperty('--v', (r.value - 45) / 55);
      const g = +r.value < 50 ? 0 : Math.min(95, +r.value), pass = c.filter((v) => v >= g).length;
      $('#cg-out').textContent = g ? g + '%' : 'Off';
      r.setAttribute('aria-valuetext', g ? g + '%' : 'Off');
      box.querySelectorAll('.spread i').forEach((x, i) => x.classList.toggle('under-goal', !!g && 45 + i * 5 < g));
      $('#cg-say').textContent = !n ? 'After your first round I can show here where your mantras usually fall.' : g ? `${pass} of your last ${n} mantras reach ${g}%.` : `Half of your last ${n} mantras were ${s[n >> 1]}% or clearer, and one in ten was below ${s[Math.floor(n / 10)]}%.`;
      $('#cg-then').hidden = !g;
      box.querySelectorAll('#cg-act button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === app.settings.belowGoal));
      return g;
    };
    r.oninput = draw;
    r.onchange = () => { if (+r.value > 95) r.value = 95; app.saveSettings({ clarityGoal: draw() }); };
    box.querySelectorAll('#cg-act button').forEach((b) => (b.onclick = () => app.saveSettings({ belowGoal: b.dataset.v }).then(draw)));
    draw();
  }

  // ---------- keep the pictures, recordings and videos on the device ----------
  async offline() {
    const box = $('#st-off'), btn = $('#st-keep');
    if (!('caches' in window)) { btn.closest('.btn-col').hidden = true; return; }
    try { await course.load(); } catch { return; }
    const urls = [...course.img.map((_, i) => picture(i)), ...course.media.filter((m) => m.type < 2).map(mediaURL)], store = await caches.open(COURSE_CACHE), have = new Set((await store.keys()).map((r) => new URL(r.url).pathname));
    const need = urls.filter((u) => !have.has(new URL(u, location.href).pathname)), done = () => { btn.textContent = 'Everything is on this device'; btn.disabled = true; };
    if (!box.isConnected) return;
    if (!need.length) return done();
    btn.onclick = async () => {
      btn.disabled = true; let n = urls.length - need.length, bad = 0; const list = need.slice();
      await Promise.all(Array.from({ length: 4 }, async () => { while (list.length) { const u = list.shift(); try { const r = await fetch(u); if (!r.ok) throw 0; await store.put(u, r); n++; } catch { bad++; if (bad > 8) list.length = 0; } btn.textContent = `Saving… ${Math.round((100 * n) / urls.length)}%`; } }));
      if (bad) { btn.disabled = false; btn.textContent = 'Some files did not arrive. Try again'; } else done();
    };
  }

  async checkRecording(file) {
    const app = this.app, out = $('#st-file-out');
    out.textContent = 'Reading the recording…';
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const buf = await ctx.decodeAudioData(await file.arrayBuffer());
      ctx.close();
      const n = buf.length, mono = new Float32Array(n);
      for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) mono[i] += d[i] / buf.numberOfChannels; }
      const recs = [];
      const eng = new Engine(buf.sampleRate, (m) => { if (m.type === 'mantras') recs.push(...m.recs); });
      eng.setSensitivity(app.settings.sensitivity);
      eng.setWeights(app.profile.weights);
      eng.setMode('count');
      const step = buf.sampleRate * 10;
      for (let i = 0; i < n; i += step) {
        const end = Math.min(n, i + step);
        for (let j = i; j < end; j += 128) eng.process(mono.subarray(j, Math.min(end, j + 128)));
        out.textContent = `Counting… ${Math.round((100 * end) / n)}%`;
        await new Promise((r) => setTimeout(r, 0));
      }
      eng.finish();
      const mm = recs.filter((r) => r.cls === 'mm'), pt = recs.filter((r) => r.cls === 'pt');
      const cl = mm.map((r) => scoreRecord(r, app.profile).c).filter((c) => c != null);
      const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
      out.innerHTML = `<b>${mm.length} mahā-mantras</b>${pt.length ? ` and ${pt.length} Pañca-tattva` : ''} in ${fmtDur(n / buf.sampleRate * 1000, true)} of audio.<br>
        ${mm.length ? `Average ${avg(mm.map((r) => r.end - r.start)).toFixed(1)} s for a mantra, clarity ${Math.round(avg(cl))}%${app.settings.clarityGoal ? `, ${cl.filter((c) => c >= app.settings.clarityGoal).length} of ${cl.length} reached ${app.settings.clarityGoal}%` : ''}.` : 'If there is chanting in it, try “Add more samples”, or let me count more gently (Listening, above).'}`;
      this.lastCheck = { mm: mm.length, pt: pt.length, recs };
    } catch (e) {
      console.warn('recording:', e);
      out.textContent = 'I could not read that file as a sound recording. Please choose an audio file, such as one from your phone’s recorder.';
    }
  }

  download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  async backupText() {
    const data = await exportAll(), p = data.kv.profile;
    delete data.kv.profileOld;
    // the voice: only the small setup patterns, as text. It is learned again from them after a restore.
    if (p) { const { weights, ...rest } = p; data.kv.profile = { ...rest, takes: p.takes.map((t) => ({ ...t, q: toText(t.q) })) }; }
    return JSON.stringify({ app: 'japa-companion', version: 1, exportedAt: new Date().toISOString(), data });
  }

  async exportJSON() {
    this.download(`japa-backup-${localDate()}.json`, await this.backupText(), 'application/json');
    this.app.toast('Backup saved to your downloads');
  }

  async exportCSV() {
    const all = (await roundsDB.all()).sort((a, b) => a.startedAt - b.startedAt);
    const head = ['date', 'start', 'end', 'mantras', 'complete', 'round_min', 'elapsed_min', 'chanting_min', 'pause_min', 'clarity', 'sustain_pct', 'steadiness', 'sec_per_mantra', 'pace_vs_usual', 'added_by_hand', 'removed_by_hand', 'pancha_tattva_before', 'clarity_goal', 'reached_goal', 'left_out'];
    const rows = all.map((r) => [r.date, new Date(r.startedAt).toLocaleTimeString(), new Date(r.endedAt).toLocaleTimeString(), r.count, r.complete ? 1 : 0, (roundMs(r) / 60000).toFixed(2), (r.wallMs / 60000).toFixed(2), (r.chantMs / 60000).toFixed(2), (r.pauseMs / 60000).toFixed(2), r.clarity ?? '', r.sustain ?? '', r.steadiness ?? '', r.avgSec ?? '', r.pace ?? '', r.manual, r.removed, r.ptBefore ? 1 : 0, r.goal ?? '', r.reached ?? '', r.leftOut ?? 0]);
    this.download(`japa-rounds-${localDate()}.csv`, [head, ...rows].map((r) => r.join(',')).join('\n'), 'text/csv');
  }

  async importJSON(file) {
    let j = null;
    try { j = JSON.parse(await file.text()); } catch {}
    if (j?.app !== 'japa-companion' || !j.data) { this.app.toast('That file is not a Japa Companion backup.', 5000); return; }
    const mine = this.app.cur.mantras.length;
    try {
      if (!(await this.app.confirm('Restore this backup?', `Saved ${new Date(j.exportedAt).toLocaleString()}. Its rounds are added to yours. Your settings and voice are replaced by the ones in it.${mine ? ` The round you are in, with ${mine} mantra${mine === 1 ? '' : 's'}, stays as it is.` : ''}`, 'Restore'))) return;
      if (this.app.state === 'listening') await this.app.pause();
      const prof = j.data.kv && j.data.kv.profile;
      if (prof && prof.takes) for (const t of prof.takes) t.q = fromText(t.q);
      await importAll(j.data, mine > 0);
      location.reload();
    } catch (e) {
      console.warn('restore:', e);
      this.app.toast('The backup could not be restored completely. Please try once more.', 5000);
    }
  }
}
