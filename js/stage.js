// The stage: a mala of 108 beads and the main bead. One mala, two lives: it counts japa, and it is the way
// through the course.
// Holds the positions and springs, listens to the finger, and asks leaf.js for a frame only while something moves.
import { Leaf, skyAt, onGround, GROUNDS } from './leaf.js';

const $ = (s) => document.querySelector(s);
export const still = () => document.documentElement.dataset.motion === 'still';

class Spring {
  constructor(v, k = 170, d = 22) { this.v = v; this.to = v; this.s = 0; this.k = k; this.d = d; }
  set(to, now) { this.to = to; if (now) { this.v = to; this.s = 0; } }
  step(dt) { if (this.v === this.to && !this.s) return false; const n = Math.ceil(dt / 0.008), h = dt / n; for (let i = 0; i < n; i++) { this.s += (this.k * (this.to - this.v) - this.d * this.s) * h; this.v += this.s * h; } if (Math.abs(this.to - this.v) < 4e-3 * Math.max(1, Math.abs(this.to)) && Math.abs(this.s) < 5e-2 * Math.max(1, Math.abs(this.to))) { this.v = this.to; this.s = 0; } return true; }
}

const N = 108;
const SLIP = 60; // px, about a centimetre
export class Stage {
  constructor() {
    this.canvas = $('#leaf');
    this.leaf = new Leaf(this.canvas);
    this.leaf.onrestore = () => { this.numKey = ''; this.layout(true); };
    document.documentElement.dataset.gl = this.leaf.ok ? 'on' : 'off';
    this.mode = 'cover'; // cover | japa | read
    this.beads = N; this.count = 0; this.form = 0; // form: how far the mantra being chanted has come, 0-1
    this.low = new Uint8Array(N); // counted, but under the person's own clarity goal
    this.read = new Float32Array(N); this.kept = new Uint8Array(N); this.sel = 0; this.total = N;
    this.r = Array.from({ length: N }, () => new Spring(0, 200, 27)); // how far each bead has turned from plain wood to gold
    this.wob = Array.from({ length: N }, () => new Spring(0, 420, 20));
    this.roll = Array.from({ length: N }, () => new Spring(1, 150, 21)); // 0 = not there yet, 1 = on the thread
    this.box = [new Spring(0, 120, 22), new Spring(0, 120, 22), new Spring(1, 120, 22), new Spring(1, 120, 22)]; // the loop: centre and half size
    this.square = new Spring(0, 120, 22); // 0 = a circle, on the opening screen; 1 = the shape of the screen
    this.lens = new Spring(0, 200, 24); this.lensR = new Spring(0, 200, 22);
    this.veil = new Spring(0, 130, 23); this.head = new Spring(0, 60, 14); // the main bead turns to gold with the day's rounds
    this.numMix = new Spring(1, 150, 24); this.numKey = ''; this.numA = new Spring(1, 200, 26);
    this.frames = 0;
    this.sky();
    new ResizeObserver(() => this.layout()).observe(document.documentElement);
    matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', () => this.wake());
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && this.wake());
    // however late the pictures come, look at the glass again when the page has finished moving it
    document.addEventListener('transitionend', (e) => { if (/opacity|transform|visibility|top/.test(e.propertyName) && e.target.matches?.('.place, #loop, #top, #bar, [data-glass], .notes')) this.reglass(); });
    this.touch();
  }

  // ---------- light ----------
  sky(choice = this.choice || 'auto') {
    this.choice = choice; const hour = skyAt(choice), s = onGround(this.ground, hour); this.now = s; this.leaf.ground = Math.max(0, Object.keys(GROUNDS).indexOf(this.ground)); this.leaf.light(s, hour);
    const css = (c, k = 1) => `rgb(${c.map((v) => Math.round(Math.min(1, v * k) * 255)).join(' ')})`, st = document.documentElement.style;
    st.setProperty('--leaf', css(s.base)); st.setProperty('--deep', css(s.deep)); st.setProperty('--water', css(s.wa)); st.setProperty('--sun', css(s.lit)); st.setProperty('--vein', css(s.vein));
    document.documentElement.dataset.sky = s.dark ? 'dark' : 'light';
    this.theme(); this.wake();
    return s;
  }
  theme(light = this.light) {
    this.light = light; this.leaf.wash = light ? [0.945, 0.965, 0.945, 0.76] : [...this.now.deep.map((v) => v * 0.8), 0.5];
    document.querySelector('meta[name=theme-color]').content = '#' + this.now.deep.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
    this.wake();
  }

  // ---------- geometry ----------
  // Where the loop goes comes from the page: the #loop box is laid out by CSS, the beads follow it. On the
  // opening screen the mala is a small ring, and it opens out from there.
  layout(now = false) {
    const w = window.innerWidth, h = window.innerHeight; if (!w || !h) return;
    const sized = this.leaf.w !== w || this.leaf.h !== h; this.leaf.size(w, h);
    const at = (e) => { const b = $(e).getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2, b.width / 2, b.height / 2]; }, l = at('#loop'), c0 = this.mode === 'cover' ? at('#cover-ring') : l, t = c0[2] ? c0 : l, snap = now === true || sized || !this.placed || still();
    this.box.forEach((s, i) => s.set(t[i], snap)); this.square.set(t === c0 && this.mode === 'cover' ? 0 : 1, snap); this.placed = true;
    // the leaf lies still, large enough for the mala at its largest; painting it is the only costly thing here
    if (sized || !this.leaf.leafAt[0]) { const a = l[2], c = (h - 66) / 2; this.leaf.leafAt = [w / 2, h / 2 - 8, Math.max(Math.hypot(a, c) * 0.955, Math.min(w, h) * 0.52)]; this.leaf.textAt = [w / 2, l[1], a - 6, l[3] - 6]; this.leaf.stale = true; }
    this.path = null; this.glassy = true; this.wake();
  }
  // the page is moving the loop: keep up with it until it has arrived
  follow(ms = 700) { if (still()) return this.layout(true); this.following = performance.now() + ms; this.reglass(ms); }
  // A squircle run round at even steps, clockwise from the main bead at the bottom and back to it.
  points() {
    const [cx, cy, a, b] = this.box.map((s) => s.v), q = this.square.v, key = `${a.toFixed(1)},${b.toFixed(1)},${q.toFixed(2)}`;
    if (!this.path || this.path.key !== key) {
      const n = 2 + q * (1 + Math.min(2.2, Math.abs(Math.log(b / a)) * 4)), M = 720, xs = new Float32Array(M + 1), ys = new Float32Array(M + 1), len = new Float32Array(M + 1), pw = (v) => Math.sign(v) * Math.pow(Math.abs(v), 2 / n);
      for (let i = 0; i <= M; i++) { const t = Math.PI / 2 + (i / M) * 2 * Math.PI; xs[i] = a * pw(Math.cos(t)); ys[i] = b * pw(Math.sin(t)); if (i) len[i] = len[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]); }
      const L = len[M], upTo = this.mode === 'read' ? this.total : this.beads, out = new Float32Array(N * 2), turn = new Float32Array(N); let j = 1;
      const head = Math.max(8, Math.min(17.5, L * 0.0105)), gap = head * 1.30 + Math.min(13, L * 0.0045), st = (L - gap * 2) / Math.max(1, upTo - 1);
      for (let i = 0; i < N; i++) { const s = gap + Math.min(i, upTo - 1) * st; j = 1; let lo = 1, hi = M; while (lo < hi) { const m = (lo + hi) >> 1; if (len[m] < s) lo = m + 1; else hi = m; } j = lo; const f = (s - len[j - 1]) / Math.max(1e-6, len[j] - len[j - 1]); out[i * 2] = xs[j - 1] + (xs[j] - xs[j - 1]) * f; out[i * 2 + 1] = ys[j - 1] + (ys[j] - ys[j - 1]) * f; turn[i] = Math.atan2(ys[j] - ys[j - 1], xs[j] - xs[j - 1]); }
      this.path = { key, out, turn, step: st, foot: b, head, xs, ys, M };
    }
    return { cx, cy, ...this.path };
  }
  get fullR() { const p = this.points(); return Math.min(p.step * 0.475, this.box[2].v * 0.09, 12); }
  // the thread, as a ribbon of triangles; only made again when the loop has moved
  string(p) {
    const key = `${p.key},${p.cx.toFixed(1)},${p.cy.toFixed(1)}`; if (key === this.strung) return; this.strung = key;
    const E = 180, v = new Float32Array((E + 1) * 6), wd = Math.max(2.4, Math.min(5, this.fullR * 0.62));
    for (let i = 0; i <= E; i++) { const a = (i * p.M) / E, k = a % p.M, q = (k + 2) % p.M, o = (k - 2 + p.M) % p.M, dx = p.xs[q] - p.xs[o], dy = p.ys[q] - p.ys[o], l = Math.hypot(dx, dy) || 1, nx = (-dy / l) * wd, ny = (dx / l) * wd; v.set([p.cx + p.xs[k] + nx, p.cy + p.ys[k] + ny, 1, p.cx + p.xs[k] - nx, p.cy + p.ys[k] - ny, -1], i * 6); }
    this.leaf.newThread = v;
  }

  // ---------- what the beads should be ----------
  aim(now = false) {
    const n = this.mode === 'read' ? this.total : this.beads;
    for (let i = 0; i < N; i++) {
      let v = 0;
      if (this.mode !== 'cover' && i < n) {
        if (this.mode === 'read') v = this.read[i];
        else v = i < this.count ? (this.low[i] ? 0.6 : 1) : i === this.count ? 0.5 * this.form : 0;
      }
      this.r[i].set(v, now || still());
    }
    this.lensR.set(this.mode === 'read' ? 1 : 0, now || still());
    this.wake();
  }
  show(mode, opts = {}) {
    const from = this.mode; this.mode = mode; Object.assign(this, opts); this.path = null;
    if (mode === 'cover' && !still()) this.roll.forEach((s, i) => { s.v = 0; s.s = 0; s.to = 0; setTimeout(() => { s.to = 1; this.wake(); }, 120 + i * 6); }); // strung bead by bead
    if (from === 'cover' || mode === 'cover') this.layout();
    this.aim(); this.lens.set(this.sel, from !== 'read' || still()); this.glassy = true; this.wake();
  }
  // one more mantra
  drop(count, on = true) {
    if (this.gathering) { this.next = count; return; }
    this.count = count; this.form = 0; this.aim();
    if (on && !still() && count) { const i = count - 1; this.wob[i].v = 0.34; if (this.wob[i - 1]) this.wob[i - 1].v = 0.12; if (this.wob[i + 1]) this.wob[i + 1].v = 0.12; }
    this.wake();
  }
  // in four steps, a line of the mantra each, so that a long japa costs a few frames a mantra and not sixty a second
  forming(p) { p = Math.floor(p * 4) / 4; if (this.gathering || this.mode !== 'japa' || p === this.form) return; this.form = p; if (this.count < this.beads) this.r[this.count].set(0.5 * p, true); this.wake(); }
  // A round is full: from the main bead round to it again, the beads turn back to plain wood, ready for the next.
  gather(rounds, then) {
    this.rounds16(rounds); this.next = 0; if (still() || !this.leaf.ok || document.hidden || this.mode !== 'japa') { then(); return; }
    this.gathering = true;
    for (let i = 0; i < this.beads; i++) setTimeout(() => { this.wob[i].v = 0.30; this.r[i].to = 0; this.wake(); }, 350 + (i / this.beads) * 1000);
    setTimeout(() => { this.gathering = false; this.count = this.next; this.form = 0; this.low.fill(0); this.aim(); then(); }, 1600);
  }
  // how much of the day's rounds are done, in sixteenths
  rounds16(n, now) { this.head.set(n / 16, now || still()); this.wake(); }
  // the page in front covers the leaf: 0 not at all, 1 fully
  cover(v) { this.veil.set(v, still()); this.wake(); }

  // ---------- frames ----------
  // One picture is ever waiting, whoever asks and however often: asking while one is being drawn only
  // means one more after it.
  wake() { if (this.drawing) { this.again = true; return; } if (!this.raf && this.leaf.ok) { this.last = 0; this.next1(); } }
  next1() { this.raf = requestAnimationFrame((t) => this.frame(t)); }
  frame(t) {
    this.raf = 0; if (document.hidden) return;
    // while the microphone is on, 30 pictures a second at most: hours of japa should not warm the phone
    if (this.calm && this.last && t - this.last < 26) return this.next1();
    if (this.last) this.pace(t - this.last);
    const dt = this.last ? Math.min(0.05, (t - this.last) / 1000) : 0.016; this.last = t; let go = false;
    this.drawing = true; this.again = false;
    if (this.glassMoving && this.glassMoving <= performance.now()) { this.glassMoving = 0; this.glassy = true; } // one last look, now that it stands still
    const step = (s) => { if (s.step(dt)) go = true; };
    this.box.forEach(step); this.r.forEach(step); this.wob.forEach(step); this.roll.forEach(step);
    [this.square, this.lens, this.lensR, this.veil, this.head, this.numMix, this.numA].forEach(step);
    if (this.following > performance.now()) { this.layout(true); go = true; } else if (this.following) { this.following = 0; this.layout(true); }
    this.fill(); this.leaf.draw(); this.frames++;
    this.drawing = false;
    if (go || this.again || this.glassMoving) this.next1();
  }
  // An older phone that cannot keep up gets a coarser picture first, and then a still one.
  pace(ms) {
    if (still()) return;
    this.slow = ms > 48 ? (this.slow || 0) + 1 : Math.max(0, (this.slow || 0) - 1);
    if (this.slow < 24) return;
    this.slow = 0;
    if (this.leaf.most > 1.2) { this.leaf.most = 1.2; this.leaf.w = 0; this.layout(true); } else document.documentElement.dataset.motion = 'still';
  }
  fill() {
    const p = this.points(), D = this.leaf.beads, full = this.fullR, n = Math.min(N, Math.max(1, this.mode === 'read' ? this.total : this.beads)), one = (v) => Math.max(0, Math.min(1, v)); let k = 0;
    const put = (x, y, r, done, turn = 0, kept = 0, kind = 0) => D.set([x, y, r, 0, done, turn, kept, kind], k++ * 8);
    for (let i = 0; i < n; i++) { const pale = this.mode === 'japa' && this.low[i] && i < this.count; put(p.cx + p.out[i * 2], p.cy + p.out[i * 2 + 1], full * Math.max(0, this.roll[i].v) * (1 + this.wob[i].v) * (pale ? 0.88 : 1), one(this.r[i].v), p.turn[i], this.mode === 'read' && this.kept[i] ? 1 : 0); }
    put(p.cx, p.cy + p.foot, p.head / 0.6, one(this.head.v), 0, 0, 1); // the main bead
    if (this.lensR.v > 0.01 && this.mode === 'read') { const [x, y] = this.at(this.lens.v, p); put(x, y, Math.max(17, full * 2), one(this.lensR.v), 0, 0, 2); }
    this.string(p); this.leaf.threadA = one((this.roll[0].v + this.roll[n >> 1].v + this.roll[n - 1].v) / 3);
    this.leaf.nBeads = k; this.leaf.veil = one(this.veil.v);
    this.panes(); this.numeral();
  }
  at(i, p = this.points()) { const a = Math.max(0, Math.min(N - 1, Math.floor(i))), b = Math.min(N - 1, a + 1), f = i - a; return [p.cx + p.out[a * 2] + (p.out[b * 2] - p.out[a * 2]) * f, p.cy + p.out[a * 2 + 1] + (p.out[b * 2 + 1] - p.out[a * 2 + 1]) * f]; }

  // Every visible [data-glass] element gets real glass under it, drawn where the browser put it.
  panes() {
    if (this.glassy || this.glassMoving > performance.now() || this.box.some((s) => s.s)) {
      this.glassy = false; this.leaf.glass = [];
      if (this.veil.to) return; // over a page the glass is the browser's own
      for (const e of document.querySelectorAll('[data-glass]')) {
        const b = e.getBoundingClientRect(); if (!b.width || e.closest('[hidden]')) continue; const cs = getComputedStyle(e); if (cs.visibility === 'hidden') continue;
        let al = 1; for (let x = e; x && x !== document.body; x = x.parentElement) al *= +getComputedStyle(x).opacity; if (al < 0.01) continue;
        const t = (cs.getPropertyValue('--tint') || '1 1 1 .06').trim().split(/\s+/).map(Number);
        this.leaf.glass.push({ box: [b.left + b.width / 2, b.top + b.height / 2, b.width / 2, b.height / 2], rad: Math.min(parseFloat(cs.borderTopLeftRadius) || 0, b.height / 2, b.width / 2), tint: t, al });
      }
    }
  }
  // call when glass elements appear, move or change; ms = how long they will be moving
  reglass(ms = 0) { this.glassy = true; if (ms && !still()) this.glassMoving = performance.now() + ms; this.wake(); }

  numeral() {
    const e = $(this.mode === 'read' ? '#bead-no' : '#count'), N1 = this.leaf.num; N1.on = this.mode !== 'cover' && !!e;
    if (!N1.on) return;
    const b = e.getBoundingClientRect(); if (!b.height) { N1.on = false; return; }
    const cs = getComputedStyle(e); if (cs.visibility === 'hidden' && $('#setup.show')) { N1.on = false; return; } const size = parseFloat(cs.fontSize), h = size * 1.5, w = Math.max(b.width, size * 2.4) + size * 0.3, text = e.textContent, key = text + this.mode + (w | 0) + (h | 0);
    if (key !== this.numKey) { const morph = this.leaf.number(text, `${cs.fontWeight} ${size}px ${cs.fontFamily}`, w, h, parseFloat(cs.letterSpacing) || 0); this.numKey = key; this.numMix.set(1); if (morph && !still()) { this.numMix.v = 0; this.numMix.s = 0; } else this.numMix.v = 1; requestAnimationFrame(() => this.wake()); }
    N1.box = [b.left + b.width / 2, b.top + b.height / 2, w / 2, h / 2]; N1.mix = Math.max(0, Math.min(1, this.numMix.v)); N1.alpha = Math.max(0, Math.min(1, this.numA.v));
  }

  // ---------- the finger on the mala ----------
  // While counting, a touch that slides by up to SLIP still counts: not every hand is steady.
  touch() {
    const st = $('#stage'); let on = null;
    const near = (x, y) => { const p = this.points(), n = this.mode === 'read' ? this.total : this.beads; let best = 0, d = 1e9; for (let i = 0; i < n; i++) { const q = Math.hypot(p.cx + p.out[i * 2] - x, p.cy + p.out[i * 2 + 1] - y); if (q < d) { d = q; best = i; } } return [best, d]; };
    st.addEventListener('pointerdown', (e) => { if (e.target.closest('button,a,input,select,.ui')) return; const [i, d] = near(e.clientX, e.clientY); on = { x: e.clientX, y: e.clientY, t: performance.now(), ring: this.mode === 'read' && d < 34, moved: false, id: e.pointerId }; if (on.ring) { st.setPointerCapture(e.pointerId); this.pick(i, false); } });
    st.addEventListener('pointermove', (e) => { if (!on || e.pointerId !== on.id) return; if (Math.hypot(e.clientX - on.x, e.clientY - on.y) > 10) on.moved = true; if (on.ring) this.pick(near(e.clientX, e.clientY)[0], false); });
    const end = (e) => { if (!on || e.pointerId !== on.id) return; const g = on, dx = e.clientX - g.x, dy = e.clientY - g.y, quick = performance.now() - g.t < 700; on = null; if (g.ring) { this.pick(this.sel, true); return; } if (e.type === 'pointercancel') return; if (Math.hypot(dx, dy) <= (this.mode === 'japa' ? SLIP : 10) && (this.mode === 'japa' || !g.moved)) this.ontap?.(e); else if (quick && Math.max(Math.abs(dx), Math.abs(dy)) > 44) this.onswipe?.(Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'up' : 'down'); };
    st.addEventListener('pointerup', end); st.addEventListener('pointercancel', end);
  }
  pick(i, settled) { i = Math.max(0, Math.min(this.total - 1, i)); const n = i !== this.sel; this.sel = i; this.lens.set(i, still()); this.wake(); if (n || settled) this.onpick?.(i, settled); }
}
