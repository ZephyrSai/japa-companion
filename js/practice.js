// Practice: the bhāvana cards of the 16 malas, the 16-week plan, quotes and the library. Also the card
// viewer, the audio player and the search page.
import { course, KIND, LANGS, html, plain, paras, picture, mediaURL } from './course.js';
import * as layers from './layers.js';
import { fmtDur } from './stats.js';
import { GURU } from './texts.js';

const $ = (s) => document.querySelector(s), icon = (n) => `<svg><use href="#i-${n}"/></svg>`;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// sixteen grounds, from the leaf's green round to the lotus
const ground = (n) => { const h = 158 + ((n - 1) / 15) * 200, c = 0.085 + 0.045 * Math.abs((n - 8.5) / 7.5); return `linear-gradient(155deg, oklch(0.50 ${c.toFixed(3)} ${h.toFixed(0)}), oklch(0.31 ${(c * 0.8).toFixed(3)} ${(h + 14).toFixed(0)}))`; };
const VEINS = `<svg class="veins" viewBox="0 0 200 200" aria-hidden="true">${Array.from({ length: 22 }, (_, i) => { const a = (i / 22) * Math.PI * 2, p = (r, d) => `${(100 + r * Math.cos(a + d)).toFixed(1)} ${(100 + r * Math.sin(a + d)).toFixed(1)}`; return `<path d="M${p(6, 0)}L${p(52, 0.02)}L${p(97, -0.09)}M${p(52, 0.02)}L${p(97, 0.1)}"/>`; }).join('')}<circle cx="100" cy="100" r="98"/></svg>`;

export class Practice {
  constructor(app) { this.app = app; this.audio = null; this.kinds = 'all'; }

  // ---------- the page ----------
  async show(keep = false) {
    const el = $('#scr-practice'), y = keep ? el.scrollTop : 0;
    try { await course.load(); } catch { el.innerHTML = `<div class="head"><h1>Practice</h1>${GURU}</div><p class="empty">The course could not be loaded. Connect to the internet once and open this page again.</p>`; return; }
    const now = ((this.app.roundNumber - 1) % 16) + 1, weeks = course.docs.filter((d) => d.kind === KIND.WEEK), how = weeks.find((d) => !d.tag), quotes = course.docs.filter((d) => d.kind === KIND.QUOTES), decks = course.docs.filter((d) => d.kind === KIND.DECK && !/cue cards/i.test(d.title)), thought = this.app.thought;
    el.innerHTML = `<div class="head"><button class="icon" data-back aria-label="Back">${icon('back')}</button><h1>Practice</h1>${GURU}</div>
      <h2>Sixteen malas, sixteen moods</h2>
      <div class="fan" id="fan">${course.malas.map((m) => `<button class="mala" data-mala="${m.n}" style="--bg:${ground(m.n)}">${VEINS}<span class="n">${m.n}</span><b>${esc(m.name)}</b><span>${esc(m.mean)}</span>${m.n === now ? '<em>This round</em>' : ''}</button>`).join('')}</div>
      <h2>Sixteen weeks</h2>
      <div class="weeks">${weeks.filter((d) => d.tag).map((d) => `<button data-doc="${d.i}" style="--p:${course.read(d)}" aria-label="Week ${d.tag}, ${course.read(d)}% read">${d.tag}</button>`).join('')}</div>
      ${how ? `<div class="group" style="margin-top:12px"><button class="row-b" data-doc="${how.i}"><span class="no tiny">${icon('read')}</span><span><b>How to practise</b><small>What to do on each day of a week</small></span>${icon('next')}</button></div>` : ''}
      ${thought ? `<h2>Today’s thought</h2><div class="group pad"><p class="thought">${esc(thought[0])}</p>${thought[1] ? `<p class="muted small" style="margin-top:8px">${esc(thought[1])}</p>` : ''}</div>` : ''}
      <h2>Quotes</h2><div class="group">${quotes.map((d) => `<button class="row-b" data-doc="${d.i}"><span class="no">${d.n}</span><span><b>${esc({ Golden: 'Golden quotes', Diamond: 'Diamond quotes', 'Gītā': 'From the Bhagavad-gītā classes', Highlights: d.lang ? 'Highlights in Hindi' : 'Highlights of the course' }[d.title] || d.title)}</b></span>${icon('next')}</button>`).join('')}</div>
      <h2>Listen and watch</h2><div class="group">${course.media.filter((m) => m.type < 2).map((m) => `<button class="row-b" data-media="${m.i}"><span class="no tiny">${icon(m.type ? 'film' : 'play')}</span><span><b>${esc(m.name)}</b><small>${fmtDur(m.sec * 1000, true)}</small></span></button>`).join('')}</div>
      <h2>Slides</h2><div class="group">${decks.map((d) => `<button class="row-b" data-doc="${d.i}"><span class="no">${d.n}</span><span><b>${esc(d.title)}</b></span>${icon('next')}</button>`).join('')}</div>`;
    el.querySelectorAll('[data-mala]').forEach((b) => (b.onclick = () => this.mala(+b.dataset.mala)));
    el.querySelectorAll('[data-doc]').forEach((b) => (b.onclick = () => this.app.reading.open(course.docs[+b.dataset.doc])));
    el.querySelectorAll('[data-media]').forEach((b) => (b.onclick = () => this.play(course.media[+b.dataset.media])));
    const f = $('#fan'); f.scrollLeft = f.children[now - 1].offsetLeft - f.children[0].offsetLeft;
    el.scrollTop = y;
  }

