import { loadLineup, loadCatalog, files, getState, save, songState, streak, toast, esc, ROLES, READINESS, today } from './store.js';
import { renderPlayer } from './player.js';
import { renderLearn } from './learn.js';
import { renderDrums } from './drums.js';
import { renderTuner } from './tuner.js';
import { isLeader, renderLeader, uploadSongForBand } from './leader.js';
import { unlock, isUnlocked, rememberInvite, pendingInvite, lastError } from './bandlock.js';

const view = document.getElementById('view');
let cleanup = null;

const demoSongs = loadCatalog;
async function allSongs() {
  const [demo, local] = await Promise.all([demoSongs(), files.all().catch(() => [])]);
  const ids = new Set(demo.map((x) => x.id));
  // песня, добавленная руководителем, хранится локально, пока не появится в общем списке
  local.filter((f) => ids.has(f.id)).forEach((f) => files.del(f.id).catch(() => {}));
  return [...demo, ...local.filter((f) => !ids.has(f.id)).map((f) => ({ id: f.id, title: f.title, artist: f.artist, format: f.format, local: !f.band, uploading: !!f.band, added: f.added }))];
}

// ---------- Песни ----------
async function renderSongs(alive = () => true) {
  const st = getState();
  // всё нужное грузим параллельно, а не по очереди
  const [allList, unlockedNow, lineupPre] = await Promise.all([allSongs(), isUnlocked(), loadLineup()]);
  const locked = allList.some((x) => x.encrypted) && !unlockedNow;
  if (!alive()) return;
  if (!locked && allList.some((x) => x.encrypted)) precacheBand();
  const visible = locked ? allList.filter((x) => !x.encrypted) : allList;
  const songs = visible.filter((x) => x.category !== 'riff');
  let last = null;
  try { last = JSON.parse(localStorage.getItem('kb-last') || 'null'); } catch {}
  if (last && !visible.some((x) => x.id === last.id)) last = null;
  view.innerHTML = `
    <div class="page-head">
      <div><h1>Песни группы</h1><p class="muted">Настоящие табы с Songsterr: каждая партия отдельно, с аккордами и грифом.</p></div>
      <div class="row">
        ${isLeader() ? '<a class="btn" href="#/leader" title="Кабинет руководителя">👑</a><button class="btn primary" id="btnImport">＋ Добавить песню</button>' : ''}
      </div>
    </div>

    ${locked ? `<div class="card grid lock-card" style="margin-bottom:18px">
      <h2>🔒 Откройте табы группы</h2>
      <p class="muted">Скопируйте ссылку-приглашение из закрепа в чате группы и нажмите кнопку — один раз на этом устройстве.</p>
      <button class="btn primary paste-btn" id="pasteInvite">📋 Вставить ссылку и открыть</button>
      <form class="row" id="unlockForm"><input type="text" id="bandPass" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="…или вставьте ссылку сюда" autocomplete="off" value="${esc(pendingInvite())}" style="flex:1;min-width:200px"/><button class="btn">Открыть</button></form>
      <p class="small" id="unlockMsg" style="color:var(--bad)"></p>
    </div>` : ''}
    ${last ? `<a class="card continue-card" href="#/song/${encodeURIComponent(last.id)}/resume">
      <span class="continue-play">▶</span>
      <span><small class="muted">Продолжить с того места</small><b>${esc(last.title)}</b>
      <small class="muted">${esc(last.trackLabel || last.track.split('|').pop().trim())} · такт ${last.bar} · ${last.speed}%</small></span>
    </a>` : ''}
    ${isLeader() ? `<div class="import-zone card" id="importZone" hidden>
      <div class="row"><h2>Добавить песню</h2><span class="spacer"></span><button class="btn small ghost" id="closeImport">✕</button></div>
      <ol class="add-steps">
        <li>На Songsterr откройте песню → «⋯» (внизу справа) → <b>«Скачать таб»</b> → <b>Guitar Pro</b>. Файл сохранится в «Загрузки» / «Файлы».</li>
        <li>Нажмите кнопку ниже и выберите этот файл.</li>
      </ol>
      <label class="btn primary add-file">📂 Выбрать файл с песней<input type="file" id="fileInput" accept=".gp,.gp3,.gp4,.gp5,.gpx,.gp7,.musicxml,.xml,.mxl,.tex,.txt" multiple hidden/></label>
      <p class="muted small">Песня зашифруется ключом группы и появится у всех через 1–2 минуты. Потом спрошу, кто что играет.</p>
      <p class="small" id="upMsg"></p>
    </div>` : ''}

    <div class="row" style="margin:18px 0 10px"><h2>Репертуар</h2><span class="muted small">${songs.length} ${songs.length % 10 === 1 && songs.length % 100 !== 11 ? 'песня' : [2, 3, 4].includes(songs.length % 10) && ![12, 13, 14].includes(songs.length % 100) ? 'песни' : 'песен'}</span></div>
    <div class="song-list">
      ${songs.map((s) => songCard(s)).join('') || '<div class="empty">Пока пусто — добавьте первую песню</div>'}
    </div>
  `;
  const tryUnlock = async (text) => {
    const msg = view.querySelector('#unlockMsg');
    msg.style.color = 'var(--muted)';
    msg.textContent = 'Проверяю…';
    const ok = await unlock(text);
    if (ok) { toast('Табы группы открыты 🎸'); precacheBand(); renderSongs(); return; }
    msg.style.color = 'var(--bad)';
    msg.textContent = lastError === 'offline' ? 'Нет интернета. Подключитесь и попробуйте ещё раз.'
      : lastError === 'nodata' ? 'Сайт не ответил. Попробуйте ещё раз через минуту.'
      : 'Ссылка не подошла. Скопируйте её целиком из закрепа в чате группы.';
  };
  view.querySelector('#unlockForm')?.addEventListener('submit', (e) => { e.preventDefault(); tryUnlock(view.querySelector('#bandPass').value); });
  view.querySelector('#pasteInvite')?.addEventListener('click', async () => {
    let text = '';
    try { text = await navigator.clipboard.readText(); } catch {}
    if (!text) { view.querySelector('#bandPass').focus(); view.querySelector('#unlockMsg').textContent = 'Телефон не дал прочитать буфер — вставьте ссылку в поле ниже вручную (долгое нажатие → «Вставить»).'; return; }
    view.querySelector('#bandPass').value = text;
    tryUnlock(text);
  });
  const zone = view.querySelector('#importZone');
  if (zone) {
    view.querySelector('#btnImport').onclick = () => { zone.hidden = false; zone.scrollIntoView({ behavior: 'smooth' }); };
    view.querySelector('#closeImport').onclick = () => (zone.hidden = true);
    view.querySelector('#fileInput').onchange = (e) => importFiles([...e.target.files]);
  }

  view.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async (e) => {
    e.preventDefault(); e.stopPropagation();
    if (!confirm('Удалить песню с этого устройства?')) return;
    await files.del(b.dataset.del);
    renderSongs();
  }));
}
function songCard(s) {
  return `<a class="card song-card" href="#/song/${encodeURIComponent(s.id)}">
    <div>
      <div class="title">${esc(s.title)}</div>
      <div class="muted">${esc(s.artist || '')}</div>
    </div>
    <div class="meta">
      ${s.uploading ? '<span class="tag" style="color:var(--accent)">появляется у группы…</span>' : ''}${s.demo ? '<span class="tag demo">демо</span>' : ''}${s.source ? `<span class="tag" style="color:var(--good)">${esc(s.source)}</span>` : ''}${s.local ? '<span class="tag">на этом устройстве</span>' : ''}
      ${s.key ? `<span class="tag">тональность ${esc(s.key)}</span>` : ''}${s.tempo ? `<span class="tag">${s.tempo} BPM</span>` : ''}
    </div>
    ${s.local ? `<div class="row"><span class="spacer"></span><button class="btn small ghost" data-del="${esc(s.id)}">Удалить</button></div>` : ''}
  </a>`;
}
// Руководитель: песня сразу для всей группы (шифрование + GitHub), затем «Кто что играет»
async function importFiles(list) {
  if (!isLeader()) return;
  const f = list[0];
  if (!f) return;
  const msg = view.querySelector('#upMsg');
  const step = (t) => { if (msg) { msg.style.color = 'var(--muted)'; msg.textContent = t; } };
  try {
    const { entry, bytes } = await uploadSongForBand(f, step);
    // локальная копия — чтобы сразу открыть песню, пока сайт обновляется
    await files.put({ id: entry.id, title: entry.title, artist: entry.artist, format: 'binary', data: bytes.buffer, band: true, added: Date.now() });
    toast(`«${entry.title}» добавлена для всей группы`);
    location.hash = '#/song/' + encodeURIComponent(entry.id) + '/lineup';
  } catch (err) {
    if (msg) { msg.style.color = 'var(--bad)'; msg.textContent = err.message; }
  }
}

