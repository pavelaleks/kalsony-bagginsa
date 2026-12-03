import { loadLineup, loadCatalog, files, getState, save, songState, streak, toast, esc, ROLES, READINESS, today } from './store.js';
import { renderPlayer } from './player.js';
import { renderLearn } from './learn.js';
import { renderDrums } from './drums.js';
import { renderProgress } from './progress.js';
import { renderTuner } from './tuner.js';
import { bandReadiness } from './sync.js';
import { unlock, isUnlocked, rememberInvite, pendingInvite, lastError } from './bandlock.js';

const view = document.getElementById('view');
let cleanup = null;

const demoSongs = loadCatalog;
async function allSongs() {
  const [demo, local] = await Promise.all([demoSongs(), files.all().catch(() => [])]);
  return [...demo, ...local.map((f) => ({ id: f.id, title: f.title, artist: f.artist, format: f.format, local: true, added: f.added }))];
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
  const riffCount = visible.length - songs.length;
  let last = null;
  try { last = JSON.parse(localStorage.getItem('kb-last') || 'null'); } catch {}
  if (last && !visible.some((x) => x.id === last.id)) last = null;
  const mins = Math.round(st.days[today()] || 0);
  const goal = st.profile.dailyGoal || 20;
  const lineup = lineupPre;
  const myRole = st.profile.role;
  // «Задание дня»: песня, где моя готовность ниже всего
  const pick = songs
    .map((s) => ({ s, r: songState(s.id).readiness[myRole] ?? 0 }))
    .sort((a, b) => a.r - b.r)[0];
  view.innerHTML = `
    <div class="page-head">
      <div><h1>Песни группы</h1><p class="muted">Настоящие табы с Songsterr: каждая партия отдельно, с аккордами и грифом.</p></div>
      <div class="row">
        <button class="btn primary" id="btnImport">＋ Добавить песню</button>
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
    <div class="quick-links">
      <a class="card quick" href="#/tuner"><b><svg class="ico-svg" viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path d="M3 16a9 9 0 0 1 18 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M5.5 10.5l1.2 1M12 6.5v1.6M18.5 10.5l-1.2 1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M12 16l3.5-5.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="16" r="1.8" fill="currentColor"/></svg></b>Тюнер</a>
      <a class="card quick" href="#/learn/riffs"><b>🎸</b>Риффы${riffCount ? ` <small class="muted">${riffCount}</small>` : ''}</a>
      <a class="card quick" href="#/learn/jam"><b>🎷</b>Джем</a>
      <a class="card quick" href="#/learn/voicings"><b>🖐</b>Аккорды</a>
    </div>
    <div class="today" style="grid-template-columns:1fr">
      <div class="card mission">
        <div class="ring" style="--p:${Math.min(100, (mins / goal) * 100)}"><span>${mins}<small class="muted">/${goal}</small></span></div>
        <div class="grid" style="gap:6px">
          <h2>Сегодня ${mins >= goal ? '— цель выполнена 🔥' : `— ещё ${goal - mins} мин`}</h2>
          ${pick ? `<p class="muted">Задание дня: <b style="color:var(--text)">${esc(pick.s.title)}</b> — выберите свою партию и включите «Разгон», пройдите хотя бы 2 ступени.</p>
          <div class="row"><a class="btn small primary" href="#/song/${encodeURIComponent(pick.s.id)}">Начать</a><a class="btn small" href="#/learn">5 мин тренажёр нот</a></div>` : ''}
        </div>
      </div>
    </div>


    <div class="import-zone card" id="importZone" hidden>
      <div class="row"><h2>Добавить песню</h2><span class="spacer"></span><button class="btn small ghost" id="closeImport">✕</button></div>
      <p class="muted small">На Songsterr откройте песню → меню «⋯» / Export → <b>Guitar Pro</b>. Перетащите файл сюда или выберите.
      Поддерживаются .gp .gp5 .gp4 .gp3 .gpx .musicxml .xml .mxl .tex</p>
      <div class="row">
        <label class="btn primary">Выбрать файл<input type="file" id="fileInput" accept=".gp,.gp3,.gp4,.gp5,.gpx,.gp7,.musicxml,.xml,.mxl,.tex,.txt" multiple hidden/></label>
        <span class="muted small">или</span>
        <input type="url" id="urlInput" placeholder="Прямая ссылка на .gp файл в интернете" style="flex:1;min-width:200px"/>
        <button class="btn" id="btnUrl">Загрузить</button>
      </div>
      <details><summary class="muted small" style="cursor:pointer">Вставить табулатуру текстом (alphaTex)</summary>
        <div class="grid" style="margin-top:10px">
          <input type="text" id="texTitle" placeholder="Название песни"/>
          <textarea id="texInput" placeholder='\\title "Моя песня"\n\\tempo 100\n.\n:4 0.6 2.5 2.4 0.3 | ...'></textarea>
          <button class="btn" id="btnTex">Добавить</button>
        </div>
      </details>
    </div>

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
  view.querySelector('#btnImport').onclick = () => { zone.hidden = false; zone.scrollIntoView({ behavior: 'smooth' }); };
  view.querySelector('#closeImport').onclick = () => (zone.hidden = true);
  view.querySelector('#fileInput').onchange = (e) => importFiles([...e.target.files]);
  view.querySelector('#btnUrl').onclick = async () => {
    const url = view.querySelector('#urlInput').value.trim();
    if (!url) return toast('Вставьте ссылку на файл .gp — или нажмите «Выбрать файл»');
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(r.status);
      const buf = await r.arrayBuffer();
      const name = decodeURIComponent(url.split('/').pop().split('?')[0]) || 'song.gp';
      await importFiles([new File([buf], name)]);
    } catch (err) {
      toast('Сайт не отдаёт файл напрямую (CORS). Скачайте файл и добавьте его кнопкой «Выбрать файл».');
    }
  };
  view.querySelector('#btnTex').onclick = async () => {
    const text = view.querySelector('#texInput').value;
    const title = view.querySelector('#texTitle').value.trim() || /\\title\s+"([^"]+)"/.exec(text)?.[1] || 'Без названия';
    if (!text.trim()) return;
    const id = 'local-' + Date.now();
    await files.put({ id, title, artist: '', format: 'tex', text, added: Date.now() });
    toast('Добавлено');
    location.hash = '#/song/' + id;
  };

  view.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async (e) => {
    e.preventDefault(); e.stopPropagation();
    if (!confirm('Удалить песню с этого устройства?')) return;
    await files.del(b.dataset.del);
    renderSongs();
  }));
}
function songCard(s) {
  const ss = songState(s.id);
  const band = bandReadiness(s.id);
  const lv = (r) => Math.max(ss.readiness[r] ?? 0, band[r] ?? 0);
  return `<a class="card song-card" href="#/song/${encodeURIComponent(s.id)}">
    <div>
      <div class="title">${esc(s.title)}</div>
      <div class="muted">${esc(s.artist || '')}</div>
    </div>
    <div class="meta">
      ${s.demo ? '<span class="tag demo">демо</span>' : ''}${s.source ? `<span class="tag" style="color:var(--good)">${esc(s.source)}</span>` : ''}${s.local ? '<span class="tag">на этом устройстве</span>' : ''}
      ${s.key ? `<span class="tag">тональность ${esc(s.key)}</span>` : ''}${s.tempo ? `<span class="tag">${s.tempo} BPM</span>` : ''}
    </div>
    <div>
      <div class="readiness">${ROLES.map((r) => `<div class="role-${r.id}" title="${r.name}: ${READINESS[lv(r.id)]}"><i style="transform:scaleX(${lv(r.id) / 4})"></i></div>`).join('')}</div>
      <div class="row small muted" style="margin-top:6px;justify-content:space-between"><span>готовность группы</span>${s.local ? `<button class="btn small ghost" data-del="${esc(s.id)}">Удалить</button>` : ''}</div>
    </div>
  </a>`;
}
async function importFiles(list) {
  let lastId = null;
  for (const f of list) {
    const ext = f.name.split('.').pop().toLowerCase();
    const id = 'local-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    const base = f.name.replace(/\.[^.]+$/, '');
    const [artist, title] = base.includes(' - ') ? base.split(' - ', 2) : ['', base];
    if (ext === 'tex' || ext === 'txt') {
      await files.put({ id, title, artist, format: 'tex', text: await f.text(), added: Date.now() });
    } else {
      await files.put({ id, title, artist, format: 'binary', data: await f.arrayBuffer(), added: Date.now() });
    }
    lastId = id;
  }
  if (lastId) {
    toast(list.length > 1 ? `Добавлено песен: ${list.length}` : 'Песня добавлена');
    location.hash = '#/song/' + lastId;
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
  return renderPlayer(view, rec, async (title, artist) => {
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
  document.querySelectorAll('.nav-link').forEach((a) => a.classList.toggle('active', a.dataset.route === (page === 'song' ? 'songs' : page)));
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
  else if (page === 'progress') cleanup = renderProgress(view);
  else await renderSongs(() => my === routeId);
  updStreak();
}
function updStreak() {
  const n = streak();
  document.getElementById('navStreak').innerHTML = `<b>🔥 ${n}</b>${n % 10 === 1 && n % 100 !== 11 ? 'день' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'дня' : 'дней'} подряд`;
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
  if (mediaUnlocked) return;
  mediaUnlocked = true;
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
  try {
    const a = new Audio(SILENT_WAV);
    a.loop = true;
    a.setAttribute('playsinline', '');
    a.volume = 0.01;
    a.play().catch(() => { mediaUnlocked = false; });
  } catch { mediaUnlocked = false; }
}
['touchend', 'click', 'keydown'].forEach((t) => document.addEventListener(t, unlockMedia, { capture: true, passive: true }));

window.addEventListener('hashchange', route);
window.addEventListener('kb:progress', updStreak);
route();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
