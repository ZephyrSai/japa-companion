// The listener's small neural network: 3 causal convolutions + 2 GRU layers. It hears 40 bands of
// sound, each seen two ways (sound.js), 100 times a second and says, 50 times a second, which word it hears: nothing, Hare, Krishna,
// Rama, other speech, or a word of the Pañca-tattva mantra.
//
// One file holds both uses: running (Net.step, one frame at a time, in the audio thread) and learning
// a person's voice (Learner, in a worker). Weights are stored input-major: W[in][out].

export const BANDS = 40, IN = 80, C = 96, H = 128, OUT = 6;
// [name, rows (inputs), columns (outputs)]
export const SHAPE = [
  ['w1', 5 * IN, C], ['b1', 1, C], ['w2', 5 * C, C], ['b2', 1, C], ['w3', 3 * C, C], ['b3', 1, C],
  ['x1', C, 3 * H], ['h1', H, 3 * H], ['bx1', 1, 3 * H], ['bh1', 1, 3 * H],
  ['x2', H, 3 * H], ['h2', H, 3 * H], ['bx2', 1, 3 * H], ['bh2', 1, 3 * H], ['wo', H, 8], ['bo', 1, 8],
];
export const SIZE = SHAPE.reduce((n, [, r, c]) => n + r * c, 0);
const OFF = {};
{ let o = 0; for (const [k, r, c] of SHAPE) { OFF[k] = o; o += r * c; } }

const sig = (x) => 1 / (1 + Math.exp(-x));

// y[0..n) += x[0..k) * W[k x n]
function vecmat(x, xo, k, W, wo, n, y) {
  for (let p = 0; p < k; p += 4) {
    const a = x[xo + p], b = x[xo + p + 1], c = x[xo + p + 2], d = x[xo + p + 3];
    if (a === 0 && b === 0 && c === 0 && d === 0) continue;
    const r = wo + p * n, r1 = r + n, r2 = r1 + n, r3 = r2 + n;
    for (let j = 0; j < n; j++) y[j] += a * W[r + j] + b * W[r1 + j] + c * W[r2 + j] + d * W[r3 + j];
  }
}

// Streaming use: push one frame (100/s); every second frame returns 6 log-probabilities.
export class Net {
  constructor(weights) {
    this.w = weights;
    this.reset();
  }
  reset() {
    this.i1 = new Float32Array(5 * IN);
    this.i2 = new Float32Array(5 * C);
    this.i3 = new Float32Array(3 * C);
    this.s1 = new Float32Array(H);
    this.s2 = new Float32Array(H);
    this.y = new Float32Array(C);
    this.gx = new Float32Array(3 * H);
    this.gh = new Float32Array(3 * H);
    this.o = new Float32Array(8);
    this.out = new Float32Array(OUT);
    this.t = 0;
  }
  _conv(buf, k, dim, w, b) {
    const y = this.y, W = this.w;
    y.set(W.subarray(OFF[b], OFF[b] + C));
    vecmat(buf, 0, k * dim, W, OFF[w], C, y);
    for (let i = 0; i < C; i++) if (y[i] < 0) y[i] = 0;
    return y;
  }
  _gru(x, n, s, l) {
    const W = this.w, gx = this.gx, gh = this.gh;
    gx.set(W.subarray(OFF['bx' + l], OFF['bx' + l] + 3 * H));
    gh.set(W.subarray(OFF['bh' + l], OFF['bh' + l] + 3 * H));
    vecmat(x, 0, n, W, OFF['x' + l], 3 * H, gx);
    vecmat(s, 0, H, W, OFF['h' + l], 3 * H, gh);
    for (let i = 0; i < H; i++) {
      const r = sig(gx[i] + gh[i]), z = sig(gx[H + i] + gh[H + i]);
      s[i] = z * s[i] + (1 - z) * Math.tanh(gx[2 * H + i] + r * gh[2 * H + i]);
    }
    return s;
  }
  step(frame) {
    this.i1.copyWithin(0, IN);
    this.i1.set(frame, 4 * IN);
    const a = this._conv(this.i1, 5, IN, 'w1', 'b1');
    this.i2.copyWithin(0, C);
    this.i2.set(a, 4 * C);
    if (this.t++ % 2) return null;
    const b = this._conv(this.i2, 5, C, 'w2', 'b2');
    this.i3.copyWithin(0, C);
    this.i3.set(b, 2 * C);
    const c = this._conv(this.i3, 3, C, 'w3', 'b3');
    const h = this._gru(this._gru(c, C, this.s1, 1), H, this.s2, 2);
    const o = this.o;
    o.set(this.w.subarray(OFF.bo, OFF.bo + 8));
    vecmat(h, 0, H, this.w, OFF.wo, 8, o);
    return logSoftmax(o, 0, this.out);
  }
}