  // ---------- cards and slides ----------
  // The cards of one mala: the main card first, then its sub cards.
  async mala(n) {
    try { await course.load(); } catch { return this.app.toast('The cards could not be loaded. Connect to the internet once.', 5000); }
    const m = course.malas[n - 1], docs = course.docs.filter((d) => d.kind === KIND.CARD && d.tag === n), slides = [];
    for (const d of docs) for (const p of await course.posts(d)) { for (const i of p.img) slides.push({ img: i, doc: d }); if (plain(p.text).trim()) slides.push({ text: p.text, doc: d }); }
    this.gallery(`${m.name}: ${m.mean}`, slides);
  }
  async deck(d) { try { const ps = await course.posts(d); this.gallery(d.title, ps.flatMap((p) => p.img.map((i) => ({ img: i, doc: d, text: p.text })))); } catch { this.app.toast('These slides are not on the device yet. Connect to the internet.', 5000); } }
  pictures(list, title) { this.gallery(title, list.map((i) => ({ img: i }))); }
  gallery(title, slides) {
    const g = $('#gallery'); this.slides = slides;
    g.innerHTML = `<div class="ghead"><b>${esc(title)}</b></div><button class="x glass" id="gx" aria-label="Close">${icon('close')}</button>
      <div class="slides" id="slides" tabindex="0">${slides.map((s, i) => `<div class="slide" data-i="${i}">${s.img != null ? `<img ${i < 2 ? `src="${picture(s.img)}"` : `data-src="${picture(s.img)}"`} width="${course.img[s.img][0]}" height="${course.img[s.img][1]}" alt="${esc(s.doc ? `${s.doc.title}, picture ${i + 1}` : title)}">` : s.video ? `<video src="${s.video}" controls playsinline autoplay></video>` : `<div class="p">${html(s.text)}</div>`}</div>`).join('')}</div>
      ${slides.length > 1 ? `<div class="gfoot"><button class="icon" id="gp" aria-label="Previous">${icon('back')}</button><span id="gn"></span><button class="icon" id="gf" aria-label="Next">${icon('next')}</button></div>` : '<div style="height:24px"></div>'}`;
    const box = $('#slides'), at = () => Math.round(box.scrollLeft / Math.max(1, box.clientWidth)), go = (i) => box.scrollTo({ left: i * box.clientWidth, behavior: document.documentElement.dataset.motion === 'still' ? 'auto' : 'smooth' });
    const seen = () => { const i = at(); [i, i + 1, i - 1].forEach((k) => { const im = box.children[k]?.querySelector('img[data-src]'); if (im) { im.src = im.dataset.src; im.removeAttribute('data-src'); } }); if ($('#gn')) $('#gn').textContent = `${i + 1} of ${slides.length}`; if ($('#gp')) { $('#gp').disabled = i <= 0; $('#gf').disabled = i >= slides.length - 1; $('#gp').style.opacity = i <= 0 ? 0.3 : 1; $('#gf').style.opacity = i >= slides.length - 1 ? 0.3 : 1; } };
    box.onscroll = seen;
    box.onclick = (e) => { const s = e.target.closest('.slide'), im = e.target.closest('img'); if (!s || !im) return; const b = im.getBoundingClientRect(), fx = (e.clientX - b.left) / b.width, fy = (e.clientY - b.top) / b.height; s.classList.toggle('zoom'); if (s.classList.contains('zoom')) { s.scrollLeft = im.offsetWidth * fx - s.clientWidth / 2; s.scrollTop = im.offsetHeight * fy - s.clientHeight / 2; } };
    g.onkeydown = (e) => { const k = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (k) { e.preventDefault(); go(at() + k); } };
    g.querySelectorAll('a[data-to]').forEach((a) => (a.onclick = (e) => { e.preventDefault(); const to = a.dataset.to; layers.pop(); setTimeout(() => this.app.reading.link(to), 60); }));
    if ($('#gp')) { $('#gp').onclick = () => go(at() - 1); $('#gf').onclick = () => go(at() + 1); }
    $('#gx').onclick = () => layers.pop();
    if (g.hidden) { g.hidden = false; layers.push(() => { g.hidden = true; g.innerHTML = ''; }); }
    seen(); box.focus({ preventScroll: true });
  }

