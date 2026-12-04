import { loadLineup, loadCatalog, files, getState, save, songState, streak, toast, esc, ROLES, READINESS, today } from './store.js';
import { renderPlayer } from './player.js';
import { renderLearn } from './learn.js';
import { renderDrums } from './drums.js';
import { renderTuner } from './tuner.js';
import { isLeader, renderLeader, uploadSong, uploadTargets, applyTransfer, transferLink } from './leader.js';
import { parseInvite, joinSpace, hasSpaces, mySpace } from './spaces.js';
import { unlock, isUnlocked, rememberInvite, pendingInvite, lastError } from './bandlock.js';

const view = document.getElementById('view');
let cleanup = null;

const demoSongs = loadCatalog;
async function allSongs() {
  const [demo, local] = await Promise.all([demoSongs(), files.all().catch(() => [])]);
  const ids = new Set(demo.map((x) => x.id));
  // песня, добавленная руководителем, хранится локально, пока не появится в общем списке
  local.filter((f) => ids.has(f.id)).forEach((f) => files.del(f.id).catch(() => {}));
  return [...demo, ...local.filter((f) => !ids.has(f.id)).map((f) => ({ id: f.id, title: f.title, artist: f.artist, format: f.format, local: !f.band, uploading: !!f.band, added: f.added, space: f.space, spaceName: f.spaceName, personal: !!f.space }))];
}