function logSoftmax(o, at, out) {
  let m = -Infinity, s = 0;
  for (let i = 0; i < OUT; i++) if (o[at + i] > m) m = o[at + i];
  for (let i = 0; i < OUT; i++) s += Math.exp(o[at + i] - m);
  s = m + Math.log(s);
  for (let i = 0; i < OUT; i++) out[i] = o[at + i] - s;
  return out;
}

// C[m x n] += A[m x k] * B[k x n], k and n multiples of 4 (294 bytes of WebAssembly, 4 numbers at a time).
const GEMM = 'AGFzbQEAAAABCgFgBn9/f39/fwACCAEBZQFtAgABAwIBAAcIAQRnZW1tAAAK9wEB9AECCX8EeyAAIQogAiELIAVBBGwhDUEAIQYDQCABIQlBACEHA0AgCv0JAgAhDyAK/QkCBCEQIAr9CQIIIREgCv0JAgwhEkEAIQgDQCALIAhqIg4gDv0AAgAgCSAIav0AAgAgD/3mAf3kASAJIA1qIAhq/QACACAQ/eYB/eQBIAkgDUECbGogCGr9AAIAIBH95gH95AEgCSANQQNsaiAIav0AAgAgEv3mAf3kAf0LAgAgCEEQaiEIIAggDUkNAAsgCkEQaiEKIAkgDUEEbGohCSAHQQRqIQcgByAESQ0ACyALIA1qIQsgBkEBaiEGIAYgA0kNAAsL';
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// Learning: exact gradients of the CTC loss through the whole network, Adam, running average of the weights.
export class Learner {
  constructor(weights, T = 600) {
    this.T = T; // longest item, in 100/s frames
    const N = T / 2, floats = 7 * SIZE + T * (5 * IN + 3 * C) + N * (5 * C + 3 * C + 6 * C + 24 * H + 40) + 5 * IN * T + 5 * C * N + 40000;
    this.mem = new WebAssembly.Memory({ initial: Math.ceil((floats * 4) / 65536) + 2 });
    this.f = new Float32Array(this.mem.buffer);
    this.gemm = new WebAssembly.Instance(new WebAssembly.Module(b64(GEMM)), { e: { m: this.mem } }).exports.gemm;
    this.top = 0;
    this.W = this._a(SIZE); this.WT = this._a(SIZE); this.G = this._a(SIZE); this.M = this._a(SIZE); this.V = this._a(SIZE); this.E = this._a(SIZE);
    this.f.set(weights, this.W);
    this.f.set(weights, this.E);
    this.b = {};
    const buf = (k, n) => (this.b[k] = this._a(n));
    buf('X1', T * 5 * IN); buf('Y1', T * C); buf('D1', T * C); buf('X2', N * 5 * C); buf('Y2', N * C); buf('D2', N * C); buf('X3', N * 3 * C); buf('Y3', N * C); buf('D3', N * C);
    for (const l of [1, 2]) { buf('gx' + l, N * 3 * H); buf('gh' + l, N * 3 * H); buf('dx' + l, N * 3 * H); buf('dh' + l, N * 3 * H); buf('s' + l, (N + 1) * H); buf('up' + l, N * H); }
    buf('O', N * 8); buf('DO', N * 8); buf('BX', N * Math.max(5 * C, H)); buf('AT', Math.max(5 * IN * T, 5 * C * N)); buf('tmp', 3 * H + 8);
    this.steps = 0;
    this._transpose();
  }
  _a(n) { const o = this.top; this.top += (n + 3) & ~3; if (this.top > this.f.length) throw new Error('learner memory'); return o; }
  _transpose() {
    const f = this.f;
    for (const [k, r, c] of SHAPE) {
      if (r === 1) continue;
      const a = this.W + OFF[k], b = this.WT + OFF[k];
      for (let i = 0; i < r; i++) for (let j = 0; j < c; j++) f[b + j * r + i] = f[a + i * c + j];
    }
  }
  _mm(A, B, Cc, m, k, n) { this.gemm(A * 4, B * 4, Cc * 4, m, k, n); }
  // gradient of a weight matrix: X' * D
  _grad(X, D, t, k, n, G) {
    const f = this.f, AT = this.b.AT, t4 = (t + 3) & ~3;
    for (let i = 0; i < k; i++) { for (let q = 0; q < t; q++) f[AT + i * t4 + q] = f[X + q * k + i]; for (let q = t; q < t4; q++) f[AT + i * t4 + q] = 0; }
    this._mm(AT, D, G, k, t4, n);
  }
  _bias(D, t, n, G) { const f = this.f; for (let q = 0; q < t; q++) for (let j = 0; j < n; j++) f[G + j] += f[D + q * n + j]; }
  _tile(at, t, n, bias) { const f = this.f; for (let q = 0; q < t; q++) f.copyWithin(at + q * n, bias, bias + n); }