async function openSong(id, mode) {
  const [catalog, unlockedNow, lineup] = await Promise.all([demoSongs(), isUnlocked(), loadLineup()]);
  const demo = catalog.find((s) => s.id === id);
  if (demo?.encrypted && !unlockedNow) {
    toast('Сначала откройте ссылку-приглашение группы');
    location.hash = '#/songs';
    return null;
  }
  if (demo) return renderPlayer(view, { ...demo, startMode: mode, parts: lineup.songs?.[demo.id] || null, members: lineup.members || [] });
  const rec = await files.get(id);
  if (!rec) {
    view.innerHTML = '<div class="empty">Песня не найдена. <a href="#/songs">К списку</a></div>';
    return null;
  }
  return renderPlayer(view, { ...rec, startMode: mode, parts: lineup.songs?.[rec.id] || null, members: lineup.members || [] }, async (title, artist) => {
    if (title === rec.title && (artist || '') === (rec.artist || '')) return;
    rec.title = title;
    rec.artist = artist || rec.artist;
    await files.put(rec);
    const h = view.querySelector('.player-head h1');
    if (h) h.textContent = title;
  });
}

// ---------- Роутер ----------
let routeId = 0;
async function route() {
  const my = ++routeId;
  if (cleanup) { try { cleanup(); } catch {} cleanup = null; }
  const [, page = 'songs', arg, mode] = (location.hash || '#/songs').split('/');
  if (page === 'join') {
    // ссылка-приглашение: .../#/join/<ключ группы> — открываем табы и убираем ключ из адресной строки
    history.replaceState(null, '', location.pathname + '#/songs');
    const invite = decodeURIComponent(arg || '');
    view.innerHTML = '<div class="boot">Открываю табы группы…</div>';
    rememberInvite(invite); // запомним, даже если сейчас нет сети — проверим, как появится
    const ok = await unlock(invite).catch(() => false);
    toast(ok ? 'Добро пожаловать! Табы группы открыты 🎸' : lastError === 'offline' || !navigator.onLine ? 'Нет интернета — табы откроются, когда появится сеть' : 'Ссылка-приглашение не подошла — скопируйте её целиком из закрепа');
    if (ok) precacheBand();
    return route();
  }
  document.querySelectorAll('.nav-link').forEach((a) => a.classList.toggle('active', a.dataset.route === (page === 'song' ? 'songs' : page === 'drums' ? 'learn' : page)));
  document.body.dataset.page = page; // на телефоне в плеере нижнее меню прячется, место отдаём сцене
  view.innerHTML = '';
  window.scrollTo(0, 0);
  if (page === 'song') {
    const c = await openSong(decodeURIComponent(arg || ''), mode);
    // пока песня расшифровывалась, пользователь мог уйти на другую страницу — тогда сразу закрываем плеер
    if (my !== routeId) { try { c?.(); } catch {} return; }
    cleanup = c;
  }
  else if (page === 'learn') cleanup = renderLearn(view, arg);
  else if (page === 'drums') cleanup = renderDrums(view);
  else if (page === 'tuner') cleanup = renderTuner(view);
  else if (page === 'leader') renderLeader(view);
  else if (page === 'progress') { location.hash = '#/songs'; return; }
  else await renderSongs(() => my === routeId);
}
// Перетаскивание файлов: обработчики вешаются один раз и работают только на странице песен
const songsZone = () => view.querySelector('#importZone');
['dragenter', 'dragover'].forEach((t) => view.addEventListener(t, (e) => {
  const zone = songsZone();
  if (!zone) return;
  e.preventDefault();
  zone.hidden = false;
  zone.classList.add('drag');
}));
view.addEventListener('dragleave', (e) => { if (!view.contains(e.relatedTarget)) songsZone()?.classList.remove('drag'); });
view.addEventListener('drop', (e) => {
  const zone = songsZone();
  if (!zone) return;
  e.preventDefault();
  zone.classList.remove('drag');
  importFiles([...e.dataTransfer.files]);
});

