// Офлайн-кэш: приложение и звуки работают без интернета (в репетиционной точке часто нет сети).
const CACHE = 'kb-v15';
const CORE = [
  './', 'index.html', 'css/app.css', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png',
  'js/app.js', 'js/store.js', 'js/music.js', 'js/player.js', 'js/learn.js', 'js/drums.js', 'js/progress.js', 'js/sync.js', 'js/bandlock.js', 'js/theory.js', 'js/tuner.js', 'js/jam.js', 'js/learn-pro.js',
  'vendor/alphatab/alphaTab.min.js', 'vendor/alphatab/font/Bravura.woff2', 'vendor/alphatab/font/Bravura.woff',
  'vendor/alphatab/soundfont/sonivox.sf2', 'songs/index.json',
  'songs/band/index.json', 'songs/band/meta.json', 'songs/band/lineup.json', 'icons/icon-512.png',
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== 'kb-songs').map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// сначала сеть (чтобы новые версии и песни подтягивались), при отсутствии сети — кэш
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // no-cache: всегда сверяемся с сервером (ETag), чтобы новая версия приходила сразу.
  // Если сеть не ответила за 4 с (слабый интернет на точке) — отдаём из кэша, а если в кэше нет — ждём сеть дальше.
  const net = fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }).then((r) => {
    if (r.ok && r.status === 200) {
      const copy = r.clone();
      try { e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy))); } catch {}
    }
    return r;
  });
  e.respondWith(
    withTimeout(net, 4000).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) || net)
  );
});