  // frames: Float32Array(T x IN) from sound.js. Returns log-probabilities N x 6.
  forward(frames) {
    const f = this.f, b = this.b, W = this.W, T = frames.length / IN, N = (this.n = Math.ceil(T / 2));
    this.t = T;
    for (let t = 0; t < T; t++) for (let k = 0; k < 5; k++) { const s = t - 4 + k, o = b.X1 + (t * 5 + k) * IN; if (s < 0) f.fill(0, o, o + IN); else for (let i = 0; i < IN; i++) f[o + i] = frames[s * IN + i]; }
    const conv = (X, Y, t, k, w, bb) => { this._tile(Y, t, C, W + OFF[bb]); this._mm(X, W + OFF[w], Y, t, k, C); for (let i = Y, e = Y + t * C; i < e; i++) if (f[i] < 0) f[i] = 0; };
    conv(b.X1, b.Y1, T, 5 * IN, 'w1', 'b1');
    for (let t = 0; t < N; t++) for (let k = 0; k < 5; k++) { const s = 2 * t - 4 + k, o = b.X2 + (t * 5 + k) * C; if (s < 0) f.fill(0, o, o + C); else f.copyWithin(o, b.Y1 + s * C, b.Y1 + s * C + C); }
    conv(b.X2, b.Y2, N, 5 * C, 'w2', 'b2');
    for (let t = 0; t < N; t++) for (let k = 0; k < 3; k++) { const s = t - 2 + k, o = b.X3 + (t * 3 + k) * C; if (s < 0) f.fill(0, o, o + C); else f.copyWithin(o, b.Y2 + s * C, b.Y2 + s * C + C); }
    conv(b.X3, b.Y3, N, 3 * C, 'w3', 'b3');
    for (const l of [1, 2]) {
      const X = l === 1 ? b.Y3 : b.s1 + H, k = l === 1 ? C : H, gx = b['gx' + l], gh = b['gh' + l], s = b['s' + l];
      this._tile(gx, N, 3 * H, W + OFF['bx' + l]);
      this._mm(X, W + OFF['x' + l], gx, N, k, 3 * H);
      this._tile(gh, N, 3 * H, W + OFF['bh' + l]);
      f.fill(0, s, s + H);
      for (let t = 0; t < N; t++) {
        const p = s + t * H, g = gx + t * 3 * H, h = gh + t * 3 * H;
        this._mm(p, W + OFF['h' + l], h, 1, H, 3 * H);
        for (let i = 0; i < H; i++) {
          const r = sig(f[g + i] + f[h + i]), z = sig(f[g + H + i] + f[h + H + i]);
          f[p + H + i] = z * f[p + i] + (1 - z) * Math.tanh(f[g + 2 * H + i] + r * f[h + 2 * H + i]);
        }
      }
    }
    this._tile(b.O, N, 8, W + OFF.bo);
    this._mm(b.s2 + H, W + OFF.wo, b.O, N, H, 8);
    const lp = new Float32Array(N * OUT);
    for (let t = 0; t < N; t++) logSoftmax(f, b.O + t * 8, lp.subarray(t * OUT, t * OUT + OUT));
    return lp;
  }

