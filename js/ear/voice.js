// A person's learned voice: learning it in the background, keeping it, and clarity scores.
import { SHAPE } from './net.js';
import { readBank, readWeights } from './learn.js';

export const PROFILE_VERSION = 3;
export const EAR = 1; // the listener that ships with the app. When it improves, raise this: voices are
// then learned again by themselves from the kept setup pictures, without asking anyone to repeat it.
const LEARNERS = 3; // learned side by side and averaged: one alone counted 21-30 of a soft voice's 32
// mantras depending on luck, three averaged 29-30

let files = null;
export function earFiles() {
  const get = async (f) => { const r = await fetch(new URL(`./${f}`, import.meta.url)); if (!r.ok) throw new Error(`could not load ${f}`); return r.arrayBuffer(); };
  files ||= Promise.all([get('listener.bin'), get('others.bin')]).then(([w, b]) => ({ general: readWeights(w, SHAPE), bank: readBank(b) }));
  files.catch(() => { files = null; });
  return files;
}

// Setup pictures are kept as 8-bit numbers (half a decibel per step), about 4 KB a second. No audio.
const pack = (E) => Uint8Array.from(E, (x) => Math.max(0, Math.min(255, Math.round((Math.log(x) + 23.1) * 8))));
const unpack = (q) => Float32Array.from(q, (x) => Math.exp(x / 8 - 23.1));

function work(msg, onProgress) {
  const w = new Worker(new URL('./learn-worker.js', import.meta.url), { type: 'module' });
  const done = new Promise((resolve, reject) => {
    w.onmessage = ({ data: m }) => { if (m.type === 'progress') onProgress?.(m.value); else { w.terminate(); if (m.type === 'done') resolve(m.result); else reject(new Error(m.message)); } };
    w.onerror = (e) => { w.terminate(); reject(new Error(e.message || 'learning stopped')); };
  });
  w.postMessage(msg);
  return done;
}

// takes: [{ kind: 'clear' | 'natural' | 'pt', mantras, E }] fresh from the setup, or [{ kind, mantras, q }] kept ones.
// Resolves to { profile, report } or { error }.
export async function learnProfile(takes, onProgress = null) {
  const { general, bank } = await earFiles(), kept = takes.map((t) => ({ kind: t.kind, mantras: t.mantras, q: t.q || pack(t.E) }));
  const all = kept.map((t) => ({ kind: t.kind, mantras: t.mantras, E: unpack(t.q) })), parts = new Array(LEARNERS).fill(0);
  const got = await Promise.all(parts.map((_, i) => work({ job: 'learn', general, bank, takes: all, opts: { seed: i + 1 } }, (v) => { parts[i] = v; onProgress?.(parts.reduce((a, b) => a + b, 0) / LEARNERS); })));
  if (got.some((g) => g.error)) return { error: got[0].error };
  const weights = new Float32Array(general.length);
  for (const g of got) for (let i = 0; i < weights.length; i++) weights[i] += g.weights[i] / got.length;
  let best = { weights, ...(await work({ job: 'check', general, bank, takes: all, weights })) };
  // the average should never be the one that hears mantras in an empty room, but if it is, take one that isn't
  if (best.fooled) best = got.find((g) => !g.fooled) || best;
  const now = Date.now(), { paces } = best;
  return {
    report: { takes: best.takes, fooled: best.fooled },
    profile: {
      version: PROFILE_VERSION, ear: EAR, createdAt: now, weights: best.weights,
      takes: kept.map((t, i) => ({ ...t, mantras: best.takes[i].chanted })).filter((t) => t.kind === 'pt' || t.mantras),
      clearDur: paces.clear || paces.natural, naturalDur: paces.natural || null, baseline: best.baseline, pt: best.takes.some((t) => t.kind === 'pt'),
    },
  };
}

// Clarity 0-100: how surely each word was heard, against the person's own setup. Gentle on purpose.
export function scoreRecord(rec, profile) {
  if (!rec.words) return { c: null, L: [] };
  const to = (a) => Math.round(100 * Math.min(1, Math.sqrt(a.reduce((x, y) => x + y, 0) / a.length / (profile?.baseline || 0.95))));
  const w = Array.from(rec.words);
  return { c: to(w), L: [0, 1, 2, 3].map((i) => to(w.slice(i * 4, i * 4 + 4))) };
}

// Mantras that probably went by uncounted in a stretch: enough time for them at this person's pace, and
// enough of the mantra's words heard in it. Talk and silence have few such words.
export function maybeMissed({ sec, heard }, pace) {
  return Math.max(0, Math.min(Math.round((sec - 0.8) / pace), Math.floor(heard / 5)));
}
