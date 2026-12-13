// Cyclic template follower: counts complete maha-mantras by aligning the live voice with the
// person's own recorded mantras (one-pass DTW with token passing), with a filler state that
// absorbs anything that is not the mantra. Commits a mantra only once every surviving
// hypothesis agrees on it (partial traceback), so the count never goes backwards.

import { DIMS } from './dsp.js';

const INF = 1e30;
const LINES = 4;

// Live feature normaliser: running mean (cepstral mean normalisation) seeded from the profile.
export class Normalizer {
  constructor(profile, tau = 400) {
    this.mean = Float64Array.from(profile.mean);
    this.scale = new Float64Array(DIMS);
    for (let i = 0; i < DIMS; i++) this.scale[i] = profile.weight[i] / profile.std[i];
    this.alpha = 1 / tau;
    this.out = new Float32Array(DIMS);
  }
  apply(f, adapt = true) {
    const m = this.mean, o = this.out;
    for (let i = 0; i < DIMS; i++) {
      if (adapt) m[i] += this.alpha * (f[i] - m[i]);
      o[i] = (f[i] - m[i]) * this.scale[i];
    }
    return o;
  }
}

export function dimWeights(wDelta) {
  const w = new Float32Array(DIMS);
  for (let i = 0; i < DIMS; i++) w[i] = i < DIMS / 2 ? 1 : wDelta;
  return w.map(Math.sqrt);
}

export function frameDist(a, ao, b, bo) {
  let s = 0;
  for (let i = 0; i < DIMS; i++) {
    const d = a[ao + i] - b[bo + i];
    s += d * d;
  }
  return Math.sqrt(s / DIMS);
}

export function decoderConfig(profile, sensitivity = 'normal') {
  const b = profile.base;
  const sens = { lenient: 1.18, normal: 1.0, strict: 0.86 }[sensitivity] ?? 1;
  const cfg = {
    theta: b * profile.thetaMul * sens,
    pStay: 0.12 * b,
    pSkip: 0.25 * b,
    pSkip2: 0.7 * b,
    pEnter: 1.0 * b,
    pAbandon: 12 * b,
    pEdge: 0.3 * b,
    slowRatio: 1.7,
    slowSlack: 25,
    pSlow: 0.6 * b,
    beam: 30 * b,
    flushMargin: 4 * b,
    fastRatio: 0.6, // a whole mantra in fewer frames than this share of the template is suspicious
    pFast: 0.5 * b,
    pRed: 0.3 * b, // per-frame cost of the "loud parts only" templates in a quiet room
    redSnrLo: 18,
    redSnrHi: 28,
    minSylRatio: 0.55, // drop "mantras" with far too few syllables (e.g. half a mantra)
  };
  // test/advanced overrides, in units of the profile's base cost (ratios and dB as-is)
  for (const [k, v] of Object.entries(profile.tune || {})) {
    cfg[k] = /^p|beam|theta|flushMargin/.test(k) ? v * b : v;
  }
  return cfg;
}