  // Adds this item's gradient; scale = 1 / (items per step). Returns the loss.
  item(frames, labels, scale) {
    const lp = this.forward(frames), f = this.f, b = this.b, N = this.n, T = this.t, G = this.G;
    const g = scale / Math.max(8, labels.length), { loss, occ } = ctc(lp, labels, N);
    if (!isFinite(loss)) return 0; // too many words for this stretch: nothing to learn
    for (let t = 0; t < N; t++) for (let i = 0; i < 8; i++) f[b.DO + t * 8 + i] = i < OUT ? g * (Math.exp(lp[t * OUT + i]) - occ[t * OUT + i]) : 0;
    this._grad(b.s2 + H, b.DO, N, H, 8, G + OFF.wo);
    this._bias(b.DO, N, 8, G + OFF.bo);
    f.fill(0, b.up2, b.up2 + N * H);
    this._mm(b.DO, this.WT + OFF.wo, b.up2, N, 8, H);
    for (const l of [2, 1]) {
      const k = l === 1 ? C : H, X = l === 1 ? b.Y3 : b.s1 + H, gx = b['gx' + l], gh = b['gh' + l], s = b['s' + l], dx = b['dx' + l], dh = b['dh' + l], up = b['up' + l];
      for (let t = N - 1; t >= 0; t--) {
        const p = s + t * H, a = gx + t * 3 * H, h = gh + t * 3 * H, x = dx + t * 3 * H, y = dh + t * 3 * H, u = up + t * H;
        for (let i = 0; i < H; i++) {
          const r = sig(f[a + i] + f[h + i]), z = sig(f[a + H + i] + f[h + H + i]), hc = f[h + 2 * H + i], n = Math.tanh(f[a + 2 * H + i] + r * hc), d = f[u + i];
          const dn = d * (1 - z) * (1 - n * n), dz = d * (f[p + i] - n) * z * (1 - z), dr = dn * hc * r * (1 - r);
          f[x + i] = f[y + i] = dr; f[x + H + i] = f[y + H + i] = dz; f[x + 2 * H + i] = dn; f[y + 2 * H + i] = dn * r;
          if (t) f[u - H + i] += d * z;
        }
        if (t) this._mm(y, this.WT + OFF['h' + l], u - H, 1, 3 * H, H);
      }
      this._grad(X, dx, N, k, 3 * H, G + OFF['x' + l]);
      this._grad(s, dh, N, H, 3 * H, G + OFF['h' + l]);
      this._bias(dx, N, 3 * H, G + OFF['bx' + l]);
      this._bias(dh, N, 3 * H, G + OFF['bh' + l]);
      const to = l === 2 ? b.up1 : b.D3;
      f.fill(0, to, to + N * k);
      this._mm(dx, this.WT + OFF['x' + l], to, N, 3 * H, k);
    }
    const back = (Y, D, t, k, X, w, bb, spread) => {
      for (let i = 0, e = t * C; i < e; i++) if (f[Y + i] <= 0) f[D + i] = 0;
      this._grad(X, D, t, k, C, G + OFF[w]);
      this._bias(D, t, C, G + OFF[bb]);
      if (!spread) return;
      f.fill(0, b.BX, b.BX + t * k);
      this._mm(D, this.WT + OFF[w], b.BX, t, C, k);
      spread(b.BX);
    };
    const spread = (to, n, taps, at) => (B) => { f.fill(0, to, to + n * C); for (let t = 0; t < N; t++) for (let k = 0; k < taps; k++) { const s = at(t, k); if (s >= 0) for (let i = 0; i < C; i++) f[to + s * C + i] += f[B + (t * taps + k) * C + i]; } };
    back(b.Y3, b.D3, N, 3 * C, b.X3, 'w3', 'b3', spread(b.D2, N, 3, (t, k) => t - 2 + k));
    back(b.Y2, b.D2, N, 5 * C, b.X2, 'w2', 'b2', spread(b.D1, T, 5, (t, k) => 2 * t - 4 + k));
    back(b.Y1, b.D1, T, 5 * IN, b.X1, 'w1', 'b1', null);
    return loss / Math.max(8, labels.length);
  }

