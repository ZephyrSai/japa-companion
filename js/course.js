// The Soulful Japa course: a small index that is always loaded, and the text in files of a few hundred KB
// that load when first needed. Packed by tools/pack-course.mjs.
import { kv } from './store.js';

export const KIND = { MODULE: 0, CARD: 1, WEEK: 2, QA: 3, DECK: 4, NOTICE: 5, QUOTES: 6 };
export const LANGS = [['English', 'en-IN'], ['ಕನ್ನಡ', 'kn-IN'], ['हिन्दी', 'hi-IN']];
const BASE = 'course/';
export const picture = (i) => `${BASE}i/${i}.avif`;
export const mediaURL = (m) => `${BASE}m/${m.i}.${m.type === 0 ? 'webm' : 'mp4'}`;
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// one-character style marks -> HTML; every text is escaped first
const TAG = { '\x01': '<b>', '\x02': '</b>', '\x03': '<i>', '\x04': '</i>', '\x05': '<u>', '\x06': '</u>' };
const OPEN = { '\x01': '\x02', '\x03': '\x04', '\x05': '\x06' };
export function html(t) {
  let o = '', stack = [], link = false; // marks may overlap in the source, so close and reopen to stay well formed
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (OPEN[c]) { stack.push(c); o += TAG[c]; } else if (c === '\x02' || c === '\x04' || c === '\x06') {
      const at = stack.findLastIndex((x) => OPEN[x] === c); if (at < 0) continue;
      const above = stack.slice(at + 1); for (const x of above.reverse()) o += TAG[OPEN[x]]; o += TAG[c]; stack.splice(at, 1); for (const x of stack.slice(at)) o += TAG[x];
    } else if (c === '\x0e') {
      const j = t.indexOf('\x0f', i), to = t.slice(i + 1, j), web = /^https?:\/\/[^/]*\.[^/]/.test(to); i = j; link = true;
      o += /^d\d/.test(to) ? `<a href="#" data-to="${esc(to)}">` : web ? `<a href="${esc(to)}" target="_blank" rel="noopener noreferrer">` : '<a>';
    } else if (c === '\x10') { if (link) o += '</a>'; link = false; } else o += c === '&' || c === '<' || c === '>' ? esc(c) : c;
  }
  if (link) o += '</a>';
  while (stack.length) o += TAG[OPEN[stack.pop()]];
  return o;
}
export const plain = (t) => t.replace(/\x0e[^\x0f]*\x0f/g, '').replace(/[\x01-\x06\x10]/g, '');
// "srila" finds "Śrīla"
export const fold = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘`]/g, "'").toLowerCase();

class Course {
  constructor() { this.texts = {}; this.state = { pos: {}, marks: [], notes: {}, lang: 0, last: null, bead: [0, 0, 0] }; }
  async load() {
    return (this.loading ||= (async () => {
      const [ix, st] = await Promise.all([fetch(BASE + 'index.json').then((r) => { if (!r.ok) throw new Error('course'); return r.json(); }), kv.get('reading')]);
      Object.assign(this.state, st || {});
      this.sections = ix.sections.map(([name, from, to]) => ({ name, from, to })); this.beads = ix.beads; this.groups = ix.groups; this.img = ix.img;
      this.malas = ix.malas.map(([name, mean], i) => ({ n: i + 1, name, mean }));
      this.media = ix.media.map(([type, name, sec, w, h, doc], i) => ({ i, type, name, sec, w, h, doc }));
      this.docs = ix.docs.map(([kind, lang, id, no, title, tag, beads, group, words, n], i) => ({ i, kind, lang, id, no, title, tag, beads, group, words, n, key: `${kind}.${lang}.${id}${kind === 4 ? '.' + i : ''}` }));
      this.byKey = new Map(this.docs.map((d) => [d.key, d]));
      this.way = [0, 1, 2].map((l) => { const m = new Map(); for (const d of this.docs) if (d.kind === KIND.MODULE && d.lang === l && d.n) for (const b of d.beads) (m.get(b) || m.set(b, []).get(b)).push(d); return [...m].sort((a, b) => a[0] - b[0]).map(([bead, docs]) => ({ bead, docs })); });
      return this;
    })().catch((e) => { this.loading = null; throw e; }));
  }
  async group(g) { return (this.texts[g] ||= fetch(`${BASE}t/${this.groups[g]}.json`).then((r) => { if (!r.ok) throw new Error('text'); return r.json(); }).catch((e) => { delete this.texts[g]; throw e; })); }
  // [{ id, date, text, img, media }]
  async posts(d) { return (await this.group(d.group))[d.i].map(([id, date, text, img, media]) => ({ id, date, text, img, media })); }

  // ---------- where the reader is ----------
  save() { clearTimeout(this.saving); this.saving = setTimeout(() => kv.set('reading', this.state).catch(() => {}), 300); }
  read(d) { return this.state.pos[d.key]?.[0] || 0; } // per cent
  place(d) { return this.state.pos[d.key]?.[1] || 0; } // paragraph
  setPlace(d, pct, para) { const was = this.read(d); this.state.pos[d.key] = [was >= 100 ? 100 : Math.max(was, Math.round(pct)), para]; if (d.kind === KIND.MODULE || d.kind === KIND.WEEK) this.state.last = d.key; this.save(); }
  kept(d, p) { return this.state.marks.findIndex((m) => m.key === d.key && m.p === p); }
  toggle(d, p, text) { const at = this.kept(d, p); if (at >= 0) this.state.marks.splice(at, 1); else this.state.marks.unshift({ key: d.key, p, text: text.slice(0, 160), at: Date.now() }); this.save(); return at < 0; }
  note(d, p) { return this.state.notes[d.key]?.[p] || ''; }
  setNote(d, p, text) { const n = (this.state.notes[d.key] ||= {}); if (text.trim()) n[p] = text.trim(); else delete n[p]; if (!Object.keys(n).length) delete this.state.notes[d.key]; this.save(); }
  minutes(d) { return Math.max(1, Math.round(d.words / 190)); }
  label(d) {
    return d.kind === KIND.MODULE ? `Module ${d.no}` : d.kind === KIND.CARD ? `Mala ${d.tag} · ${d.title}` : d.kind === KIND.WEEK ? (d.tag ? '16-week practice' : 'Practice') : d.kind === KIND.QA ? (d.no ? `Question ${d.no}` : 'Question and answer') : d.kind === KIND.DECK ? 'Slides' : d.kind === KIND.QUOTES ? 'Quotes' : 'Notice';
  }
  // the next thing to read after this one
  after(d, by = 1) { const same = this.docs.filter((x) => x.kind === d.kind && x.lang === d.lang && x.n), at = same.indexOf(d) + by; return same[at] || null; }

  // ---------- search ----------
  // Titles first, then words in the text. Gives results as they come, so a slow phone shows something at once.
  async *search(q, kinds, lang) {
    const words = fold(q).split(/\s+/).filter((w) => w.length > 1); if (!words.length) return;
    const ok = (d) => d.n && (!kinds || kinds.includes(d.kind)) && d.kind !== KIND.DECK && (lang == null || d.lang === lang), hit = (t) => words.every((w) => t.includes(w)), seen = new Set();
    const num = /^\d+[a-z]?$/i.test(q.trim()) ? q.trim().toLowerCase() : null;
    for (const d of this.docs) if (ok(d) && ((num && d.no.toLowerCase() === num) || hit(fold(d.title)))) { seen.add(d.i); yield { d, p: -1, snip: '', score: 2 }; }
    this.folded ||= {};
    for (let g = 0; g < this.groups.length; g++) {
      if (!this.docs.some((d) => d.group === g && ok(d))) continue;
      const T = await this.group(g); await new Promise((r) => setTimeout(r));
      for (const i in T) {
        const d = this.docs[i]; if (!ok(d) || (seen.has(d.i) && d.kind !== KIND.QUOTES)) continue;
        const F = (this.folded[i] ||= T[i].map((x) => fold(plain(x[2])))); let best = null;
        if (d.kind === KIND.QUOTES) { for (let k = 0; k < F.length; k++) if (hit(F[k])) yield { d, post: k, p: k, snip: this.snip(plain(T[i][k][2]), words), score: 1 }; continue; }
        if (!hit(F.join('\n'))) continue;
        let para = 0; for (let k = 0; k < F.length; k++) { const ps = paras(T[i][k][2]); for (const t of ps) { const f = fold(plain(t)), n = words.filter((w) => f.includes(w)).length; if (n && (!best || n > best.n)) best = { n, p: para, t }; para++; } }
        if (best) yield { d, p: best.p, snip: this.snip(plain(best.t), words), score: best.n / words.length };
      }
    }
  }
  snip(t, words) {
    const f = [...t].map((c) => fold(c) || '').map((c) => c || ' '); let flat = '', at = []; f.forEach((c, i) => { for (const x of c) { flat += x; at.push(i); } });
    const k = Math.max(0, Math.min(...words.map((w) => { const i = flat.indexOf(w); return i < 0 ? 1e9 : i; }))), chars = [...t]; let from = Math.max(0, (at[k] ?? 0) - 50); while (from > 0 && chars[from - 1] !== ' ' && chars[from - 1] !== '\n') from--;
    const hits = new Uint8Array(chars.length); for (const w of words) for (let i = flat.indexOf(w); i >= 0; i = flat.indexOf(w, i + 1)) for (let j = 0; j < w.length; j++) hits[at[i + j]] = 1;
    let o = from ? '…' : '', on = false; const end = Math.min(chars.length, from + 190); for (let i = from; i < end; i++) { if (!!hits[i] !== on) { on = !on; o += on ? '<mark>' : '</mark>'; } o += chars[i] === '\n' ? ' ' : esc(chars[i]); }
    return o + (on ? '</mark>' : '') + (end < chars.length ? '…' : '');
  }
}
// paragraphs of one message; a style that runs over a blank line is carried on
export function paras(t) {
  const out = []; let open = [];
  for (const part of t.split(/\n[ \t]*\n+/)) {
    if (!part.trim()) continue;
    const text = open.join('') + part.replace(/^\n+|\s+$/g, ''); open = [];
    for (const c of text) if (OPEN[c]) open.push(c); else { const at = open.findLastIndex((x) => OPEN[x] === c); if (at >= 0) open.splice(at, 1); }
    if (plain(text).trim()) out.push(text);
  }
  return out;
}
export const course = new Course();
