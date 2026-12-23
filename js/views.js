// Today, Trends, Round detail and Settings screens.
import { rounds as roundsDB, details as detailsDB, events as eventsDB, kv, exportAll, importAll, wipe, localDate } from './store.js';
import { dayAggregate, lastNDates, streak, fmtDur, fmtNum, unpackDetails, roundMs } from './stats.js';
import { barChart, lineChart, heatmap, ringSVG } from './charts.js';
import { SCRIPTS, LINE_NAMES, clarityWord } from './texts.js';
import { Engine } from './ear/engine.js';
import { scoreRecord } from './ear/voice.js';
import { MicPicker } from './mics.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const timeOf = (ms) => new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const dayLabel = (d) => new Date(d + 'T12:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const kpi = (label, value, sub = '') => `<div class="kpi"><div class="label">${label}</div><div class="value">${value}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;

const toText = (q) => { let o = ''; for (let i = 0; i < q.length; i += 8192) o += String.fromCharCode(...q.subarray(i, i + 8192)); return btoa(o); };
const fromText = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));

export class Views {
  constructor(app) {
    this.app = app;
    this.current = 'chant';
    this.range = 30;
  }

  invalidate() {
    if (this.current === 'today' || this.current === 'trends') this.show(this.current);
  }

  show(tab, arg) {
    this.current = tab;
    document.querySelectorAll('nav.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab || (tab === 'round' && b.dataset.tab === this.roundFrom))));
    document.querySelectorAll('section.screen').forEach((s) => s.classList.toggle('active', s.id === 'scr-' + tab));
    window.scrollTo(0, 0);
    if (tab === 'today') this.today();
    if (tab === 'trends') this.trends();
    if (tab === 'settings') this.settings();
    if (tab === 'round') this.round(arg);
  }

  // ---------------- TODAY ----------------
  async today() {
    const app = this.app, goal = app.settings.goalRounds;
    await app.refreshToday();
    const rs = app.todayRounds;
    const d = localDate();
    const agg = dayAggregate(rs, goal);
    const pts = (await eventsDB.between(d, d)).filter((e) => e.type === 'pt').length;
    const cur = app.cur.mantras.length;
    const el = $('#scr-today');
    el.innerHTML = `
      <div class="card goal-ring">
        ${ringSVG(agg.rounds, goal, 'Rounds today', `of ${goal}`)}
        <div>
          <div style="font-size:1.25em;font-weight:700">${agg.rounds ? `${agg.rounds} round${agg.rounds > 1 ? 's' : ''} today` : 'No rounds yet today'}</div>
          <div class="muted">${fmtNum(agg.mantras + cur)} mantras · ${fmtDur((agg.minutes || 0) * 60000, true)}</div>
          ${pts ? `<div class="muted small">Pañca-tattva chanted ${pts}×</div>` : ''}
          ${cur ? `<div class="muted small">Round in progress: ${cur} of ${app.cur.beads}</div>` : ''}
        </div>
      </div>
      <div class="kpis">
        ${kpi('Average round', agg.avgRoundMin ? fmtDur(agg.avgRoundMin * 60000, true) : '—', 'breaks not counted')}
        ${kpi('Clarity', agg.clarity ?? '—', agg.clarity != null ? clarityWord(agg.clarity) + ' · vs your baseline' : 'vs your baseline')}
        ${kpi('Sustain', agg.sustain != null ? Math.round(agg.sustain) + '%' : '—', 'end of round vs start')}
        ${kpi('Started', agg.firstStart ? timeOf(agg.firstStart) : '—', 'first round today')}
      </div>
      <div class="card"><h2>Time for each round</h2><div id="ch-today"></div></div>
      <div class="card"><h2>Rounds</h2>${rs.length ? `<ul class="round-list">${rs.map((r, i) => this.roundRow(r, i + 1)).join('')}</ul>` : '<div class="empty">Your rounds will appear here.</div>'}</div>`;
    if (rs.length) {
      barChart($('#ch-today'), rs.map((r, i) => ({
        label: String(i + 1), value: roundMs(r) / 60000, muted: !r.complete,
        tip: [fmtDur(roundMs(r), true), `Round ${i + 1}${r.complete ? '' : ' (unfinished)'}`, r.clarity != null ? `Clarity ${r.clarity}` : '', timeOf(r.startedAt)].filter(Boolean),
      })), {
        title: 'Minutes per round', color: 'var(--series-3)', fmtAxis: (v) => Math.round(v) + 'm', table: true, columns: ['Round', 'Minutes'], fmt: (v) => v.toFixed(1),
        ref: agg.avgRoundMin ? { value: agg.avgRoundMin, label: `avg ${fmtDur(agg.avgRoundMin * 60000, true)}` } : null,
        onClick: (row, i) => this.openRound(rs[i].id, 'today'),
      });
    } else $('#ch-today').innerHTML = '<div class="empty">Chant your first round to see it here.</div>';
    el.querySelectorAll('[data-round]').forEach((b) => (b.onclick = () => this.openRound(b.dataset.round, 'today')));
  }

  roundRow(r, n) {
    return `<li><button data-round="${r.id}">
      <span class="num ${r.complete ? 'done' : ''}">${n}</span>
      <span class="grow"><b>${fmtDur(roundMs(r), true)}</b>${r.complete ? '' : ` · ${r.count}/${r.beads}`}<br>
      <span class="muted small">${timeOf(r.startedAt)}${r.clarity != null ? ` · clarity ${r.clarity}` : ''}${r.sustain != null ? ` · sustain ${r.sustain}%` : ''}${r.ptBefore ? ' · Pañca-tattva' : ''}</span></span>
      <span class="muted">›</span></button></li>`;
  }

  openRound(id, from) {
    this.roundFrom = from;
    this.show('round', id);
  }

  // ---------------- ROUND DETAIL ----------------
  async round(id) {
    const el = $('#scr-round');
    const r = await roundsDB.get(id);
    if (!r) { el.innerHTML = '<div class="empty">Round not found.</div>'; return; }
    const ms = unpackDetails(await detailsDB.get(id));
    const profile = this.app.profile;
    const ref = profile ? profile.naturalDur || profile.clearDur : null;
    el.innerHTML = `
      <div class="sheet-head"><button class="icon-btn" id="rd-back" aria-label="Back">‹</button><h2>Round · ${new Date(r.startedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, ${timeOf(r.startedAt)}</h2></div>
      <div class="kpis">
        ${kpi('Round time', fmtDur(roundMs(r), true), r.complete ? `${r.count} mantras` : `${r.count} of ${r.beads} (unfinished)`)}
        ${kpi('Chanting', fmtDur(r.chantMs, true), `short pauses ${fmtDur(Math.max(0, roundMs(r) - r.chantMs), true)}${r.longPauses ? ` · ${r.longPauses} break${r.longPauses > 1 ? 's' : ''} (${fmtDur(r.longPauseMs, true)}, not in round time)` : ''}`)}
        ${kpi('Clarity', r.clarity ?? '—', r.clarity != null ? clarityWord(r.clarity) : '')}
        ${kpi('Sustain', r.sustain != null ? r.sustain + '%' : '—', 'last third vs first')}
        ${kpi('Steadiness', r.steadiness ?? '—', 'how even the clarity was')}
        ${kpi('Per mantra', r.avgSec ? r.avgSec.toFixed(1) + ' s' : '—', r.pace ? `${r.pace.toFixed(2)}× your usual pace` : '')}
      </div>
      <div class="card"><h2>Clarity through the round</h2><p class="muted small">Each dot is one mantra; the line is the running average. 100 = as clear as your baseline.</p><div id="ch-rd-clarity"></div></div>
      <div class="card"><h2>Seconds per mantra</h2><div id="ch-rd-dur"></div></div>
      <div class="card"><h2>Clarity by line of the mantra</h2><div id="ch-rd-lines"></div></div>
      ${r.manual || r.removed ? `<p class="note">${r.manual ? `${r.manual} added by hand` : ''}${r.manual && r.removed ? ' · ' : ''}${r.removed ? `${r.removed} removed by hand` : ''}</p>` : ''}
      <button class="btn line" id="rd-del" style="width:100%;margin-top:6px">Delete this round</button>`;
    $('#rd-back').onclick = () => this.show(this.roundFrom || 'today');
    $('#rd-del').onclick = async () => {
      if (await this.app.confirm('Delete this round?', 'This cannot be undone.', 'Delete', true)) {
        await roundsDB.del(id); await detailsDB.del(id);
        await this.app.refreshToday(); this.app.render();
        this.show(this.roundFrom || 'today');
      }
    };
    const auto = ms.map((m, i) => ({ ...m, i: i + 1 })).filter((m) => !m.m);
    const t0 = ms.length ? ms[0].s : r.startedAt;
    if (auto.some((m) => m.c != null)) {
      lineChart($('#ch-rd-clarity'), auto.map((m) => ({ y: m.c, label: String(m.i), tip: [m.c == null ? '—' : String(m.c), `Mantra ${m.i} · ${clarityWord(m.c)}`, `at ${fmtDur(m.s - t0)}`] })), {
        title: 'Clarity per mantra', yMin: 0, yMax: 100, smooth: 4, color: 'var(--series-2)', area: true, table: true, columns: ['Mantra', 'Clarity'],
        ref: r.clarity != null ? { value: r.clarity, label: `avg ${r.clarity}` } : null,
      });
    } else $('#ch-rd-clarity').innerHTML = '<div class="empty">No clarity for hand-counted mantras.</div>';
    if (auto.length) {
      lineChart($('#ch-rd-dur'), auto.map((m) => ({ y: +((m.e - m.s) / 1000).toFixed(1), label: String(m.i), tip: [`${((m.e - m.s) / 1000).toFixed(1)} s`, `Mantra ${m.i}`] })), {
        title: 'Seconds per mantra', yMin: 0, smooth: 4, color: 'var(--series-3)', table: true, columns: ['Mantra', 'Seconds'], fmtAxis: (v) => v.toFixed(0) + 's',
        ref: ref ? { value: ref, label: `usual ${ref.toFixed(1)}s` } : null,
      });
    } else $('#ch-rd-dur').innerHTML = '<div class="empty">—</div>';
    if (r.lines && r.lines.some((v) => v != null)) {
      barChart($('#ch-rd-lines'), r.lines.map((v, i) => ({ label: `Line ${i + 1}`, value: v || 0, tip: [String(v ?? '—'), LINE_NAMES[i]] })), {
        title: 'Clarity by line', color: 'var(--series-2)', xEvery: 1, height: 150, max: 100, table: true, columns: ['Line', 'Clarity'],
      });
      const lows = r.lines.map((v, i) => ({ v, i })).filter((x) => x.v != null).sort((a, b) => a.v - b.v);
      if (lows.length === 4 && lows[3].v - lows[0].v >= 8) $('#ch-rd-lines').insertAdjacentHTML('beforeend', `<p class="muted small">${esc(LINE_NAMES[lows[0].i])} was the softest this round.</p>`);
    } else $('#ch-rd-lines').innerHTML = '<div class="empty">—</div>';
  }

  // ---------------- TRENDS ----------------
  async trends() {
    const app = this.app, goal = app.settings.goalRounds;
    const el = $('#scr-trends');
    const N = this.range;
    const dates = lastNDates(N);
    const all = await roundsDB.all();
    const byDate = {};
    for (const r of all) (byDate[r.date] ||= []).push(r);
    const agg = {};
    for (const [d, rs] of Object.entries(byDate)) agg[d] = dayAggregate(rs, goal);
    const inRange = dates.map((d) => agg[d] || null);
    const active = inRange.filter((a) => a && (a.rounds || a.mantras));
    const lifetime = all.reduce((s, r) => s + r.count, 0);
    const hours = all.reduce((s, r) => s + roundMs(r), 0) / 3600000;
    const avgRounds = active.length ? active.reduce((s, a) => s + a.rounds, 0) / N : 0;
    const roundMins = all.filter((r) => r.complete && dates.includes(r.date)).map((r) => roundMs(r) / 60000);
    const cl = active.filter((a) => a.clarity != null);
    const st = streak(agg, goal);
    const hist = (await kv.get('profileHistory')) || [];
    el.innerHTML = `
      <h2 style="margin:6px 0 8px;font-size:1.2em">Trends</h2>
      <div class="seg wide" id="tr-range" role="group" aria-label="Time range">${[[7, 'Week'], [30, 'Month'], [90, '3 months'], [365, 'Year']].map(([v, l]) => `<button aria-pressed="${v === N}" data-v="${v}">${l}</button>`).join('')}</div>
      <div class="kpis">
        ${kpi('Streak', `${st} day${st === 1 ? '' : 's'}`, `days with ${goal}+ rounds`)}
        ${kpi('Rounds a day', avgRounds.toFixed(1), `average, last ${N} days`)}
        ${kpi('Time per round', roundMins.length ? fmtDur((roundMins.reduce((a, b) => a + b, 0) / roundMins.length) * 60000, true) : '—', 'average')}
        ${kpi('Clarity', cl.length ? Math.round(cl.reduce((s, a) => s + a.clarity, 0) / cl.length) : '—', 'average vs baseline')}
        ${kpi('Names chanted', fmtNum(lifetime), 'mantras, all time')}
        ${kpi('Hours of japa', hours.toFixed(1), 'all time')}
      </div>
      ${all.length ? `
      <div class="card"><h2>Rounds each day</h2><div id="ch-tr-rounds"></div></div>
      <div class="card"><h2>Minutes per round</h2><div id="ch-tr-mins"></div></div>
      <div class="card"><h2>Clarity</h2><p class="muted small">Daily average, 100 = your clear baseline.</p><div id="ch-tr-clarity"></div></div>
      <div class="card"><h2>Sustain</h2><p class="muted small">How well clarity holds to the end of a round (100% = fully held).</p><div id="ch-tr-sustain"></div></div>
      <div class="card"><h2>Calendar</h2><div id="ch-tr-cal"></div><p class="muted small">Stronger green = closer to your daily goal of ${goal} rounds. Empty = no chanting recorded.</p></div>
      <div class="card"><h2>Time of day</h2><div id="ch-tr-hours"></div></div>
      ${hist.length > 1 ? `<p class="note">Your voice was re-learned on ${hist.slice(1).map((h) => new Date(h.at).toLocaleDateString()).join(', ')}. Clarity before and after a re-learn is measured against different baselines.</p>` : ''}
      ` : '<div class="card empty">Trends appear after your first round.</div>'}`;
    el.querySelectorAll('#tr-range button').forEach((b) => (b.onclick = () => { this.range = +b.dataset.v; this.trends(); }));
    if (!all.length) return;
    const lbl = (d) => (N <= 31 ? String(+d.slice(8)) : dayLabel(d));
    barChart($('#ch-tr-rounds'), dates.map((d, i) => ({ label: lbl(d), value: inRange[i]?.rounds || 0, tip: [`${inRange[i]?.rounds || 0} rounds`, dayLabel(d), inRange[i] ? `${fmtNum(inRange[i].mantras)} mantras` : ''].filter(Boolean) })), {
      title: 'Rounds per day', color: 'var(--series-1)', ref: { value: goal, label: `goal ${goal}` }, table: true, columns: ['Day', 'Rounds'],
    });
    lineChart($('#ch-tr-mins'), dates.map((d, i) => ({ y: inRange[i]?.avgRoundMin != null ? +inRange[i].avgRoundMin.toFixed(1) : null, label: lbl(d), tip: [inRange[i]?.avgRoundMin ? fmtDur(inRange[i].avgRoundMin * 60000, true) : '—', dayLabel(d)] })), {
      title: 'Minutes per round', color: 'var(--series-3)', yMin: 0, fmtAxis: (v) => Math.round(v) + 'm', table: true, columns: ['Day', 'Minutes'],
    });
    lineChart($('#ch-tr-clarity'), dates.map((d, i) => ({ y: inRange[i]?.clarity ?? null, label: lbl(d), tip: [String(inRange[i]?.clarity ?? '—'), dayLabel(d)] })), {
      title: 'Clarity per day', color: 'var(--series-2)', yMin: 0, yMax: 100, table: true, columns: ['Day', 'Clarity'],
    });
    lineChart($('#ch-tr-sustain'), dates.map((d, i) => ({ y: inRange[i]?.sustain != null ? Math.round(inRange[i].sustain) : null, label: lbl(d), tip: [inRange[i]?.sustain != null ? Math.round(inRange[i].sustain) + '%' : '—', dayLabel(d)] })), {
      title: 'Sustain per day', color: 'var(--series-2)', yMin: 0, yMax: 120, ref: { value: 100, label: 'held fully' }, table: true, columns: ['Day', 'Sustain %'],
    });
    const cal = lastNDates(18 * 7);
    heatmap($('#ch-tr-cal'), cal.map((d) => ({ date: d, value: agg[d] ? agg[d].rounds / goal : 0, tip: [`${agg[d]?.rounds || 0} rounds`, dayLabel(d)] })));
    const hrs = new Array(24).fill(0);
    for (const r of all) if (dates.includes(r.date)) hrs[new Date(r.startedAt).getHours()]++;
    barChart($('#ch-tr-hours'), hrs.map((v, h) => ({ label: h % 6 === 0 ? `${(h % 12) || 12}${h < 12 ? 'am' : 'pm'}` : '', value: v, tip: [`${v} round${v === 1 ? '' : 's'}`, `${(h % 12) || 12}:00 ${h < 12 ? 'am' : 'pm'}`] })), {
      title: 'Rounds by starting hour', color: 'var(--series-1)', xEvery: 1, height: 140, table: true, columns: ['Hour', 'Rounds'],
    });
  }

  // ---------------- SETTINGS ----------------
  settings() {
    const app = this.app, s = app.settings, p = app.profile;
    const el = $('#scr-settings');
    const sel = (key, opts) => `<select data-key="${key}">${opts.map(([v, l]) => `<option value="${v}" ${String(s[key]) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    const sw = (key) => `<label class="switch"><input type="checkbox" data-key="${key}" ${s[key] ? 'checked' : ''}><span></span></label>`;
    const seg = (key, opts) => `<div class="seg" data-seg="${key}">${opts.map(([v, l]) => `<button data-v="${v}" aria-pressed="${s[key] === v}">${l}</button>`).join('')}</div>`;
    const samples = p ? p.takes.reduce((n, t) => n + (t.mantras || 0), 0) : 0;
    el.innerHTML = `
      <h2 style="font-size:1.2em;margin:6px 0">Settings</h2>
      <div class="card">
        <h2>Chanting</h2>
        <div class="set-row"><div class="lbl">Your name<small>for the greeting</small></div><input type="text" data-key="name" value="${esc(s.name)}" placeholder="optional" maxlength="30"></div>
        <div class="set-row"><div class="lbl">Rounds each day</div><div class="stepper"><button data-step="-1" aria-label="Fewer rounds">−</button><output id="goal-out">${s.goalRounds}</output><button data-step="1" aria-label="More rounds">+</button></div></div>
        <div class="set-row"><div class="lbl">Mantras per round</div>${sel('beads', [[108, '108 (full mala)'], [54, '54'], [27, '27'], [16, '16'], [8, '8']])}</div>
        <div class="set-row"><div class="lbl">Count by</div>${seg('countMode', [['voice', 'Voice'], ['tap', 'Tap']])}</div>
        <div class="set-row"><div class="lbl">Pañca-tattva ends a round<small>if I'm within 8 of the end when you chant it</small></div>${sw('ptCloses')}</div>
      </div>
      <div class="card">
        <h2>Display</h2>
        <div class="set-row"><div class="lbl">Mantra script</div>${sel('script', Object.entries(SCRIPTS).map(([k, v]) => [k, v.name]))}</div>
        <div class="set-row"><div class="lbl">Text size</div>${seg('textSize', [['normal', 'A'], ['large', 'A+'], ['xl', 'A++']])}</div>
        <div class="set-row"><div class="lbl">Theme</div>${seg('theme', [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']])}</div>
        <div class="set-row"><div class="lbl">Keep screen on while chanting</div>${sw('wakeLock')}</div>
      </div>
      <div class="card">
        <h2>When a round is complete</h2>
        <div class="set-row"><div class="lbl">Soft bell</div>${sw('bell')}</div>
        <div class="set-row"><div class="lbl">Say it aloud<small>“Round 4 complete”</small></div>${sw('announce')}</div>
        <div class="set-row"><div class="lbl">Vibrate</div>${sw('vibrate')}</div>
      </div>
      <div class="card">
        <h2>Listening</h2>
        <div id="st-mic"></div>
        <div class="set-row stack"><div class="lbl">How strict<small>Gentle also counts mantras that are hard to hear</small></div>${seg('sensitivity', [['lenient', 'Gentle'], ['normal', 'Normal'], ['strict', 'Strict']])}</div>
        <div class="set-row"><div class="lbl">Stop listening after silence</div>${sel('autoStopMin', [[0, 'Never'], [10, '10 min'], [20, '20 min'], [40, '40 min']])}</div>
        <div class="set-row"><div class="lbl">Pause that ends a setup recording</div>${sel('takePause', [[1.5, '1.5 s'], [2, '2 s'], [3, '3 s'], [4, '4 s']])}</div>
        <div class="set-row"><div class="lbl">Phone's own voice processing<small>noise suppression and auto volume — re-learn your voice after changing</small></div>${sw('micProcessing')}</div>
      </div>
      <div class="card">
        <h2>Your voice</h2>
        ${p ? `<p class="muted small">Learned ${new Date(p.createdAt).toLocaleDateString()}${p.updatedAt ? `, more samples added ${new Date(p.updatedAt).toLocaleDateString()}` : ''} · ${samples} mantra samples · ${p.pt ? 'Pañca-tattva learned' : 'no Pañca-tattva'}<br>Clear mantra ≈ ${p.clearDur.toFixed(1)} s${p.naturalDur ? ` · usual pace ≈ ${p.naturalDur.toFixed(1)} s` : ''}</p>` : '<p class="muted small">Not learned yet.</p>'}
        <div class="btn-col">${p ? '<button class="btn ghost" id="st-add">Add more samples</button>' : ''}<button class="btn ghost" id="st-relearn">${p ? 'Learn again from the start' : 'Learn my voice'}</button></div>
        <p class="muted small">If counting misses mantras, add samples: three mantras at your usual pace, twice. Then it learns from everything again. Learn again if your voice or the room has changed a lot.</p>
      </div>
      <div class="card">
        <h2>Check a recording</h2>
        <p class="muted small">Pick an audio recording of chanting from this phone to see how many mantras it counts. The audio is only read here and never leaves the phone.</p>
        <label class="btn ghost file-btn${p ? '' : ' disabled'}">Choose a recording<input type="file" accept="audio/*,video/*" id="st-file" hidden ${p ? '' : 'disabled'}></label>
        <div id="st-file-out" class="small" style="margin-top:8px"></div>
      </div>
      <div class="card">
        <h2>Your data</h2>
        <p class="muted small">Everything is stored only on this phone. Save a backup now and then, especially before changing phones.</p>
        <div class="btn-col">
          <button class="btn ghost" id="st-export">Save a backup file</button>
          <button class="btn ghost" id="st-csv">Export a spreadsheet</button>
          <label class="btn ghost">Restore from a backup<input type="file" accept="application/json,.json" id="st-import" hidden></label>
          <button class="btn line" id="st-wipe">Delete all data</button>
        </div>
      </div>
      <div class="card">
        <h2>About</h2>
        <p class="small">Japa Companion listens to your chanting and counts each Hare Kṛṣṇa mahā-mantra by listening for its words, tuned to how <em>you</em> chant. It also recognises the Pañca-tattva mantra and never counts it as a mahā-mantra.</p>
        <p class="small muted">Private by design: no account, no internet needed after the first visit, no audio is stored, nothing is sent anywhere. Clarity is a gentle guide based on your own voice — it is not a judgement.</p>
      </div>`;

    new MicPicker(app, $('#st-mic'));
    const save = (patch) => app.saveSettings(patch).then(() => this.settings());
    el.querySelectorAll('select[data-key]').forEach((x) => (x.onchange = () => {
      const v = x.value;
      save({ [x.dataset.key]: isNaN(+v) ? v : +v });
    }));
    el.querySelectorAll('input[type=checkbox][data-key]').forEach((x) => (x.onchange = () => app.saveSettings({ [x.dataset.key]: x.checked })));
    el.querySelector('input[data-key=name]').onchange = (e) => app.saveSettings({ name: e.target.value.trim() });
    el.querySelectorAll('[data-seg]').forEach((g) => g.querySelectorAll('button').forEach((b) => (b.onclick = () => save({ [g.dataset.seg]: b.dataset.v }))));
    el.querySelectorAll('[data-step]').forEach((b) => (b.onclick = () => {
      const v = Math.max(1, Math.min(64, s.goalRounds + +b.dataset.step));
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
      location.reload();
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
        ${mm.length ? `Average ${avg(mm.map((r) => r.end - r.start)).toFixed(1)} s per mantra · clarity ${Math.round(avg(cl))}.` : 'If this recording does contain chanting, try “Add more samples”, or set “How strict” to Gentle.'}`;
      this.lastCheck = { mm: mm.length, pt: pt.length, recs };
    } catch (e) {
      out.textContent = 'Could not read that file: ' + (e.message || e);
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
    const head = ['date', 'start', 'end', 'mantras', 'complete', 'round_min', 'elapsed_min', 'chanting_min', 'pause_min', 'clarity', 'sustain_pct', 'steadiness', 'sec_per_mantra', 'pace_vs_usual', 'added_by_hand', 'removed_by_hand', 'pancha_tattva_before'];
    const rows = all.map((r) => [r.date, new Date(r.startedAt).toLocaleTimeString(), new Date(r.endedAt).toLocaleTimeString(), r.count, r.complete ? 1 : 0, (roundMs(r) / 60000).toFixed(2), (r.wallMs / 60000).toFixed(2), (r.chantMs / 60000).toFixed(2), (r.pauseMs / 60000).toFixed(2), r.clarity ?? '', r.sustain ?? '', r.steadiness ?? '', r.avgSec ?? '', r.pace ?? '', r.manual, r.removed, r.ptBefore ? 1 : 0]);
    this.download(`japa-rounds-${localDate()}.csv`, [head, ...rows].map((r) => r.join(',')).join('\n'), 'text/csv');
  }

  async importJSON(file) {
    try {
      const j = JSON.parse(await file.text());
      if (j.app !== 'japa-companion' || !j.data) throw new Error('This is not a Japa Companion backup.');
      if (!(await this.app.confirm('Restore this backup?', `Saved ${new Date(j.exportedAt).toLocaleString()}. Rounds in it will be added; your settings and voice will be replaced by the backup's.`, 'Restore'))) return;
      const prof = j.data.kv && j.data.kv.profile;
      if (prof && prof.takes) for (const t of prof.takes) t.q = fromText(t.q);
      await importAll(j.data);
      location.reload();
    } catch (e) {
      this.app.toast('Could not restore: ' + (e.message || e), 5000);
    }
  }
}
