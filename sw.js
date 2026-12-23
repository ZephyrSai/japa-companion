// Offline cache: the whole app is a handful of static files.
const CACHE = 'japa-v6';
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/audio.js', 'js/store.js', 'js/stats.js', 'js/texts.js', 'js/charts.js', 'js/views.js', 'js/setup.js',
  'js/mics.js', 'js/soundcheck.js',
  'js/ear/dsp.js', 'js/ear/net.js', 'js/ear/sound.js', 'js/ear/follow.js', 'js/ear/engine.js', 'js/ear/worklet.js', 'js/ear/take.js', 'js/ear/learn.js', 'js/ear/learn-worker.js', 'js/ear/voice.js',
  'js/ear/listener.bin', 'js/ear/others.bin',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // network first (so updates arrive); the cached copy if offline or the network is slow
  const net = fetch(e.request).then((r) => {
    if (r.ok && !url.pathname.includes('/test/')) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return r;
  });
  const cached = caches.match(e.request, { ignoreSearch: true });
  const slow = new Promise((res) => setTimeout(res, 3500)).then(() => cached.then((c) => c || net));
  e.respondWith(Promise.race([net, slow]).catch(() => cached.then((c) => c || caches.match('index.html'))));
});
