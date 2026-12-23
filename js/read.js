// Reading. The mala is the way through the course: every bead of it is a module, a finger along the beads
// goes from one to the next, and a bead turns to gold as its module is read. The reader itself is a plain page.
import { course, KIND, LANGS, html, plain, paras, picture, mediaURL } from './course.js';
import * as layers from './layers.js';
import { fmtDur } from './stats.js';

const $ = (s) => document.querySelector(s), icon = (n) => `<svg><use href="#i-${n}"/></svg>`;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const SIZES = [0.94, 1.06, 1.24, 1.46];

export class Reading {
  constructor(app) {
    this.app = app;
    this.at = 0; // which bead
    this.part = 0; // which module on it
    this.box = $('#reader');
    $('#rd-open').onclick = () => this.now && this.open(this.now);
    $('#rd-list').onclick = () => this.contents();
    $('#rd-section').onclick = () => this.contents(true);
    $('#rd-practice').onclick = () => this.app.go('practice');
    $('#rd-find').onclick = () => this.app.go('find');
  }
  get lang() { return course.state.lang || 0; }
  get way() { return course.way?.[this.lang]; }
  get now() { return this.way?.[this.at]?.docs[this.part]; }

  // ---------- the mala ----------
  async show() {
    try { await course.load(); } catch { this.app.toast('The course could not be loaded. Connect to the internet once and try again.', 5000); return; }
    this.at = Math.min(this.way.length - 1, course.state.bead?.[this.lang] || 0);
    this.part = 0;
    const last = course.byKey.get(course.state.last); // the part that was open last, if it is on this bead
    if (last && this.way[this.at].docs.includes(last)) this.part = this.way[this.at].docs.indexOf(last);
    this.mark();
    this.app.stage.show('read', { total: this.way.length, sel: this.at });
    this.label();
  }
  mark() {
    const st = this.app.stage, kept = new Set(course.state.marks.map((m) => m.key));
    this.way.forEach((b, i) => { st.read[i] = b.docs.reduce((n, d) => n + course.read(d), 0) / b.docs.length / 100; st.kept[i] = b.docs.some((d) => kept.has(d.key)) ? 1 : 0; });
  }
  pick(i, settled) {
    if (!this.way) return;
    if (i !== this.at) { this.at = i; this.part = 0; this.label(); navigator.vibrate?.(4); }
    if (settled) { course.state.slid = 1; (course.state.bead ||= [0, 0, 0])[this.lang] = i; course.save(); }
  }
  swipe(d) { if (d === 'up') return this.now && this.open(this.now); if (d === 'down') return; this.step(d === 'left' ? 1 : -1); }
  step(by) { this.app.stage.pick(this.at + by, true); }
  key(e) { const k = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, PageDown: 10, PageUp: -10 }[e.key]; if (k) { e.preventDefault(); this.step(k); } else if (e.key === 'Enter' && !e.target.closest('button') && this.now) this.open(this.now); }
  label() {
    const b = this.way[this.at], d = this.now, pct = course.read(d), sec = course.sections.find((s) => b.bead >= s.from && b.bead <= s.to);
    $('#rd-section').textContent = this.lang ? LANGS[this.lang][0] : sec?.name || '';
    $('#bead-no').textContent = b.bead;
    $('#rd-title').textContent = d.title; $('#rd-title').lang = LANGS[this.lang][1];
    $('#rd-meta').innerHTML = `<span>${course.minutes(d)} min</span><span>${pct >= 100 ? 'Read' : pct ? `${pct}% read` : 'Not read yet'}</span>`;
    $('#rd-open').textContent = pct > 2 && pct < 100 ? 'Go on reading' : pct >= 100 ? 'Read again' : 'Read';
    $('#rd-parts').innerHTML = b.docs.length > 1 ? b.docs.map((x, i) => `<button aria-pressed="${i === this.part}" aria-label="Module ${esc(x.no)}: ${esc(x.title)}">${esc(x.no)}</button>`).join('') : '';
    $('#rd-parts').querySelectorAll('button').forEach((x, i) => (x.onclick = () => { this.part = i; this.label(); }));
    $('#rd-hint').hidden = !!course.state.slid;
    this.app.stage.reglass(30); this.app.stage.wake();
  }
  language() {
    this.app.sheet('Course language', '', LANGS.map(([name], i) => [name, i ? `${course.way[i].reduce((n, b) => n + b.docs.length, 0)} modules` : `${course.way[0].reduce((n, b) => n + b.docs.length, 0)} modules, the whole course`, () => { course.state.lang = i; course.save(); this.app.stage.path = null; this.show(); if (this.box.querySelector('#rlang')) layers.pop(); }]));
  }

  // ---------- all chapters, kept places and notes ----------
  async contents(here = false) {
    const box = this.box, st = course.state, rows = (docs) => docs.map((d) => `<button class="row-b" data-doc="${d.i}"><span class="no" style="--p:${course.read(d)}">${esc(d.no) || '·'}</span><span><b>${esc(d.title)}</b><small>${course.minutes(d)} min${course.read(d) >= 100 ? ', read' : course.read(d) ? `, ${course.read(d)}% read` : ''}</small></span></button>`).join('');
    const mods = this.way.flatMap((b) => b.docs.filter((d) => d.beads[0] === b.bead)), done = mods.filter((d) => course.read(d) >= 100).length, notes = Object.entries(st.notes).flatMap(([k, ps]) => Object.entries(ps).map(([p, t]) => ({ d: course.byKey.get(k), p: +p, t }))).filter((n) => n.d);
    const sections = this.lang ? [{ name: LANGS[this.lang][0], docs: mods }] : course.sections.map((s) => ({ ...s, docs: mods.filter((d) => d.beads[0] >= s.from && d.beads[0] <= s.to) }));
    this.frame('Chapters');
    box.innerHTML = `<button class="x glass" id="rx" aria-label="Close">${icon('close')}</button><div class="scroll page-in"><div class="doc"><h1>Chapters</h1><p class="muted">${done} of ${mods.length} modules read</p><button class="btn" id="rlang">${icon('lang')}${LANGS[this.lang][0]}</button></div>
      ${st.marks.length ? `<h2>Kept places</h2><div class="rows">${st.marks.map((m, i) => { const d = course.byKey.get(m.key); return d ? `<button class="row-b" data-mark="${i}"><span class="no tiny">${icon('keep')}</span><span><b>${esc(m.text)}</b><small>${esc(course.label(d))}, ${esc(d.title)}</small></span></button>` : ''; }).join('')}</div>` : ''}
      ${notes.length ? `<h2>My notes</h2><div class="rows">${notes.map((n, i) => `<button class="row-b" data-note="${i}"><span class="no tiny">${icon('note')}</span><span><b>${esc(n.t)}</b><small>${esc(course.label(n.d))}, ${esc(n.d.title)}</small></span></button>`).join('')}</div>` : ''}
      ${sections.map((s, i) => `<h2 data-sec="${i}">${esc(s.name)}</h2><div class="rows">${rows(s.docs)}</div>`).join('')}</div>`;
    $('#rx').onclick = () => layers.pop();
    $('#rlang').onclick = () => this.language();
    const go = (d, p) => { this.follow(d); this.open(d, p); };
    box.querySelectorAll('[data-doc]').forEach((b) => (b.onclick = () => go(course.docs[+b.dataset.doc])));
    box.querySelectorAll('[data-mark]').forEach((b) => (b.onclick = () => { const m = st.marks[+b.dataset.mark]; go(course.byKey.get(m.key), m.p); }));
    box.querySelectorAll('[data-note]').forEach((b) => (b.onclick = () => go(notes[+b.dataset.note].d, notes[+b.dataset.note].p)));
    if (here && !this.lang) { const b = this.way[this.at].bead, i = course.sections.findIndex((s) => b >= s.from && b <= s.to); box.querySelector(`[data-sec="${i}"]`)?.scrollIntoView(); }
  }
  // the mala goes where the reader went
  follow(d) { if (d.kind !== KIND.MODULE) return; if (d.lang !== this.lang) { course.state.lang = d.lang; this.app.stage.path = null; } const i = this.way.findIndex((b) => b.docs.includes(d)); if (i < 0) return; this.at = i; this.part = this.way[i].docs.indexOf(d); (course.state.bead ||= [0, 0, 0])[d.lang] = i; course.save(); }

  // ---------- the reader ----------
  frame(label) {
    this.hush(); this.closePick();
    this.box.setAttribute('aria-label', label); this.box.classList.remove('quiet', 'off');
    if (this.box.hidden) { this.box.hidden = false; document.documentElement.classList.add('deep'); layers.push(() => this.shut()); }
  }
  shut() {
    this.remember(); this.hush(); this.doc = null; this.trail = [];
    const b = this.box; b.classList.add('off'); document.documentElement.classList.remove('deep');
    setTimeout(() => { if (b.classList.contains('off')) { b.hidden = true; b.innerHTML = ''; b.classList.remove('off'); } }, 380);
    if (this.app.place === 'read' && this.way) { this.mark(); this.app.stage.total = this.way.length; this.app.stage.sel = this.at; this.app.stage.show('read', { sel: this.at }); this.label(); }
    if (this.app.place === 'practice') this.app.practice.show(true);
  }
  async open(d, para = null, back = false) {
    if (d.kind === KIND.DECK) return this.app.practice.deck(d);
    if (this.doc && !back) { this.remember(); (this.trail ||= []).push([this.doc, this.top()]); }
    // on a slow phone say that something is happening; and if the person has gone elsewhere meanwhile, stay there
    let posts; const place = this.app.place, ask = (this.asked = {}), slow = setTimeout(() => this.app.toast('Opening…', 1500), 350);
    try { await course.load(); posts = await course.posts(d); if (this.asked !== ask || this.app.place !== place) return; } catch { return this.app.toast('This text is not on the device yet. Connect to the internet and try again.', 5000); } finally { clearTimeout(slow); }
    this.frame(d.title); this.doc = d;
    const box = this.box, lang = LANGS[d.lang][1], next = course.after(d), prev = course.after(d, -1);
    let n = 0, body = '', lastDate = '';
    this.texts = [];
    for (const p of posts) {
      if (p.date && p.date !== lastDate && d.kind !== KIND.QUOTES) { body += `<p class="date">${esc(p.date)}</p>`; lastDate = p.date; }
      for (const i of p.img) body += `<img src="${picture(i)}" width="${course.img[i][0]}" height="${course.img[i][1]}" loading="lazy" alt="Picture from the course" data-img="${i}">`;
      for (const t of d.kind === KIND.QUOTES ? [p.text] : paras(p.text)) {
        this.texts.push(plain(t));
        const note = course.note(d, n);
        body += `<div class="p${course.kept(d, n) >= 0 ? ' kept' : ''}" data-p="${n}">${html(t)}${p.img.length && d.kind === KIND.QUOTES ? '' : ''}</div>${d.kind === KIND.QUOTES && p.date ? `<p class="date" style="margin:0 0 20px">${esc(p.date)}</p>` : ''}${note ? `<p class="mine" data-for="${n}">${esc(note)}</p>` : ''}`;
        n++;
      }
      for (const m of p.media) { const x = course.media[m]; body += `<button class="row-b" data-media="${m}"><span class="no tiny">${icon(x.type === 1 ? 'film' : x.type === 2 ? 'practice' : 'play')}</span><span><b>${esc(x.name)}</b><small>${x.sec ? fmtDur(x.sec * 1000, true) : 'Slides'}</small></span></button>`; }
    }
    box.style.setProperty('--read', SIZES[course.state.size ?? 1]);
    box.innerHTML = `<div class="rbar" id="rbar"></div><button class="x glass" id="rx" aria-label="Close">${icon('close')}</button>
      <div class="scroll" id="rscroll" tabindex="-1"><article class="doc" lang="${lang}"><p class="doc-kick">${esc(course.label(d))}</p><h1>${esc(d.title)}</h1><p class="muted small">${course.minutes(d)} minute read</p>${body}</article>
      ${next ? `<button class="row-b" id="rnext" style="margin-top:34px"><span class="no">${esc(next.no) || icon('next')}</span><span><small>Next</small><b>${esc(next.title)}</b></span>${icon('next')}</button>` : ''}</div>
      <div class="tools glass" role="toolbar" aria-label="Reading tools"><button id="rprev" aria-label="Back" ${this.trail?.length || prev ? '' : 'disabled'}>${icon('back')}</button><button id="rtype" aria-label="Text size">${icon('type')}</button><button id="rsay" aria-label="Read aloud" aria-pressed="false">${icon('say')}</button><button id="rlist" aria-label="Chapters">${icon('list')}</button><button id="rfwd" aria-label="Next" ${next ? '' : 'disabled'}>${icon('next')}</button></div>`;
    const sc = $('#rscroll');
    $('#rx').onclick = () => layers.pop();
    const move = (to) => { this.trail = []; this.remember(); this.doc = null; this.follow(to); this.open(to); };
    if (next) { $('#rnext').onclick = () => { course.setPlace(d, 100, 0); move(next); }; $('#rfwd').onclick = () => move(next); }
    $('#rprev').onclick = () => { const t = this.trail?.pop(); if (t) { this.remember(); this.doc = null; this.open(t[0], t[1], true); } else if (prev) move(prev); };
    $('#rlist').onclick = () => { this.remember(); this.doc = null; if (d.kind === KIND.MODULE) this.contents(true); else layers.pop(); };
    $('#rtype').onclick = () => { const p = this.top(); course.state.size = ((course.state.size ?? 1) + 1) % SIZES.length; course.save(); box.style.setProperty('--read', SIZES[course.state.size]); this.to(p, 'auto'); this.app.toast(['Smaller text', 'Usual text', 'Large text', 'Largest text'][course.state.size], 1200); };
    $('#rsay').onclick = () => (this.saying ? this.hush() : this.say(this.top()));
    box.querySelectorAll('.p').forEach((e) => (e.onclick = (ev) => { if (ev.target.closest('a')) return; if (String(getSelection())) return; this.choose(+e.dataset.p); }));
    box.querySelectorAll('a[data-to]').forEach((a) => (a.onclick = (e) => { e.preventDefault(); this.link(a.dataset.to); }));
    box.querySelectorAll('[data-img]').forEach((i) => (i.onclick = () => this.app.practice.pictures([+i.dataset.img], d.title)));
    box.querySelectorAll('[data-media]').forEach((b) => (b.onclick = () => this.app.practice.play(course.media[+b.dataset.media])));
    let y0 = 0;
    sc.onscroll = () => { const y = sc.scrollTop, all = sc.scrollHeight - sc.clientHeight, pct = all > 4 ? Math.min(100, (100 * y) / all) : 100; $('#rbar').style.width = pct + '%'; if (this.jump) { this.jump = false; y0 = y; } else if (Math.abs(y - y0) > 12) { box.classList.toggle('quiet', !this.saying && y > y0 && y > 80 && pct < 98); y0 = y; } clearTimeout(this.memo); this.memo = setTimeout(() => this.remember(), 400); };
    const start = para ?? (course.read(d) < 100 ? course.place(d) : 0);
    if (start > 0) { requestAnimationFrame(() => this.to(start, 'auto')); setTimeout(() => this.doc === d && this.to(start, 'auto'), 260); if (para != null) { const e = box.querySelector(`[data-p="${para}"]`); e?.classList.add('on'); setTimeout(() => e?.classList.remove('on'), 2600); } }
    sc.focus({ preventScroll: true });
  }
  para(p) { return this.box.querySelector(`.p[data-p="${p}"]`); }
  to(p, behavior = 'smooth') { const e = this.para(p), sc = $('#rscroll'); if (!e || !sc) return; const top = Math.max(0, Math.min(e.offsetTop - 90, sc.scrollHeight - sc.clientHeight)); this.jump = behavior === 'auto' && Math.abs(top - sc.scrollTop) > 1; sc.scrollTo({ top, behavior }); } // a jump to a saved place is not reading on: the buttons stay
  top() { const sc = $('#rscroll'); if (!sc) return 0; let at = 0; for (const e of sc.querySelectorAll('.p')) { if (e.offsetTop - 110 > sc.scrollTop) break; at = +e.dataset.p; } return at; }
  remember() { const sc = $('#rscroll'); if (!this.doc || !sc) return; const all = sc.scrollHeight - sc.clientHeight, pct = all > 4 ? (100 * sc.scrollTop) / all : 100; course.setPlace(this.doc, pct > 97 ? 100 : pct, this.top()); }
  link(to) {
    const [i, id] = to.slice(1).split('.').map(Number), d = course.docs[i]; if (!d) return;
    if (d.kind === KIND.DECK) return this.app.practice.deck(d);
    course.posts(d).then((ps) => { let n = 0; for (const p of ps) { if (p.id === id) break; n += paras(p.text).length; } this.open(d, n || null); }).catch(() => {});
  }

  // ---------- one paragraph: keep it, write by it, share it, hear from it ----------
  choose(p) {
    const was = this.chosen; this.closePick(); if (was === p) return;
    this.chosen = p; const e = this.para(p); e.classList.add('on'); this.box.classList.add('quiet');
    const bar = document.createElement('div'), kept = course.kept(this.doc, p) >= 0; bar.className = 'pick glass'; bar.id = 'pick';
    const items = [['keep', kept ? 'Kept' : 'Keep', () => { course.toggle(this.doc, p, this.texts[p]); this.para(p).classList.toggle('kept', !kept); this.app.toast(kept ? 'No longer kept' : 'Kept. Find it under Chapters', 1800); }], ['note', 'Note', () => this.write(p)], ['copy', 'Copy', () => navigator.clipboard?.writeText(this.quote(p)).then(() => this.app.toast('Copied', 1200), () => this.app.toast('Copying is not allowed here'))], ['say', 'Listen', () => this.say(p)]];
    if (navigator.share) items.splice(3, 0, ['share', 'Share', () => navigator.share({ text: this.quote(p) }).catch(() => {})]);
    bar.innerHTML = items.map(([i, l]) => `<button>${icon(i)}${l}</button>`).join('');
    [...bar.children].forEach((b, i) => (b.onclick = () => { this.closePick(); items[i][2](); }));
    this.box.append(bar);
  }
  closePick() { if (this.chosen == null) return; this.para(this.chosen)?.classList.remove('on'); $('#pick')?.remove(); this.chosen = null; this.box.classList.remove('quiet'); }
  quote(p) { return `${this.texts[p]}\n\n${this.doc.title} (Soulful Japa, ${course.label(this.doc)})`; }
  async write(p) {
    const d = this.doc, text = await this.app.dialog((panel, done) => {
      panel.innerHTML = '<h2>My note</h2><textarea aria-label="My note" placeholder="Only on this device"></textarea><div class="btn-row"><button class="btn" id="nt-no">Cancel</button><button class="btn main" id="nt-ok">Save</button></div>';
      const a = panel.querySelector('textarea'); a.value = course.note(d, p); $('#nt-no').onclick = () => done(); $('#nt-ok').onclick = () => done(a.value); setTimeout(() => a.focus(), 60);
    });
    if (text == null) return;
    course.setNote(d, p, text);
    this.box.querySelector(`.mine[data-for="${p}"]`)?.remove();
    if (text.trim()) { const e = document.createElement('p'); e.className = 'mine'; e.dataset.for = p; e.textContent = text.trim(); this.para(p).after(e); }
  }

  // ---------- read aloud, a paragraph at a time ----------
  say(p) {
    if (!('speechSynthesis' in window)) return this.app.toast('This browser cannot read aloud.');
    if (this.app.state === 'listening') return this.app.toast('I am listening to your japa. Pause it first.');
    this.app.practice.quiet(); this.hush();
    const run = (this.saying = {}), btn = $('#rsay'); btn?.setAttribute('aria-pressed', 'true');
    this.box.classList.remove('quiet'); // the button that stops it stays in reach
    const step = (i) => {
      if (this.saying !== run) return;
      this.box.querySelector('.saying')?.classList.remove('saying');
      if (i >= this.texts.length) return this.hush();
      const e = this.para(i); e?.classList.add('saying'); if (i !== p) this.to(i);
      const parts = this.texts[i].match(/[^.!?।\n]+[.!?।\n]*/g) || []; let k = 0; // short pieces: some phones stop on long ones
      const more = () => { if (this.saying !== run) return; if (k >= parts.length) return step(i + 1); const u = new SpeechSynthesisUtterance(parts[k++]); u.lang = LANGS[this.doc?.lang || 0][1]; u.rate = 0.95; u.onend = more; u.onerror = (x) => { if (this.saying === run && x.error !== 'interrupted' && x.error !== 'canceled') { this.hush(); this.app.toast('The device could not read this aloud.'); } }; this.utter = u; speechSynthesis.speak(u); };
      more();
    };
    step(p);
  }
  hush() { if (!this.saying) return; this.saying = null; speechSynthesis.cancel(); this.box.querySelector('.saying')?.classList.remove('saying'); $('#rsay')?.setAttribute('aria-pressed', 'false'); }
}