export class MantraDecoder {
  constructor(profile, cfg) {
    this.cfg = cfg;
    const T = profile.templates;
    this.K = T.length;
    this.off = [];
    this.len = [];
    let S = 0;
    for (const t of T) {
      this.off.push(S);
      this.len.push(t.M);
      S += t.M;
    }
    this.S = S;
    this.tm = new Float32Array(S * DIMS);
    this.line = new Uint8Array(S);
    this.pos = new Float32Array(S);
    this.kOf = new Uint16Array(S);
    this.red = new Uint8Array(S);
    this.redPen = 0;
    this.clsOf = T.map((t) => (t.kind === 'pt' ? 'pt' : 'mm'));
    T.forEach((t, k) => {
      this.tm.set(t.data, this.off[k] * DIMS);
      const [b1, b2, b3] = t.lines;
      for (let j = 0; j < t.M; j++) {
        const s = this.off[k] + j;
        this.line[s] = j < b1 ? 0 : j < b2 ? 1 : j < b3 ? 2 : 3;
        this.pos[s] = (j + 1) / t.M;
        this.kOf[s] = k;
        this.red[s] = t.reduced ? 1 : 0;
      }
    });
    this.edge = this.len.map((M) => Math.max(2, Math.min(M - 1, Math.round(0.06 * M))));
    const N = S + 2; // + E (end of mantra) + F (filler)
    this.E = S;
    this.F = S + 1;
    const mk = () => ({
      cost: new Float64Array(N),
      node: new Array(N).fill(null),
      st: new Float64Array(N),
      cs: new Float64Array(N),
      nf: new Int32Array(N),
      lv: new Float64Array(N),
      lc: new Float64Array(N * LINES),
      ln: new Int32Array(N * LINES),
      pk: new Int32Array(N), // count of frames in "skip" moves (rushing)
      tk: new Int16Array(N), // template index
    });
    this.A = mk();
    this.B = mk();
    this.reset();
  }

  reset() {
    this.root = { parent: null, count: 0, rec: null };
    this.committed = this.root;
    const P = this.A;
    P.cost.fill(INF);
    P.node.fill(null);
    P.cost[this.F] = 0;
    P.node[this.F] = this.root;
    this.eNode = null;
    this.tEndE = 0;
    this.lastT = 0;
    this.frames = 0;
    this.stamp = 1;
    this.bestState = -1;
  }

  _startToken(N, s, node, t, d, lvl) {
    N.node[s] = node;
    N.st[s] = t;
    N.cs[s] = d;
    N.nf[s] = 1;
    N.lv[s] = lvl;
    N.pk[s] = 0;
    N.tk[s] = s < this.S ? this.kOf[s] : -1;
    const o = s * LINES;
    for (let i = 0; i < LINES; i++) { N.lc[o + i] = 0; N.ln[o + i] = 0; }
    if (s < this.S) {
      N.lc[o + this.line[s]] = d;
      N.ln[o + this.line[s]] = 1;
    }
  }

  _copyToken(N, d, P, s) {
    N.node[d] = P.node[s];
    N.st[d] = P.st[s];
    N.cs[d] = P.cs[s];
    N.nf[d] = P.nf[s];
    N.lv[d] = P.lv[s];
    N.pk[d] = P.pk[s];
    N.tk[d] = P.tk[s];
    const od = d * LINES, os = s * LINES;
    for (let i = 0; i < LINES; i++) { N.lc[od + i] = P.lc[os + i]; N.ln[od + i] = P.ln[os + i]; }
  }

  // Materialise the completed mantra held in E (previous arrays) as a history node.
  _nodeFromE(P) {
    if (this.eNode) return this.eNode;
    const E = this.E;
    const parent = P.node[E];
    const o = E * LINES;
    const lines = [];
    for (let i = 0; i < LINES; i++) lines.push(P.ln[o + i] ? P.lc[o + i] / P.ln[o + i] : null);
    const nf = P.nf[E];
    this.eNode = {
      parent,
      count: parent.count + 1,
      rec: {
        start: P.st[E],
        end: this.tEndE,
        voicedFrames: nf,
        cost: P.cs[E] / nf,
        level: P.lv[E] / nf,
        lines,
        rush: P.pk[E] / nf,
        k: P.tk[E],
        cls: this.clsOf[P.tk[E]] || 'mm',
      },
    };
    return this.eNode;
  }

