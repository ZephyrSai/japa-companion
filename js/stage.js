// The stage: 108 drops on the leaf. One mala, two lives: it counts japa, and it is the way through the course.
// Holds the positions and springs, listens to the finger, and asks leaf.js for a frame only while something moves.
import { Leaf, skyAt, OPENS } from './leaf.js';

const $ = (s) => document.querySelector(s);
export const still = () => document.documentElement.dataset.motion === 'still';

class Spring {
  constructor(v, k = 170, d = 22) { this.v = v; this.to = v; this.s = 0; this.k = k; this.d = d; }
  set(to, now) { this.to = to; if (now) { this.v = to; this.s = 0; } }
  step(dt) { if (this.v === this.to && !this.s) return false; const n = Math.ceil(dt / 0.008), h = dt / n; for (let i = 0; i < n; i++) { this.s += (this.k * (this.to - this.v) - this.d * this.s) * h; this.v += this.s * h; } if (Math.abs(this.to - this.v) < 4e-3 * Math.max(1, Math.abs(this.to)) && Math.abs(this.s) < 5e-2 * Math.max(1, Math.abs(this.to))) { this.v = this.to; this.s = 0; } return true; }
}

const N = 108;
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
    this.r = Array.from({ length: N }, () => new Spring(0, 260, 24));
    this.wob = Array.from({ length: N }, () => new Spring(0, 420, 20));
    this.roll = Array.from({ length: N }, () => new Spring(1, 90, 19)); // 0 = in the middle of the leaf, 1 = in its place on the mala
    this.box = [new Spring(0, 120, 22), new Spring(0, 120, 22), new Spring(1, 120, 22), new Spring(1, 120, 22)]; // the loop: centre and half size
    this.lens = new Spring(0, 200, 24); this.lensR = new Spring(0, 200, 22);
    this.veil = new Spring(0, 130, 23); this.big = new Spring(0, 120, 18);
    this.pet = Array.from({ length: 16 }, () => new Spring(0, 70, 11)); this.lotus = new Spring(0, 110, 18);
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
    this.choice = choice; const s = skyAt(choice); this.now = s; this.leaf.light(s);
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
  // Where the loop goes comes from the page: the #loop box is laid out by CSS, the drops follow it.
  layout(now = false) {
    const w = window.innerWidth, h = window.innerHeight; if (!w || !h) return;
    const sized = this.leaf.w !== w || this.leaf.h !== h; this.leaf.size(w, h);
    const b = $('#loop').getBoundingClientRect(), t = [b.left + b.width / 2, b.top + b.height / 2, b.width / 2, b.height / 2], snap = now === true || sized || !this.placed || still();
    this.box.forEach((s, i) => s.set(t[i], snap)); this.placed = true;
    // the leaf lies still, large enough for the mala at its largest; painting it is the only costly thing here
    if (sized || !this.leaf.leafAt[0]) { const a = t[2], c = (h - 66) / 2; this.leaf.leafAt = [w / 2, h / 2 - 8, Math.max(Math.hypot(a, c) * 0.955, Math.min(w, h) * 0.52)]; this.leaf.textAt = [w / 2, t[1], a - 6, t[3] - 6]; this.leaf.stale = true; }
    this.path = null; this.glassy = true; this.wake();
  }
  // the page is moving the loop: keep up with it until it has arrived
  follow(ms = 700) { if (still()) return this.layout(true); this.following = performance.now() + ms; this.reglass(ms); }
  // A squircle run round at even steps, starting at the top.
  points() {
    const [cx, cy, a, b] = this.box.map((s) => s.v), key = `${a.toFixed(1)},${b.toFixed(1)}`;
    if (!this.path || this.path.key !== key) {
      const n = 3 + Math.min(2.2, Math.abs(Math.log(b / a)) * 4), M = 720, xs = new Float32Array(M + 1), ys = new Float32Array(M + 1), len = new Float32Array(M + 1), pw = (v) => Math.sign(v) * Math.pow(Math.abs(v), 2 / n);
      for (let i = 0; i <= M; i++) { const t = -Math.PI / 2 + (i / M) * 2 * Math.PI; xs[i] = a * pw(Math.cos(t)); ys[i] = b * pw(Math.sin(t)); if (i) len[i] = len[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]); }
      const L = len[M], gap = Math.min(L * 0.05, 46), out = new Float32Array(N * 2), step = (L - gap * 2) / (N - 1); let j = 1;
      const upTo = this.mode === 'read' ? this.total : this.beads, st = (L - gap * 2) / Math.max(1, upTo - 1);
      for (let i = 0; i < N; i++) { const s = gap + Math.min(i, upTo - 1) * st; j = 1; let lo = 1, hi = M; while (lo < hi) { const m = (lo + hi) >> 1; if (len[m] < s) lo = m + 1; else hi = m; } j = lo; const f = (s - len[j - 1]) / Math.max(1e-6, len[j] - len[j - 1]); out[i * 2] = xs[j - 1] + (xs[j] - xs[j - 1]) * f; out[i * 2 + 1] = ys[j - 1] + (ys[j] - ys[j - 1]) * f; }
      this.path = { key, out, step: st, top: -b }; void step;
    }
    return { cx, cy, ...this.path };
  }
  get fullR() { const p = this.points(); return Math.min(p.step * 0.43, this.box[2].v * 0.09, 13); }

  // ---------- what the drops should be ----------
  aim(now = false) {
    const n = this.mode === 'read' ? this.total : this.beads;
    for (let i = 0; i < N; i++) {
      let v = 0;
      if (this.mode !== 'cover' && i < n) {
        if (this.mode === 'read') v = 0.40 + 0.60 * this.read[i];
        else v = i < this.count ? (this.low[i] ? 0.68 : 1) : i === this.count ? 0.40 + 0.5 * this.form : 0.40;
      }
      this.r[i].set(v, now || still());
    }
    this.lensR.set(this.mode === 'read' ? 1 : 0, now || still());
    this.big.set(this.mode === 'cover' ? 1 : 0, now || still());
    this.wake();
  }
  show(mode, opts = {}) {
    const from = this.mode; this.mode = mode; Object.assign(this, opts); this.path = null;
    if (from === 'cover' && mode !== 'cover' && !still()) this.roll.forEach((s, i) => { s.v = 0; s.s = 0; s.to = 0; setTimeout(() => { s.to = 1; this.wake(); }, 60 + i * 7); });
    this.aim(); this.lens.set(this.sel, from !== 'read' || still()); this.lotus.set(mode === 'japa' ? 1 : 0, still()); this.glassy = true; this.wake();
  }
  // one more mantra
  drop(count, on = true) {
    if (this.gathering) { this.next = count; return; }
    this.count = count; this.form = 0; this.aim();
    if (on && !still() && count) { const i = count - 1; this.r[i].v = Math.max(this.r[i].v, 0.9); this.r[i].s = 9; this.wob[i].v = 0.22; for (const d of [-2, -1, 1, 2]) if (this.wob[i + d]) this.wob[i + d].v = 0.10 / Math.abs(d); }
    this.wake();
  }
  // in four steps, a line of the mantra each, so that a long japa costs a few frames a mantra and not sixty a second
  forming(p) { p = Math.floor(p * 4) / 4; if (this.gathering || this.mode !== 'japa' || p === this.form) return; this.form = p; if (this.count < this.beads) this.r[this.count].set(0.40 + 0.5 * p, true); this.wake(); }
  // A round is full: the drops run together in the middle of the leaf, as they do on a real one, and a petal opens.
  gather(rounds, then) {
    this.petals(rounds); this.next = 0; if (still() || !this.leaf.ok || document.hidden || this.mode !== 'japa') { then(); return; }
    this.gathering = true;
    this.big.k = 60; this.big.d = 13;
    for (let i = 0; i < N; i++) setTimeout(() => { this.roll[i].to = 0; this.wake(); }, 250 + Math.abs(i - this.beads / 2) * 9);
    setTimeout(() => { this.big.set(0.55); this.numA.set(0); this.wake(); }, 700);
    setTimeout(() => { this.gathering = false; this.big.set(0); this.numA.set(1); this.count = this.next; this.form = 0; this.low.fill(0); this.roll.forEach((s) => { s.v = s.to = 1; s.s = 0; }); this.r.forEach((s) => { s.v = 0; s.s = 0; }); this.aim(); then(); }, 1750);
  }
  petals(n, now) { this.pet.forEach((s, i) => s.set(OPENS.indexOf(i) < n ? 1 : 0, now || still())); this.wake(); }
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
    this.box.forEach(step); this.r.forEach(step); this.wob.forEach(step); this.roll.forEach(step); this.pet.forEach(step);
    [this.lens, this.lensR, this.veil, this.big, this.lotus, this.numMix, this.numA].forEach(step);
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
    const p = this.points(), D = this.leaf.drops, full = this.fullR, n = this.mode === 'read' ? this.total : this.beads; let k = 0;
    const put = (x, y, r, w = 0, c = null, a = 1) => { if (r < 0.3 || k >= 119) return; D.set([x, y, r, w, c ? c[0] : 0, c ? c[1] : 0, c ? c[2] : 0, a], k++ * 8); };
    for (let i = 0; i < Math.min(N, Math.max(n, 1)); i++) { const m = this.roll[i].v, pink = this.mode === 'read' && this.kept[i]; put(p.cx + p.out[i * 2] * m, p.cy + p.out[i * 2 + 1] * m, full * Math.max(0, this.r[i].v), this.wob[i].v, pink ? [0.93, 0.36, 0.58] : null, this.mode === 'japa' && this.low[i] && i < this.count ? 0.72 : 1); }
    if (this.big.v > 0.01) { const c = $('#cover-drop')?.getBoundingClientRect(), s = this.mode === 'cover' && c?.width ? [c.left + c.width / 2, c.top + c.height / 2, c.width / 2] : [p.cx, p.cy, Math.min(this.box[2].v, this.box[3].v) * 0.62]; put(s[0], s[1], s[2] * this.big.v); }
    if (this.lensR.v > 0.01 && this.mode === 'read') { const [x, y] = this.at(this.lens.v, p); put(x, y, Math.max(20, full * 2.3) * this.lensR.v); }
    this.leaf.nDrops = k; this.leaf.veil = Math.max(0, Math.min(1, this.veil.v));
    const lr = Math.min(43, Math.max(27, this.box[2].v * 0.21)); this.leaf.lotusBox = this.lotus.v > 0.01 ? [p.cx, p.cy + p.top + 1, lr * this.lotus.v, 1] : null; this.pet.forEach((s, i) => (this.leaf.petals[i] = Math.max(0, s.v)));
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
  touch() {
    const st = $('#stage'); let on = null;
    const near = (x, y) => { const p = this.points(), n = this.mode === 'read' ? this.total : this.beads; let best = 0, d = 1e9; for (let i = 0; i < n; i++) { const q = Math.hypot(p.cx + p.out[i * 2] - x, p.cy + p.out[i * 2 + 1] - y); if (q < d) { d = q; best = i; } } return [best, d]; };
    st.addEventListener('pointerdown', (e) => { if (e.target.closest('button,a,input,select,.ui')) return; const [i, d] = near(e.clientX, e.clientY); on = { x: e.clientX, y: e.clientY, t: performance.now(), ring: this.mode === 'read' && d < 34, moved: false, id: e.pointerId }; if (on.ring) { st.setPointerCapture(e.pointerId); this.pick(i, false); } });
    st.addEventListener('pointermove', (e) => { if (!on || e.pointerId !== on.id) return; if (Math.hypot(e.clientX - on.x, e.clientY - on.y) > 10) on.moved = true; if (on.ring) this.pick(near(e.clientX, e.clientY)[0], false); });
    const end = (e) => { if (!on || e.pointerId !== on.id) return; const g = on, dx = e.clientX - g.x, dy = e.clientY - g.y, quick = performance.now() - g.t < 700; on = null; if (g.ring) { this.pick(this.sel, true); return; } if (e.type === 'pointercancel') return; if (!g.moved) this.ontap?.(e); else if (quick && Math.max(Math.abs(dx), Math.abs(dy)) > 44) this.onswipe?.(Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'up' : 'down'); };
    st.addEventListener('pointerup', end); st.addEventListener('pointercancel', end);
  }
  pick(i, settled) { i = Math.max(0, Math.min(this.total - 1, i)); const n = i !== this.sel; this.sel = i; this.lens.set(i, still()); this.wake(); if (n || settled) this.onpick?.(i, settled); }
}