  // ---------- sound and video ----------
  play(m) {
    if (this.app.state === 'listening') return this.app.toast('I am listening to your japa. Pause it first.');
    if (m.type === 2) return this.deck(course.docs[m.doc]);
    this.app.reading.hush();
    if (m.type === 1) { this.quiet(); return this.gallery(m.name, [{ video: mediaURL(m) }]); }
    if (!this.audio) { const a = (this.audio = new Audio()); a.preload = 'metadata'; a.ontimeupdate = () => this.bar(); a.onplay = a.onpause = () => this.bar(true); a.onended = () => this.bar(true); a.onerror = () => { if (this.track) { this.app.toast('This browser could not play that recording.', 4500); this.stopAudio(); } }; }
    if (this.track === m) { this.audio.paused ? this.audio.play().catch(() => {}) : this.audio.pause(); return; }
    this.track = m; this.audio.src = mediaURL(m); this.audio.play().catch(() => {});
    const p = $('#player'); p.hidden = false;
    p.innerHTML = `<button class="icon" id="pl-go" aria-label="Pause">${icon('pause')}</button><div class="t"><span></span><input type="range" min="0" max="${m.sec}" value="0" step="1" aria-label="Position"></div><button class="icon" id="pl-x" aria-label="Stop">${icon('close')}</button>`;
    p.querySelector('span').textContent = m.name;
    $('#pl-go').onclick = () => this.play(m); $('#pl-x').onclick = () => this.stopAudio();
    p.querySelector('input').oninput = (e) => (this.audio.currentTime = +e.target.value);
  }
  bar(state) { const p = $('#player'); if (p.hidden) return; const i = p.querySelector('input'); if (document.activeElement !== i || !state) i.value = this.audio.currentTime; i.style.setProperty('--v', i.value / (+i.max || 1)); if (state) { $('#pl-go').innerHTML = icon(this.audio.paused ? 'play' : 'pause'); $('#pl-go').setAttribute('aria-label', this.audio.paused ? 'Play' : 'Pause'); } }
  stopAudio() { this.track = null; if (this.audio) { this.audio.pause(); this.audio.removeAttribute('src'); this.audio.load(); } $('#player').hidden = true; }
  quiet() { if (this.audio && !this.audio.paused) this.audio.pause(); document.querySelectorAll('#gallery video').forEach((v) => v.pause()); }