  // One voiced frame. x: normalised features, t: seconds, lvl: energy dB.
  step(x, t, lvl) {
    const c = this.cfg, P = this.A, N = this.B;
    const S = this.S, E = this.E, F = this.F, tm = this.tm;
    const Pc = P.cost, Nc = N.cost;
    const Ep = Pc[E], Fp = Pc[F];
    this.eNode = null;

    let minD = INF, minS = -1;
    for (let s = 0; s < S; s++) if (Pc[s] < minD) { minD = Pc[s]; minS = s; }

    for (let k = 0; k < this.K; k++) {
      const o = this.off[k], M = this.len[k];
      for (let j = 0; j < M; j++) {
        const s = o + j;
        // pace limit: a path far behind this template's own pace pays per frame (stops two
        // mantras being stretched over one template)
        const allow = (j + 1) * c.slowRatio + c.slowSlack;
        let b = Pc[s] + c.pStay + (P.nf[s] >= allow ? c.pSlow : 0), src = s, skip = 0;
        if (j >= 1) { const v = Pc[s - 1] + (P.nf[s - 1] >= allow ? c.pSlow : 0); if (v < b) { b = v; src = s - 1; } }
        if (j >= 2) { const v = Pc[s - 2] + c.pSkip + (P.nf[s - 2] >= allow ? c.pSlow : 0); if (v < b) { b = v; src = s - 2; skip = 1; } }
        if (j >= 3) { const v = Pc[s - 3] + c.pSkip2 + (P.nf[s - 3] >= allow ? c.pSlow : 0); if (v < b) { b = v; src = s - 3; skip = 2; } }
        if (j < this.edge[k]) {
          // enter a mantra (allowing its very first sound to be clipped)
          const pe = j * c.pEdge;
          const v = Ep + pe; if (v < b) { b = v; src = E; }
          const w = Fp + c.pEnter + pe; if (w < b) { b = w; src = F; }
        }
        if (b >= INF / 2) { Nc[s] = INF; N.node[s] = null; continue; }
        const d = frameDist(x, 0, tm, s * DIMS);
        Nc[s] = b + d + (this.red[s] ? this.redPen : 0);
        if (src === E) this._startToken(N, s, this._nodeFromE(P), t, d, lvl);
        else if (src === F) this._startToken(N, s, P.node[F], t, d, lvl);
        else {
          this._copyToken(N, s, P, src);
          N.cs[s] += d;
          N.nf[s] += 1;
          N.lv[s] += lvl;
          N.pk[s] += skip;
          const li = s * LINES + this.line[s];
          N.lc[li] += d;
          N.ln[li] += 1;
        }
      }
    }

    // filler: anything that is not the mantra
    {
      let b = Fp, from = 0;
      if (Ep < b) { b = Ep; from = 1; }
      if (minS >= 0 && minD + c.pAbandon < b) { b = minD + c.pAbandon; from = 2; }
      if (b >= INF / 2) { Nc[F] = INF; N.node[F] = null; }
      else {
        Nc[F] = b + c.theta;
        N.node[F] = from === 0 ? P.node[F] : from === 1 ? this._nodeFromE(P) : P.node[minS];
      }
    }

    // end of mantra (used by the next frame)
    {
      let b = INF, src = -1;
      for (let k = 0; k < this.K; k++) {
        // finish a mantra (allowing its last sound to be cut short)
        const e = this.off[k] + this.len[k] - 1;
        const minF = c.fastRatio * this.len[k];
        for (let r = 0; r < this.edge[k]; r++) {
          const nf = N.nf[e - r];
          const v = Nc[e - r] + r * c.pEdge + (nf < minF ? c.pFast * (minF - nf) : 0);
          if (v < b) { b = v; src = e - r; }
        }
      }
      Nc[E] = b;
      if (src >= 0) this._copyToken(N, E, N, src);
      else N.node[E] = null;
      this.tEndE = t;
    }

    // normalise + beam prune
    let best = Math.min(Nc[F], Nc[E]), bestS = -1;
    for (let s = 0; s < S; s++) if (Nc[s] < best) { best = Nc[s]; bestS = s; }
    const lim = c.beam;
    for (let s = 0; s < S + 2; s++) {
      if (Nc[s] >= INF / 2) continue;
      const v = Nc[s] - best;
      if (v > lim) { Nc[s] = INF; N.node[s] = null; }
      else Nc[s] = v;
    }
    this.bestState = bestS;
    this.A = N;
    this.B = P;
    this.lastT = t;
    this.frames++;
    return this._commit();
  }