  step(lr, ema = 0.97, clip = 1) {
    const f = this.f, { W, G, M, V, E } = this;
    let q = 0;
    for (let i = 0; i < SIZE; i++) q += f[G + i] * f[G + i];
    const c = Math.min(1, clip / (Math.sqrt(q) + 1e-6)), t = ++this.steps, m1 = 1 - 0.9 ** t, m2 = 1 - 0.999 ** t;
    for (let i = 0; i < SIZE; i++) {
      const g = f[G + i] * c;
      f[M + i] = 0.9 * f[M + i] + 0.1 * g;
      f[V + i] = 0.999 * f[V + i] + 0.001 * g * g;
      f[W + i] -= (lr * (f[M + i] / m1)) / (Math.sqrt(f[V + i] / m2) + 1e-8);
      f[E + i] = ema * f[E + i] + (1 - ema) * f[W + i];
      f[G + i] = 0;
    }
    this._transpose();
  }
  weights(average = true) { const o = average ? this.E : this.W; return this.f.slice(o, o + SIZE); }
}

const add = (a, b) => (a > b ? a + Math.log1p(Math.exp(b - a)) : b === -Infinity ? a : b + Math.log1p(Math.exp(a - b)));

// Connectionist temporal classification: how likely is this word sequence, wherever the words fall in time?
export function ctc(lp, labels, N) {
  const S = 2 * labels.length + 1, L = (s) => (s & 1 ? labels[s >> 1] : 0), A = new Float64Array(N * S).fill(-Infinity), B = new Float64Array(N * S).fill(-Infinity);
  A[0] = lp[0];
  if (S > 1) A[1] = lp[L(1)];
  for (let t = 1; t < N; t++) for (let s = Math.max(0, S - 2 * (N - t)); s < Math.min(S, 2 * t + 2); s++) {
    let v = A[(t - 1) * S + s];
    if (s > 0) v = add(v, A[(t - 1) * S + s - 1]);
    if (s > 1 && s & 1 && L(s) !== L(s - 2)) v = add(v, A[(t - 1) * S + s - 2]);
    A[t * S + s] = v + lp[t * OUT + L(s)];
  }
  const e = (N - 1) * S;
  B[e + S - 1] = 0;
  if (S > 1) B[e + S - 2] = 0;
  for (let t = N - 2; t >= 0; t--) for (let s = 0; s < S; s++) {
    const n = (t + 1) * S, o = (t + 1) * OUT;
    let v = B[n + s] + lp[o + L(s)];
    if (s + 1 < S) v = add(v, B[n + s + 1] + lp[o + L(s + 1)]);
    if (s + 2 < S && s & 1 && L(s) !== L(s + 2)) v = add(v, B[n + s + 2] + lp[o + L(s + 2)]);
    B[t * S + s] = v;
  }
  const z = S > 1 ? add(A[e + S - 1], A[e + S - 2]) : A[e], occ = new Float64Array(N * OUT);
  if (isFinite(z)) for (let t = 0; t < N; t++) for (let s = 0; s < S; s++) { const v = A[t * S + s] + B[t * S + s]; if (v > -Infinity) occ[t * OUT + L(s)] += Math.exp(v - z); }
  return { loss: -z, occ };
}