  // ---------- find ----------
  async find() {
    const el = $('#scr-find');
    if (!el.firstChild) {
      const K = [['all', 'Everything'], ['q', 'Questions'], ['m', 'Modules'], ['c', 'Cards'], ['l', 'Quotes']];
      el.innerHTML = `<div class="head"><button class="icon" data-back aria-label="Back">${icon('back')}</button><h1>Search</h1>${GURU}</div><label class="search">${icon('search')}<input id="fq" type="search" enterkeyhint="search" autocomplete="off" spellcheck="false" placeholder="A word, or a question" aria-label="Search the course"></label>
        <div class="chips" id="fk">${K.map(([v, l]) => `<button data-v="${v}" aria-pressed="${v === this.kinds}">${l}</button>`).join('')}</div><div id="fr" aria-live="polite"></div>`;
      $('#fq').oninput = () => { clearTimeout(this.typing); this.typing = setTimeout(() => this.run(), 220); };
      $('#fq').onkeydown = (e) => { if (e.key === 'Enter') { e.target.blur(); this.run(); } };
      $('#fk').querySelectorAll('button').forEach((b) => (b.onclick = () => { this.kinds = b.dataset.v; $('#fk').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x === b)); this.run(); }));
    }
    try { await course.load(); } catch { $('#fr').innerHTML = '<p class="empty">The course could not be loaded. Connect to the internet once and open this page again.</p>'; return; }
    if (!$('#fr').firstChild) this.run();
  }
  async run() {
    const q = $('#fq').value.trim(), out = $('#fr'), id = (this.seeking = {}), kinds = { q: [KIND.QA], m: [KIND.MODULE], c: [KIND.CARD, KIND.WEEK], l: [KIND.QUOTES] }[this.kinds];
    const row = (d, snip, p, extra = '') => `<button class="row-b${d.kind === KIND.QA ? ' ask' : ''}" data-doc="${d.i}" data-p="${p}">${d.kind === KIND.QA ? '' : `<span class="no tiny">${d.kind === KIND.MODULE || d.kind === KIND.CARD ? esc(d.no) : icon({ [KIND.WEEK]: 'practice', [KIND.QUOTES]: 'keep' }[d.kind] || 'read')}</span>`}<span><b>${esc(d.kind === KIND.QUOTES ? 'Quote' : d.title)}</b><small>${snip || esc(extra || course.label(d))}</small></span></button>`;
    const wire = () => out.querySelectorAll('[data-doc]').forEach((b) => (b.onclick = () => this.app.reading.open(course.docs[+b.dataset.doc], +b.dataset.p >= 0 ? +b.dataset.p : null)));
    if (q.length < 2 && !/^\d$/.test(q)) {
      const asked = course.docs.filter((d) => d.kind === KIND.QA && /\?$/.test(d.title) && d.lang === 0), short = asked.filter((d) => d.title.length < 105 && /^[A-Z]/.test(d.title)), kindsList = kinds && !kinds.includes(KIND.QA) ? course.docs.filter((d) => kinds.includes(d.kind) && d.lang === 0) : null, day = Math.floor(Date.now() / 864e5);
      const list = kindsList || (this.kinds === 'q' ? asked : Array.from({ length: 8 }, (_, i) => short[(day * 8 + i * 37) % short.length]));
      out.innerHTML = `<h2>${kindsList ? `${list.length} in all` : this.kinds === 'q' ? `${asked.length} questions, answered` : 'Questions devotees have asked'}</h2><div class="group">${list.map((d) => row(d, '', -1)).join('')}</div>`; wire(); return;
    }
    out.innerHTML = '<p class="muted small" id="fc">Searching…</p><div class="group" id="fg" hidden></div>';
    let n = 0; const g = $('#fg');
    try { for await (const h of course.search(q, kinds, null)) { if (this.seeking !== id) return; n++; if (n <= 80) { g.hidden = false; g.insertAdjacentHTML('beforeend', row(h.d, h.snip, h.p)); } $('#fc').textContent = `${n} found`; } } catch { if (this.seeking === id) $('#fc').textContent = 'Some of the text is not on this device yet. Connect to the internet to search everything.'; wire(); return; }
    if (this.seeking !== id) return;
    $('#fc').textContent = n ? `${n} found${n > 80 ? ', showing the first 80' : ''}` : `Nothing found for “${q}”. Try one word, or a simpler spelling.`; wire();
  }
}