  // Where the best hypothesis currently is: {inMantra, pos 0..1, line 0..3}
  progress() {
    const s = this.bestState;
    if (s < 0) return { inMantra: false, pos: 0, line: -1 };
    return { inMantra: true, pos: this.pos[s], line: this.line[s], cls: this.clsOf[this.kOf[s]] };
  }

  _commit(force = false) {
    const P = this.A;
    const stamp = ++this.stamp;
    let lca = null;
    if (force) {
      let best = INF, bi = -1;
      for (let s = 0; s < this.S + 2; s++) if (P.cost[s] < best && P.node[s]) { best = P.cost[s]; bi = s; }
      lca = bi >= 0 ? P.node[bi] : null;
    } else {
      for (let s = 0; s < this.S + 2; s++) {
        if (P.cost[s] >= INF / 2) continue;
        const n = P.node[s];
        if (!n || n._m === stamp) continue;
        n._m = stamp;
        lca = lca ? lcaOf(lca, n) : n;
        if (!lca) break;
      }
    }
    if (!lca || lca.count <= this.committed.count) return null;
    const out = [];
    for (let n = lca; n && n !== this.committed && n.count > this.committed.count; n = n.parent) out.push(n.rec);
    out.reverse();
    this.committed = lca;
    lca.parent = null; // let older history be garbage-collected
    return out;
  }

  // Called after a pause in the voice. If the best explanation is "a mantra just finished",
  // count it now instead of waiting for the next voiced frame.
  flush() {
    const P = this.A, c = this.cfg;
    const Ec = P.cost[this.E];
    if (Ec >= INF / 2 || P.node[this.E] === null) return null;
    let best = P.cost[this.F];
    for (let s = 0; s < this.S; s++) if (P.cost[s] < best) best = P.cost[s];
    if (Ec > best + c.flushMargin) return null;
    const nf = P.nf[this.E];
    if (P.cs[this.E] / nf > c.theta) return null;
    this.eNode = null;
    const node = this._nodeFromE(P);
    this._collapseTo(node);
    return this._commit();
  }

  // End of session: count a mantra that is almost complete (>= 85 % through) and clear enough.
  finish() {
    const P = this.A, c = this.cfg;
    let best = INF, bs = -1;
    for (let s = 0; s < this.S; s++) if (P.cost[s] < best) { best = P.cost[s]; bs = s; }
    const recs = this.flush() || [];
    if (recs.length) return recs;
    if (bs >= 0 && this.pos[bs] >= 0.85 && P.cost[bs] <= P.cost[this.F] + c.flushMargin && P.cs[bs] / P.nf[bs] <= c.theta) {
      const o = bs * LINES, lines = [];
      for (let i = 0; i < LINES; i++) lines.push(P.ln[o + i] ? P.lc[o + i] / P.ln[o + i] : null);
      const parent = P.node[bs];
      const node = {
        parent,
        count: parent.count + 1,
        rec: { start: P.st[bs], end: this.lastT, voicedFrames: P.nf[bs], cost: P.cs[bs] / P.nf[bs], level: P.lv[bs] / P.nf[bs], lines, rush: P.pk[bs] / P.nf[bs], k: this.kOf[bs], cls: this.clsOf[this.kOf[bs]] },
      };
      this._collapseTo(node);
      return this._commit() || [];
    }
    const out = this._commit(true) || [];
    this._collapseTo(this.committed);
    return out;
  }

  _collapseTo(node) {
    const P = this.A;
    P.cost.fill(INF);
    P.node.fill(null);
    P.cost[this.F] = 0;
    P.node[this.F] = node;
    this.bestState = -1;
  }
}

function lcaOf(a, b) {
  while (a && b && a.count > b.count) a = a.parent;
  while (a && b && b.count > a.count) b = b.parent;
  while (a && b && a !== b) { a = a.parent; b = b.parent; }
  return a && b ? a : null;
}