// Офлайн: после открытия табов скачиваем все песни группы и звуки в отдельный кэш (для точки без интернета)
let precached = false;
async function precacheBand() {
  if (precached || !('caches' in window)) return;
  precached = true;
  try {
    const list = await (await fetch('songs/band/index.json', { cache: 'no-cache' })).json();
    const urls = ['songs/band/index.json', 'songs/band/meta.json', 'songs/band/lineup.json', 'vendor/alphatab/soundfont/sonivox.sf2', ...list.map((x) => x.file)];
    const c = await caches.open('kb-songs');
    // табы (.enc) не меняются без смены их списка — докачиваем только то, чего ещё нет
    await Promise.all(urls.map(async (u) => {
      if (u.endsWith('.enc') || u.endsWith('.sf2')) { if (await caches.match(u)) return; }
      const r = await fetch(u, { cache: 'no-cache' });
      if (r.ok) await c.put(u, r);
    }));
  } catch {
    precached = false;
  }
}

// iPhone: звук сайтов глушится переключателем «Без звука» сбоку. Просим iOS считать приложение
// музыкальным плеером (Safari 16.4+), а на старых iOS — запускаем беззвучный <audio> по первому касанию.
try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
const SILENT_WAV = 'data:audio/wav;base64,UklGRkQDAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YSADAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA=='; // 0,1 с тишины
let mediaUnlocked = false;
function unlockMedia() {
  if (mediaUnlocked || window.kbMicActive) return;
  mediaUnlocked = true;
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
  try {
    const a = new Audio(SILENT_WAV);
    window.kbSilentAudio = a; // тюнер/запись ставят его на паузу, пока нужен микрофон
    a.loop = true;
    a.setAttribute('playsinline', '');
    a.volume = 0.01;
    a.play().catch(() => { mediaUnlocked = false; });
  } catch { mediaUnlocked = false; }
}
['touchend', 'click', 'keydown'].forEach((t) => document.addEventListener(t, unlockMedia, { capture: true, passive: true }));

window.addEventListener('hashchange', route);
route();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