// Любая ссылка: приглашение группы, личная (s.…), мастер-ссылка руководителя или перенос на значок (t.…)
async function acceptInvite(text) {
  const t = String(text || '').trim();
  const tm = /(?:^|#\/join\/)t\.([A-Za-z0-9_-]+)/.exec(t);
  if (tm) {
    let d;
    try { d = applyTransfer(tm[1]); } catch { return { ok: false, msg: 'Ссылка для переноса повреждена — скопируйте её снова' }; }
    if (d.b && !(d.f && (await isUnlocked()))) { rememberInvite(d.b); await unlock(d.b).catch(() => false); d.added++; }
    if (d.f) return { ok: true, quiet: !d.added, msg: 'Значок готов: песни открыты ✓' };
    return { ok: true, msg: 'Перенесено: табы группы' + (d.t ? ', режим руководителя' : '') + (Object.keys(d.k || {}).length ? ', личные песни' : '') + ' ✓' };
  }
  const inv = parseInvite(t);
  if (inv) {
    const r = await joinSpace(inv);
    if (r.ok === false) return { ok: false, msg: 'Ссылка не подошла — возможно, её отозвали. Попросите новую.' };
    return { ok: true, msg: r.master ? `Мастер-ссылка: ваши песни и ссылки людей (${r.people}) восстановлены 🗝` : r.ok ? 'Готово! Ваши песни открыты 🎸' : 'Нет интернета — песни появятся, когда будет сеть' };
  }
  rememberInvite(t); // запомним, даже если сейчас нет сети — проверим, как появится
  const ok = await unlock(t).catch(() => false);
  if (ok) precacheBand();
  return { ok, msg: ok ? 'Табы группы открыты 🎸' : lastError === 'offline' || !navigator.onLine ? 'Нет интернета. Подключитесь и попробуйте ещё раз.' : lastError === 'nodata' ? 'Сайт не ответил. Попробуйте ещё раз через минуту.' : 'Ссылка не подошла. Скопируйте её целиком из закрепа в чате группы.' };
}

// ---------- Песни ----------
const HOME_PREP = 'kb-home-prep';
const isStandalone = () => !!navigator.standalone || matchMedia('(display-mode: standalone)').matches;
async function renderSongs(alive = () => true, { homeReady = false } = {}) {
  const st = getState();
  // всё нужное грузим параллельно, а не по очереди
  const [allList, unlockedNow, lineupPre] = await Promise.all([allSongs(), isUnlocked(), loadLineup()]);
  const bandLocked = allList.some((x) => x.encrypted) && !unlockedNow;
  const mine = hasSpaces();
  const locked = bandLocked && !mine; // человек только с личными песнями не видит замок группы
  if (!alive()) return;
  if (!bandLocked && allList.some((x) => x.encrypted)) precacheBand();
  const visible = bandLocked ? allList.filter((x) => !x.encrypted) : allList;
  const songs = visible.filter((x) => x.category !== 'riff' && x.category !== 'solo' && !x.personal);
  // личные песни — по пространствам: сначала «Только я», потом люди
  const groups = new Map();
  visible.filter((x) => x.personal).sort((a, b) => (b.space === mySpace()) - (a.space === mySpace())).forEach((x) => {
    if (!groups.has(x.space)) groups.set(x.space, { name: x.spaceName || 'Личные', list: [] });
    groups.get(x.space).list.push(x);
  });
  const showBand = !bandLocked || songs.length || !groups.size;
  const bandHtml = showBand ? `<div class="row" style="margin:18px 0 10px"><h2>${groups.size ? 'Группа' : 'Репертуар'}</h2><span class="muted small">${plural(songs.length)}</span></div>
    <div class="song-list">
      ${songs.map((s) => songCard(s)).join('') || '<div class="empty">Пока пусто — добавьте первую песню</div>'}
    </div>` : '';
  // iPhone/iPad в Safari (не со значка): у значка своя память, поэтому ключи «зашиваем» в его адрес
  const homeTip = homeReady || (/iPhone|iPad/.test(navigator.userAgent) && !isStandalone() && !localStorage.getItem('kb-home-tip-off'));
  let last = null;
  try { last = JSON.parse(localStorage.getItem('kb-last') || 'null'); } catch {}
  if (last && !visible.some((x) => x.id === last.id)) last = null;
  view.innerHTML = `
    <div class="page-head">
      <div><h1>${bandLocked && groups.size ? 'Мои песни' : 'Песни группы'}</h1><p class="muted">Настоящие табы: каждая партия отдельно, с аккордами и грифом.</p></div>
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
    ${homeTip && (!locked || groups.size) ? `<div class="card grid home-tip" id="homeTip">
      <div class="row"><h2>📲 Поставить на экран «Домой»</h2><span class="spacer"></span><button class="btn small ghost" id="homeTipX" title="Скрыть">✕</button></div>
      <p class="muted small">Значок откроется сразу с вашими песнями — ссылку вставлять не придётся.</p>
      ${homeReady ? '<p class="home-ready">✅ Готово — ключи в адресе страницы.</p>' : '<button class="btn primary" id="homePrep" style="min-height:48px">📲 Подготовить значок</button>'}
      <p class="small" id="homeMsg" ${homeReady ? '' : 'hidden'}>Теперь внизу Safari нажмите <b>«Поделиться» ⬆</b> → <b>«На экран Домой»</b> → <b>«Добавить»</b>. Через минуту адрес страницы вернётся к обычному.<br><span class="muted">В адресе сейчас ваши ключи — не отправляйте эту страницу никому через «Поделиться».</span></p>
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
        <li>Выберите, для кого песня, и нажмите кнопку ниже.</li>
      </ol>
      <label class="up-for">Для кого: <select id="upFor"><option value="band">Вся группа</option></select></label>
      <label class="btn primary add-file">📂 Выбрать файл с песней<input type="file" id="fileInput" accept=".gp,.gp3,.gp4,.gp5,.gpx,.gp7,.musicxml,.xml,.mxl,.tex,.txt" multiple hidden/></label>
      <p class="muted small" id="upHint">Песня зашифруется ключом группы и появится у всех через 1–2 минуты. Потом спрошу, кто что играет.</p>
      <p class="small" id="upMsg"></p>
    </div>` : ''}

    ${bandLocked ? '' : bandHtml}
    ${[...groups.values()].map((g) => `
    <div class="row" style="margin:18px 0 10px"><h2>${g.name === 'Только я' ? '🔒 Только я' : '👤 ' + esc(g.name)}</h2><span class="muted small">${plural(g.list.length)}</span></div>
    <div class="song-list">${g.list.map((s) => songCard(s)).join('')}</div>`).join('')}
    ${bandLocked ? bandHtml : ''}
    ${!locked ? `<details class="more-invite"><summary class="muted small">🔑 Есть ещё ссылка-приглашение?</summary>
      <form class="row" id="moreForm"><input type="text" id="morePass" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Вставьте ссылку" autocomplete="off" style="flex:1;min-width:200px"/><button class="btn">Открыть</button></form>
      <p class="small" id="moreMsg"></p></details>` : ''}
  `;
  view.querySelector('#homeTipX')?.addEventListener('click', () => { localStorage.setItem('kb-home-tip-off', '1'); view.querySelector('#homeTip').remove(); });
  view.querySelector('#homePrep')?.addEventListener('click', () => {
    // iPhone берёт для значка адрес, с которым страница загрузилась, — перезагружаем её по адресу с ключами
    // (при запуске со значка они только дополняют недостающее, ничего не затирают)
    sessionStorage.setItem(HOME_PREP, String(Date.now()));
    location.replace(transferLink({ fill: true }));
    location.reload();
  });
  view.querySelector('#moreForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const m = view.querySelector('#moreMsg');
    m.textContent = 'Проверяю…';
    const r = await acceptInvite(view.querySelector('#morePass').value);
    m.textContent = r.msg;
    if (r.ok) { toast(r.msg); renderSongs(); }
  });
  const tryUnlock = async (text) => {
    const msg = view.querySelector('#unlockMsg');
    msg.style.color = 'var(--muted)';
    msg.textContent = 'Проверяю…';
    const r = await acceptInvite(text);
    if (r.ok) { toast(r.msg); renderSongs(); return; }
    msg.style.color = 'var(--bad)';
    msg.textContent = r.msg;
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
    const sel = view.querySelector('#upFor');
    uploadTargets().then((ts) => { if (ts.length > 1) sel.innerHTML = ts.map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join(''); else sel.closest('label').hidden = true; });
    sel.onchange = () => { view.querySelector('#upHint').textContent = sel.value === 'band' ? 'Песня зашифруется ключом группы и появится у всех через 1–2 минуты. Потом спрошу, кто что играет.' : `Песню увидит только «${sel.selectedOptions[0].text}» — участники группы её не видят.`; };
  }

  view.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async (e) => {
    e.preventDefault(); e.stopPropagation();
    if (!confirm('Удалить песню с этого устройства?')) return;
    await files.del(b.dataset.del);
    renderSongs();
  }));
}
const plural = (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'песня' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'песни' : 'песен'}`;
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
    const sel = view.querySelector('#upFor');
    const target = sel?.value || 'band';
    const { entry, bytes } = await uploadSong(f, target, step);
    // локальная копия — чтобы сразу открыть песню, пока сайт обновляется
    const personal = target !== 'band';
    await files.put({ id: entry.id, title: entry.title, artist: entry.artist, format: 'binary', data: bytes.buffer, band: true, added: Date.now(), ...(personal ? { space: target, spaceName: target === mySpace() ? 'Только я' : sel.selectedOptions[0].text } : {}) });
    toast(personal ? `«${entry.title}» добавлена: ${sel.selectedOptions[0].text}` : `«${entry.title}» добавлена для всей группы`);
    location.hash = '#/song/' + encodeURIComponent(entry.id) + (personal ? '' : '/lineup');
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
  return renderPlayer(view, { ...rec, personal: !!rec.space, startMode: mode, parts: lineup.songs?.[rec.id] || null, members: lineup.members || [] }, async (title, artist) => {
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
  let homeReady = false;
  if (page === 'join') {
    const invite = decodeURIComponent(arg || '');
    // «Подготовить значок»: страница только что загружена по адресу с ключами — iPhone возьмёт для значка
    // именно адрес загрузки, поэтому оставляем его в строке на минуту
    homeReady = /^t\./.test(invite) && !isStandalone() && Date.now() - (+sessionStorage.getItem(HOME_PREP) || 0) < 120000;
    // ссылка-приглашение: .../#/join/<ключ> — открываем песни и убираем ключ из адресной строки
    if (!homeReady) history.replaceState(null, '', location.pathname + '#/songs');
    view.innerHTML = '<div class="boot">Открываю песни…</div>';
    const r = await acceptInvite(invite);
    if (!r.quiet && !homeReady) toast(r.ok && !/^t\.|^s\./.test(invite) ? 'Добро пожаловать! ' + r.msg : r.msg);
    if (!homeReady) return route();
    if (my !== routeId) return;
    setTimeout(() => { if (/#\/join\//.test(location.hash)) history.replaceState(null, '', location.pathname + '#/songs'); }, 60000);
    view.innerHTML = '';
    return renderSongs(() => my === routeId, { homeReady: true });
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
  else if (page === 'leader') renderLeader(view, arg, mode);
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
    const urls = ['songs/band/index.json', 'songs/band/meta.json', 'songs/band/lineup.json', 'vendor/alphatab/soundfont/sonivox.sf2', ...list.map((x) => x.file + (x.rev ? `?v=${x.rev}` : ''))]; // rev — табы обновились, качаем заново
    const c = await caches.open('kb-songs');
    // табы (.enc) не меняются без смены их списка — докачиваем только то, чего ещё нет
    await Promise.all(urls.map(async (u) => {
      if (/\.(enc|sf2)(\?|$)/.test(u)) { if (await caches.match(u)) return; }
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
