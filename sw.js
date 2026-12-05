// Офлайн-кэш: приложение, звуки и табы работают без интернета (на репетиционной точке часто нет сети)
// и открываются мгновенно — сеть никогда не держит экран дольше доли секунды.
//  • при установке сразу скачивается ВСЁ приложение: все модули (тюнер, учёба, PDF…), стили, шрифты,
//    alphaTab и звуковой банк — любая функция работает без сети, даже если её ещё ни разу не открывали;
//  • файлы с меткой версии (?v=…), шрифты, звуки, alphaTab — только из кэша (они не меняются);
//  • страница и списки песен — сеть, если она ответила за FAST мс, иначе сразу кэш, а свежая копия
//    докачивается в фоне (будет при следующем открытии);
//  • файлы песен (.enc) — сразу из кэша, обновление в фоне.
// Имя кэша ставит tools/stamp-version.mjs — новая версия приложения = новый комплект файлов.
const CACHE = 'kb-02ac0f4bee';
const FAST = 700;
const CORE = [
  './', 'index.html', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'vendor/alphatab/alphaTab.min.js', 'vendor/alphatab/font/Bravura.woff2', 'vendor/alphatab/font/Bravura.woff',
  'vendor/alphatab/font/Bravura.otf', 'vendor/alphatab/soundfont/sonivox.sf2',
  'songs/index.json', 'songs/band/index.json', 'songs/band/meta.json', 'songs/band/lineup.json',
];

async function precache() {
  const c = await caches.open(CACHE);
  // всё, что index.html подключает с меткой версии (модули из import map, стили)
  const html = await (await fetch('index.html', { cache: 'no-cache' })).text();
  const versioned = [...new Set([...html.matchAll(/(?:\.\/)?((?:js|css)\/[\w.-]+\?v=[\w]+)/g)].map((m) => m[1]))];
  const old = await caches.keys();
  await Promise.all([...CORE, ...versioned].map(async (u) => {
    // неизменяемое (звуки, шрифты, библиотека) берём из прежнего кэша, чтобы не качать заново
    if (!u.includes('?v=') && /\.(sf2|woff2?|otf)$|alphaTab\.min\.js$/.test(u)) {
      for (const k of old) {
        const hit = await (await caches.open(k)).match(u);
        if (hit) return c.put(u, hit);
      }
    }
    const r = await fetch(u, { cache: 'no-cache' });
    if (r.ok) await c.put(u, r);
    else if (CORE.includes(u) && !u.startsWith('songs/')) throw new Error(u);
  }));
}
self.addEventListener('install', (e) => {
  e.waitUntil(precache().then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== 'kb-songs').map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
function fromNetwork(e) {
  return fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }).then((r) => {
    if (r.ok && r.status === 200) {
      const copy = r.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
    }
    return r;
  });
}
const cached = (e) => caches.match(e.request, { ignoreSearch: true });

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  const p = url.pathname;
  // запрос «в обход кэша» (например, проверка ключа после его смены) — всегда в сеть
  if (e.request.cache === 'reload' || e.request.cache === 'no-store') {
    e.respondWith(fromNetwork(e).catch(() => cached(e)));
    return;
  }
  // 1) неизменяемое: версия в адресе, шрифты, звуки, библиотека
  if (url.searchParams.has('v') || /\.(sf2|sf3|woff2?|otf)$/.test(p) || p.endsWith('/alphaTab.min.js')) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fromNetwork(e)));
    return;
  }
  // 2) файлы песен: мгновенно из кэша + обновление в фоне
  if (p.includes('/songs/') && !/(\.json|\/index\.enc|\/vault\.enc)$/.test(p)) {
    const net = fromNetwork(e);
    e.waitUntil(net.catch(() => {}));
    e.respondWith(cached(e).then((hit) => hit || net));
    return;
  }
  // 3) страница, списки песен, состав: быстрая сеть — свежие правки руководителя видны сразу;
  //    медленная или нет сети — сразу кэш, а свежая копия ляжет в кэш в фоне
  const net = fromNetwork(e);
  e.waitUntil(net.catch(() => {}));
  e.respondWith((async () => {
    const quick = await Promise.race([net.catch(() => null), sleep(FAST).then(() => null)]);
    if (quick && quick.ok) return quick;
    return (await cached(e)) || net;
  })());
});
