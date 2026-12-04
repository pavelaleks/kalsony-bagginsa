// Офлайн-кэш: приложение, звуки и табы работают без интернета (на репетиционной точке часто нет сети)
// и открываются мгновенно. Три стратегии:
//  1) файлы с меткой версии (?v=…), шрифты, звуковой банк, alphaTab — из кэша (они не меняются);
//  2) данные песен (songs/…) — сразу из кэша, свежая версия подтягивается в фоне;
//  3) страница и всё остальное — сначала сеть (до 3 с), иначе кэш.
const CACHE = 'kb-v33';
const CORE = [
  './', 'index.html', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'vendor/alphatab/alphaTab.min.js', 'vendor/alphatab/font/Bravura.woff2', 'vendor/alphatab/font/Bravura.woff',
  'songs/index.json', 'songs/band/index.json', 'songs/band/meta.json', 'songs/band/lineup.json',
];
self.addEventListener('install', (e) => {
  // звуковой банк (1,3 МБ) докачается при первом использовании — установка не тормозит первый вход
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== 'kb-songs').map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
function fromNetwork(e, cacheIt = true) {
  return fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }).then((r) => {
    if (cacheIt && r.ok && r.status === 200) {
      const copy = r.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
    }
    return r;
  });
}
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  const p = url.pathname;
  // запрос «в обход кэша» (например, проверка ключа после его смены) — всегда в сеть
  if (e.request.cache === 'reload' || e.request.cache === 'no-store') {
    e.respondWith(fromNetwork(e).catch(() => caches.match(e.request, { ignoreSearch: true })));
    return;
  }
  // 1) неизменяемое: версия в адресе, шрифты, звуки, библиотека
  if (url.searchParams.has('v') || /\.(sf2|sf3|woff2?|otf)$/.test(p) || p.endsWith('/alphaTab.min.js')) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fromNetwork(e)));
    return;
  }
  // 2а) списки песен и состав (*.json) — сначала сеть: правки руководителя видны сразу, без сети — из кэша
  if (p.includes('/songs/') && /(\.json|\/index\.enc|\/vault\.enc)$/.test(p)) {
    const net = fromNetwork(e);
    e.respondWith(withTimeout(net, 4000).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) || net));
    return;
  }
  // 2) файлы песен: мгновенно из кэша + обновление в фоне
  if (p.includes('/songs/')) {
    const net = fromNetwork(e);
    e.waitUntil(net.catch(() => {}));
    e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || net));
    return;
  }
  // 3) страница и прочее: сеть с таймаутом, иначе кэш
  const net = fromNetwork(e);
  e.respondWith(withTimeout(net, 3000).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) || net));
});
