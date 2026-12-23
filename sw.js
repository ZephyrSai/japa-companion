// Offline: everything comes from the device first. A new version of the app is fetched whole in the
// background. Bump APP with each release, COURSE when the course is repacked. A page left open keeps its old
// code and may still ask for a file later: when a worker or sound file changes its messages, give it a new name.
const APP = 'japa-v10', COURSE = 'japa-course-1'; // COURSE is also used in js/views.js
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/stage.js', 'js/leaf.js', 'js/layers.js', 'js/course.js', 'js/read.js', 'js/practice.js',
  'js/audio.js', 'js/store.js', 'js/stats.js', 'js/texts.js', 'js/charts.js', 'js/views.js', 'js/setup.js', 'js/mics.js', 'js/soundcheck.js',
  'js/ear/dsp.js', 'js/ear/net.js', 'js/ear/sound.js', 'js/ear/follow.js', 'js/ear/engine.js', 'js/ear/pass.js', 'js/ear/listen-worker.js', 'js/ear/worklet.js', 'js/ear/take.js', 'js/ear/learn.js', 'js/ear/learn-worker.js', 'js/ear/voice.js',
  'js/ear/listener.bin', 'js/ear/others.bin',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/prabhupada.webp',
];
const TEXT = ['course/index.json', 'course/day.json'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(APP).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== APP && k !== COURSE) await caches.delete(k);
    await self.clients.claim();
    // someone who uses the course gets whatever is new in it; for japa alone nothing more is fetched
    const c = await caches.open(COURSE);
    await c.delete('course/t/q3.json'); // corrected in japa-v10: fetched again
    if (await c.match(TEXT[0])) keepText().catch(() => {});
  })());
});
// all the text (about 3.5 MB), quietly; asked for when the course is first opened, and whatever is missing is tried again the next time
async function keepText() {
  const c = await caches.open(COURSE);
  for (const u of TEXT) if (!(await c.match(u))) await c.add(u);
  const { groups } = await (await c.match(TEXT[0])).json();
  for (const g of groups) { const u = `course/t/${g}.json`; if (!(await c.match(u))) await c.add(u); }
}
self.addEventListener('message', (e) => { if (e.data === 'keep-text') e.waitUntil(keepText().catch(() => {})); });

// sound and video ask for pieces of a file: cut them from the kept copy
async function piece(req, res) {
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') || '');
  if (!m) return res;
  const b = await res.blob(), from = m[1] ? +m[1] : Math.max(0, b.size - +m[2]), to = m[1] && m[2] ? Math.min(+m[2], b.size - 1) : b.size - 1;
  if (from > to) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${b.size}` } });
  return new Response(b.slice(from, to + 1), { status: 206, headers: { 'Content-Type': res.headers.get('Content-Type') || '', 'Content-Range': `bytes ${from}-${to}/${b.size}`, 'Content-Length': String(to - from + 1), 'Accept-Ranges': 'bytes' } });
}
async function fromCourse(e, url) {
  const c = await caches.open(COURSE), kept = await c.match(url.pathname);
  if (kept) return piece(e.request, kept);
  const r = await fetch(e.request);
  if (r.status === 200) e.waitUntil(c.put(url.pathname, r.clone()));
  else if (r.status === 206 && url.pathname.includes('/course/m/')) e.waitUntil(fetch(url.pathname).then((f) => f.ok && c.put(url.pathname, f)).catch(() => {}));
  return r;
}
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.includes('/course/')) { e.respondWith(fromCourse(e, url)); return; }
  // the kept files of this version, all from the same day; a new version is fetched whole in the background
  // and used from the next opening, so old and new files are never mixed
  e.respondWith((async () => {
    const kept = await (await caches.open(APP)).match(e.request, { ignoreSearch: true });
    return kept || fetch(e.request);
  })());
});
