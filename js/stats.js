// Round summaries and day/trend aggregates.
import { localDate } from './store.js';

const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
const sd = (a) => {
  if (a.length < 2) return 0;
  const m = mean(a);
  return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1));
};
export const LONG_PAUSE_MS = 15000;

// Time spent on a round: first mantra to last, minus the part of any break beyond 15 s
// (answering the door should not make a round look slow). With `now`, the open gap counts too.
export function activeMs(ms, now = null) {
  if (!ms.length) return 0;
  let t = (now ?? ms[ms.length - 1].e) - ms[0].s;
  for (let i = 1; i < ms.length; i++) t -= Math.max(0, ms[i].s - ms[i - 1].e - LONG_PAUSE_MS);
  if (now != null) t -= Math.max(0, now - ms[ms.length - 1].e - LONG_PAUSE_MS);
  return Math.max(0, t);
}
// Everything chanted in a round in order, with the mantras held back by the clarity goal: they took time too.
export const withSkipped = (round) => (round.below?.length ? [...round.mantras, ...round.below].sort((a, b) => a.s - b.s) : round.mantras);
// Older saved rounds have only wall time.
export const roundMs = (r) => r.activeMs ?? r.wallMs;

// mantra: { s, e (epoch ms), c (clarity|null), v (voiced ms), l (level dB), L: [4 line clarities], m (1 = added by hand) }
// A round belongs to the day on which it is finished.
export function summarize(round, profile, goal = 0, now = Date.now()) {
  const ms = round.mantras;
  const auto = ms.filter((m) => !m.m);
  const start = ms.length ? ms[0].s : round.startedAt;
  const end = ms.length ? ms[ms.length - 1].e : start;
  const chantMs = auto.reduce((s, m) => s + (m.e - m.s), 0);
  const all = withSkipped(round);
  let longPauses = 0, longPauseMs = 0;
  for (let i = 1; i < all.length; i++) {
    const gap = all[i].s - all[i - 1].e;
    if (gap > LONG_PAUSE_MS) { longPauses++; longPauseMs += gap; }
  }
  const cl = auto.map((m) => m.c).filter((c) => c != null);
  const third = Math.max(1, Math.floor(cl.length / 3));
  const first = mean(cl.slice(0, third)), last = mean(cl.slice(-third));
  const lines = [0, 1, 2, 3].map((i) => mean(auto.map((m) => m.L && m.L[i]).filter((v) => v != null)));
  const durs = auto.map((m) => (m.e - m.s) / 1000);
  const avgSec = mean(durs);
  const refDur = profile ? profile.naturalDur || profile.clearDur : null;
  const complete = ms.length >= round.beads || round.closedBy === 'pt';
  return {
    id: round.id,
    date: localDate(complete ? now : end),
    startedAt: start,
    endedAt: end,
    beads: round.beads,
    count: ms.length,
    manual: ms.length - auto.length,
    removed: round.removed || 0,
    complete,
    wallMs: Math.max(0, end - start),
    activeMs: activeMs(all),
    chantMs,
    pauseMs: Math.max(0, end - start - chantMs),
    longPauses,
    longPauseMs,
    clarity: cl.length ? Math.round(mean(cl)) : null,
    sustain: cl.length >= 6 && first ? Math.round((100 * last) / first) : null,
    steadiness: cl.length >= 6 ? Math.max(0, Math.round(100 - 2 * sd(cl))) : null,
    avgSec: avgSec != null ? +avgSec.toFixed(2) : null,
    pace: avgSec && refDur ? +(avgSec / refDur).toFixed(2) : null,
    lines: lines.map((v) => (v == null ? null : Math.round(v))),
    ptBefore: !!round.ptBefore,
    profileAt: profile ? profile.createdAt : null,
    closedBy: round.closedBy || 'count',
    // the person's clarity goal at the time, how many of the scored mantras reached it, how many were left out
    goal: goal || null,
    scored: goal ? cl.length : null,
    reached: goal ? cl.filter((c) => c >= goal).length : null,
    leftOut: round.below?.length || 0,
  };
}

// Compact per-mantra arrays for the detail store.
export function packDetails(round) {
  return {
    id: round.id,
    t0: round.mantras.length ? round.mantras[0].s : 0,
    b: (round.below || []).map((m) => [m.s - (round.mantras[0]?.s || 0), m.e - m.s, m.c]), // held back by the clarity goal
    m: round.mantras.map((m) => [m.s - (round.mantras[0]?.s || 0), m.e - m.s, m.c ?? -1, m.m ? 1 : 0, ...(m.L || [null, null, null, null]).map((v) => (v == null ? -1 : v))]),
  };
}
export function unpackDetails(d) {
  if (!d) return [];
  return d.m.map(([ds, dur, c, manual, a, b, cc, dd]) => ({
    s: d.t0 + ds,
    e: d.t0 + ds + dur,
    c: c < 0 ? null : c,
    m: manual,
    L: [a, b, cc, dd].map((v) => (v < 0 ? null : v)),
  }));
}

export function dayAggregate(roundsOfDay, goal) {
  const began = roundsOfDay.filter((r) => localDate(r.startedAt) === r.date); // not the one begun the evening before
  const done = roundsOfDay.filter((r) => r.complete);
  const mantras = roundsOfDay.reduce((s, r) => s + r.count, 0);
  const w = roundsOfDay.filter((r) => r.clarity != null);
  const wsum = w.reduce((s, r) => s + r.count, 0);
  return {
    rounds: done.length,
    partial: roundsOfDay.length - done.length,
    mantras,
    minutes: roundsOfDay.reduce((s, r) => s + roundMs(r), 0) / 60000,
    avgRoundMin: done.length ? mean(done.map((r) => roundMs(r) / 60000)) : null,
    clarity: wsum ? Math.round(w.reduce((s, r) => s + r.clarity * r.count, 0) / wsum) : null,
    sustain: mean(roundsOfDay.map((r) => r.sustain).filter((v) => v != null)),
    goalMet: done.length >= goal,
    firstStart: began.length ? Math.min(...began.map((r) => r.startedAt)) : null,
  };
}

export function lastNDates(n, endMs = Date.now()) {
  const out = [];
  const d = new Date(endMs);
  d.setHours(12, 0, 0, 0);
  for (let i = n - 1; i >= 0; i--) {
    const x = new Date(d);
    x.setDate(d.getDate() - i);
    out.push(localDate(x.getTime()));
  }
  return out;
}

export function streak(byDate, goal, today = localDate()) {
  // consecutive days meeting the goal, counting back from today (today counts only if met)
  let n = 0;
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  if (!(byDate[today] && byDate[today].rounds >= goal)) d.setDate(d.getDate() - 1);
  for (;;) {
    const k = localDate(d.getTime());
    if (byDate[k] && byDate[k].rounds >= goal) { n++; d.setDate(d.getDate() - 1); } else break;
  }
  return n;
}

export function fmtDur(ms, short = false) {
  if (ms == null) return '—';
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (short) return h ? `${h}h ${m}m` : m ? `${m}m ${String(sec).padStart(2, '0')}s` : `${sec}s`;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}

// Indian digit grouping (1,08,000)
export function fmtNum(n) {
  return n == null ? '—' : Math.round(n).toLocaleString('en-IN');
}
