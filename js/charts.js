// Tiny SVG charts: bars, lines, calendar heatmap, goal ring. Each has a hover/tap tooltip and a table view.
const NS = 'http://www.w3.org/2000/svg';
const W = 340;

function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}

function niceMax(v) {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  // only maxima whose midline is a whole number
  for (const m of p >= 10 ? [1, 2, 3, 4, 5, 6, 8, 10] : [2, 4, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

function frame(container, title, rowsForTable, columns) {
  container.textContent = '';
  container.classList.add('chart');
  const tip = document.createElement('div');
  tip.className = 'tip';
  container.appendChild(tip);
  const svg = el('svg', { role: 'img', 'aria-label': title });
  container.appendChild(svg);
  if (rowsForTable && rowsForTable.length) {
    const btn = document.createElement('button');
    btn.className = 'table-toggle';
    btn.textContent = 'Show as table';
    const table = document.createElement('table');
    table.className = 'data hidden';
    const thead = table.createTHead().insertRow();
    for (const c of columns) { const th = document.createElement('th'); th.textContent = c; thead.appendChild(th); }
    const tb = table.createTBody();
    for (const r of rowsForTable) { const tr = tb.insertRow(); for (const v of r) tr.insertCell().textContent = v; }
    btn.onclick = () => { table.classList.toggle('hidden'); btn.textContent = table.classList.contains('hidden') ? 'Show as table' : 'Hide table'; };
    container.append(btn, table);
  }
  return { svg, tip };
}

function showTip(container, tip, x, y, lines) {
  tip.textContent = '';
  lines.forEach((ln, i) => {
    const d = document.createElement(i === 0 ? 'b' : 'div');
    d.textContent = ln;
    tip.appendChild(d);
    if (i === 0) tip.appendChild(document.createElement('br'));
  });
  tip.style.display = 'block';
  const cw = container.clientWidth, tw = tip.offsetWidth;
  let left = x - tw / 2;
  left = Math.max(0, Math.min(cw - tw, left));
  tip.style.left = left + 'px';
  tip.style.top = Math.max(0, y - tip.offsetHeight - 10) + 'px';
}

function bindHover(container, svg, tip, hitW, n, idxAt, onIdx) {
  const move = (ev) => {
    const r = svg.getBoundingClientRect();
    const sx = ((ev.clientX - r.left) / r.width) * W;
    const i = idxAt(sx);
    if (i < 0 || i >= n) return hide();
    onIdx(i, (ev.clientX - container.getBoundingClientRect().left), r);
  };
  const hide = () => { tip.style.display = 'none'; onIdx(-1); };
  svg.addEventListener('pointermove', move);
  svg.addEventListener('pointerdown', move);
  svg.addEventListener('pointerleave', hide);
}

// rows: [{label, value, tip: [..lines], muted}] ; opts: {height, ref: {value, label}, fmt, color, xEvery}
export function barChart(container, rows, opts = {}) {
  const H = opts.height || 170, padL = 30, padR = 8, padT = 14, padB = 22;
  const color = opts.color || 'var(--series-1)';
  const { svg, tip } = frame(container, opts.title || 'Bar chart', opts.table ? rows.map((r) => [r.label, opts.fmt ? opts.fmt(r.value) : r.value ?? '—']) : null, opts.columns || ['', '']);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const max = opts.max || niceMax(Math.max(opts.ref ? opts.ref.value : 0, ...rows.map((r) => r.value || 0)) * 1.05);
  const pw = W - padL - padR, ph = H - padT - padB;
  const y = (v) => padT + ph - (v / max) * ph;
  const g = el('g', { class: 'grid' }, svg);
  for (const t of [0, max / 2, max]) {
    el('line', { x1: padL, x2: W - padR, y1: y(t), y2: y(t) }, g);
    const tx = el('text', { x: padL - 6, y: y(t) + 4, 'text-anchor': 'end' }, svg);
    tx.textContent = opts.fmtAxis ? opts.fmtAxis(t) : Math.round(t);
  }
  const n = rows.length, band = pw / Math.max(1, n);
  const bw = Math.min(24, Math.max(2, band - 2));
  const bars = [];
  rows.forEach((r, i) => {
    const cx = padL + band * i + band / 2;
    if (r.value > 0) {
      const top = y(r.value), h = padT + ph - top;
      const rad = Math.min(4, bw / 2, h);
      const x0 = cx - bw / 2;
      // rounded data-end, square at baseline
      const d = `M${x0},${padT + ph}V${top + rad}Q${x0},${top} ${x0 + rad},${top}H${x0 + bw - rad}Q${x0 + bw},${top} ${x0 + bw},${top + rad}V${padT + ph}Z`;
      bars.push(el('path', { d, fill: r.color || color, opacity: r.muted ? 0.45 : 1 }, svg));
    } else bars.push(null);
    const every = opts.xEvery || Math.ceil(n / 8);
    // regular ticks, plus the last bar; drop a regular tick that would crowd the last one
    if ((i % every === 0 && (i === n - 1 || n - 1 - i >= Math.max(2, every / 2))) || i === n - 1) {
      const t = el('text', { x: cx, y: H - 6, 'text-anchor': 'middle' }, svg);
      t.textContent = r.label;
    }
  });
  if (opts.ref) {
    el('line', { class: 'ref', x1: padL, x2: W - padR, y1: y(opts.ref.value), y2: y(opts.ref.value) }, svg);
    const t = el('text', { x: W - padR, y: y(opts.ref.value) - 4, 'text-anchor': 'end' }, svg);
    t.textContent = opts.ref.label;
  }
  bindHover(container, svg, tip, band, n, (sx) => Math.floor((sx - padL) / band), (i, px) => {
    bars.forEach((b, j) => b && b.setAttribute('opacity', i < 0 || j === i ? (rows[j].muted ? 0.45 : 1) : 0.55));
    if (i < 0) return;
    const r = rows[i];
    showTip(container, tip, px, (y(r.value || 0) / H) * container.querySelector('svg').clientHeight, r.tip || [String(r.value)]);
  });
  if (opts.onClick) svg.addEventListener('click', (ev) => {
    const rr = svg.getBoundingClientRect();
    const i = Math.floor((((ev.clientX - rr.left) / rr.width) * W - padL) / band);
    if (i >= 0 && i < n) opts.onClick(rows[i], i);
  });
}

// pts: [{y|null, label, tip}] evenly spaced; opts: {height, yMin, yMax, ref, color, area, fmtAxis, smooth}
export function lineChart(container, pts, opts = {}) {
  const H = opts.height || 170, padL = 30, padR = 10, padT = 14, padB = 22;
  const color = opts.color || 'var(--series-2)';
  const { svg, tip } = frame(container, opts.title || 'Line chart', opts.table ? pts.map((p) => [p.label, p.y == null ? '—' : opts.fmt ? opts.fmt(p.y) : p.y]) : null, opts.columns || ['', '']);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const vals = pts.map((p) => p.y).filter((v) => v != null);
  const yMin = opts.yMin ?? Math.min(...vals, opts.ref ? opts.ref.value : Infinity);
  const yMax = opts.yMax ?? niceMax(Math.max(...vals, opts.ref ? opts.ref.value : -Infinity));
  const pw = W - padL - padR, ph = H - padT - padB;
  const n = pts.length;
  const x = (i) => padL + (n <= 1 ? pw / 2 : (pw * i) / (n - 1));
  const y = (v) => padT + ph - ((v - yMin) / Math.max(1e-9, yMax - yMin)) * ph;
  const g = el('g', { class: 'grid' }, svg);
  for (const t of [yMin, (yMin + yMax) / 2, yMax]) {
    el('line', { x1: padL, x2: W - padR, y1: y(t), y2: y(t) }, g);
    const tx = el('text', { x: padL - 6, y: y(t) + 4, 'text-anchor': 'end' }, svg);
    tx.textContent = opts.fmtAxis ? opts.fmtAxis(t) : Math.round(t);
  }
  if (opts.ref) {
    el('line', { class: 'ref', x1: padL, x2: W - padR, y1: y(opts.ref.value), y2: y(opts.ref.value) }, svg);
    const t = el('text', { x: W - padR, y: y(opts.ref.value) - 4, 'text-anchor': 'end' }, svg);
    t.textContent = opts.ref.label;
  }
  // smoothed copy (moving average) drawn as the line; raw values as faint dots when dense
  const series = opts.smooth ? movingAvg(pts.map((p) => p.y), opts.smooth) : pts.map((p) => p.y);
  if (opts.smooth && n > 1) {
    pts.forEach((p, i) => { if (p.y != null) el('circle', { cx: x(i), cy: y(p.y), r: 1.6, fill: color, opacity: 0.35 }, svg); });
  }
  let d = '', areaD = '', open = false, lastI = -1;
  series.forEach((v, i) => {
    if (v == null) { open = false; return; }
    d += (open ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(v).toFixed(1);
    open = true;
    lastI = i;
  });
  if (opts.area && d) {
    const idx = series.map((v, i) => (v == null ? -1 : i)).filter((i) => i >= 0);
    areaD = `M${x(idx[0])},${y(yMin)}` + idx.map((i) => `L${x(i)},${y(series[i])}`).join('') + `L${x(idx[idx.length - 1])},${y(yMin)}Z`;
    el('path', { d: areaD, fill: color, opacity: 0.1 }, svg);
  }
  el('path', { d, fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, svg);
  // markers: every point when sparse; when dense only points with no neighbour (else they hide the line)
  if (!opts.smooth) pts.forEach((p, i) => {
    if (p.y == null) return;
    const alone = (i === 0 || series[i - 1] == null) && (i === n - 1 || series[i + 1] == null);
    if (n <= 14) el('circle', { cx: x(i), cy: y(p.y), r: 4, fill: color, stroke: 'var(--surface)', 'stroke-width': 2 }, svg);
    else if (alone) el('circle', { cx: x(i), cy: y(p.y), r: 3, fill: color }, svg);
  });
  if (lastI >= 0 && opts.endLabel) {
    const t = el('text', { x: x(lastI), y: y(series[lastI]) - 9, 'text-anchor': 'end' }, svg);
    t.textContent = opts.endLabel(series[lastI]);
  }
  const every = opts.xEvery || Math.ceil(n / 7);
  pts.forEach((p, i) => {
    if (p.label != null && ((i % every === 0 && (i === n - 1 || n - 1 - i >= Math.max(2, every / 2))) || i === n - 1)) {
      const t = el('text', { x: x(i), y: H - 6, 'text-anchor': i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle' }, svg);
      t.textContent = p.label;
    }
  });
  const hl = el('line', { class: 'hover-line', y1: padT, y2: padT + ph, opacity: 0 }, svg);
  const hd = el('circle', { r: 5, fill: color, stroke: 'var(--surface)', 'stroke-width': 2, opacity: 0 }, svg);
  bindHover(container, svg, tip, 0, n, (sx) => Math.round(((sx - padL) / pw) * (n - 1)), (i, px) => {
    if (i < 0 || pts[i].y == null) { hl.setAttribute('opacity', 0); hd.setAttribute('opacity', 0); tip.style.display = i < 0 ? 'none' : tip.style.display; return; }
    hl.setAttribute('x1', x(i)); hl.setAttribute('x2', x(i)); hl.setAttribute('opacity', 1);
    hd.setAttribute('cx', x(i)); hd.setAttribute('cy', y(pts[i].y)); hd.setAttribute('opacity', 1);
    const sh = svg.clientHeight / H;
    showTip(container, tip, (x(i) / W) * svg.clientWidth, y(pts[i].y) * sh, pts[i].tip || [String(pts[i].y)]);
  });
}

function movingAvg(a, k) {
  return a.map((v, i) => {
    let s = 0, n = 0;
    for (let j = Math.max(0, i - k); j <= Math.min(a.length - 1, i + k); j++) if (a[j] != null) { s += a[j]; n++; }
    return v == null && !n ? null : n ? s / n : null;
  });
}

// days: [{date:'YYYY-MM-DD', value, tip}] oldest first; value 0..1 (share of goal)
export function heatmap(container, days, opts = {}) {
  const cell = 13, gap = 3;
  const first = new Date(days[0].date + 'T12:00');
  const offset = (first.getDay() + 6) % 7; // Monday first
  const cols = Math.ceil((days.length + offset) / 7);
  const Wd = cols * (cell + gap) + 24, Hd = 7 * (cell + gap) + 4;
  const { svg, tip } = frame(container, opts.title || 'Calendar', null);
  svg.setAttribute('viewBox', `0 0 ${Wd} ${Hd}`);
  svg.style.maxWidth = Wd * 1.6 + 'px';
  ['M', '', 'W', '', 'F', '', 'S'].forEach((l, r) => { const t = el('text', { x: 0, y: r * (cell + gap) + cell - 2 }, svg); t.textContent = l; });
  const steps = opts.steps || ['var(--surface-2)', 'var(--heat-1)', 'var(--heat-2)', 'var(--heat-3)', 'var(--heat-4)'];
  days.forEach((d, i) => {
    const k = i + offset, c = Math.floor(k / 7), r = k % 7;
    const lvl = d.value <= 0 ? 0 : d.value < 0.34 ? 1 : d.value < 0.67 ? 2 : d.value < 1 ? 3 : 4;
    const rect = el('rect', { x: 18 + c * (cell + gap), y: r * (cell + gap), width: cell, height: cell, rx: 3, fill: steps[lvl] }, svg);
    rect.style.cursor = 'pointer';
    const show = () => {
      const rr = svg.getBoundingClientRect(), cr = container.getBoundingClientRect();
      showTip(container, tip, ((18 + c * (cell + gap) + cell / 2) / Wd) * rr.width + (rr.left - cr.left), ((r * (cell + gap)) / Hd) * rr.height, d.tip);
    };
    rect.addEventListener('pointerenter', show);
    rect.addEventListener('pointerdown', show);
    rect.addEventListener('pointerleave', () => (tip.style.display = 'none'));
  });
}

export function ringSVG(value, max, label, sub) {
  const r = 46, c = 2 * Math.PI * r, f = Math.max(0, Math.min(1, max ? value / max : 0));
  return `<svg viewBox="0 0 116 116" role="img" aria-label="${label}">
    <circle cx="58" cy="58" r="${r}" fill="none" stroke="var(--surface-2)" stroke-width="12"/>
    <circle cx="58" cy="58" r="${r}" fill="none" stroke="var(--tulasi)" stroke-width="12" stroke-linecap="round"
      stroke-dasharray="${(c * f).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 58 58)"/>
    <text x="58" y="58" text-anchor="middle" font-size="28" font-weight="700" fill="var(--text)">${value}</text>
    <text x="58" y="78" text-anchor="middle" font-size="12" fill="var(--text-2)">${sub}</text></svg>`;
}
