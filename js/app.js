import { loadLineup, loadCatalog, files, getState, save, songState, streak, toast, esc, ROLES, READINESS, today } from './store.js';
import { renderPlayer } from './player.js';
import { renderLearn } from './learn.js';
import { renderDrums } from './drums.js';
import { renderProgress } from './progress.js';
import { bandReadiness } from './sync.js';
import { unlock, isUnlocked } from './bandlock.js';

const view = document.getElementById('view');
let cleanup = null;

const demoSongs = loadCatalog;
async function allSongs() {
  const [demo, local] = await Promise.all([demoSongs(), files.all().catch(() => [])]);
  return [...demo, ...local.map((f) => ({ id: f.id, title: f.title, artist: f.artist, format: f.format, local: true, added: f.added }))];
}

// ---------- Песни ----------
async function renderSongs() {
  const st = getState();
  const allList = await allSongs();
  const locked = allList.some((x) => x.encrypted) && !(await isUnlocked());
  const songs = locked ? allList.filter((x) => !x.encrypted) : allList;
  const mins = Math.round(st.days[today()] || 0);
  const goal = st.profile.dailyGoal || 20;
  const lineup = await loadLineup();
  const myRole = st.profile.role;
  // «Задание дня»: песня, где моя готовность ниже всего
  const pick = songs
    .map((s) => ({ s, r: songState(s.id).readiness[myRole] ?? 0 }))
    .sort((a, b) => a.r - b.r)[0];
  view.innerHTML = `
    <div class="page-head">
      <div><h1>Песни группы</h1><p class="muted">Табы из Songsterr (Guitar Pro), MusicXML или alphaTex. Партии раскладываются автоматически.</p></div>
      <div class="row">
        <button class="btn primary" id="btnImport">＋ Добавить песню</button>
      </div>
    </div>

    <div class="today">
      <div class="card mission">
        <div class="ring" style="--p:${Math.min(100, (mins / goal) * 100)}"><span>${mins}<small class="muted">/${goal}</small></span></div>
        <div class="grid" style="gap:6px">
          <h2>Сегодня ${mins >= goal ? '— цель выполнена 🔥' : `— ещё ${goal - mins} мин`}</h2>
          ${pick ? `<p class="muted">Задание дня: <b style="color:var(--text)">${esc(pick.s.title)}</b> — ${esc(ROLES.find((r) => r.id === myRole)?.name)}, сейчас «${READINESS[pick.r]}». Включите «Разгон» и пройдите хотя бы 2 ступени.</p>
          <div class="row"><a class="btn small primary" href="#/song/${encodeURIComponent(pick.s.id)}">Начать</a><a class="btn small" href="#/learn">5 мин тренажёр нот</a></div>` : ''}
        </div>
      </div>
      <div class="card grid" style="gap:8px">
        <h2>Кто я в группе</h2>
        ${lineup.members?.length ? `<div class="chips">${lineup.members.map((m) => `<button class="chip role role-${m.role} ${m.id === st.profile.member ? 'on' : ''}" data-member="${m.id}" data-role="${m.role}"><span class="dot role-dot"></span>${esc(m.name)} <span class="small" style="opacity:.7">${esc(m.instrument)}</span></button>`).join('')}</div>` : ''}
        ${lineup.members?.length ? '' : `<div class="chips">${ROLES.map((r) => `<button class="chip role role-${r.id} ${r.id === myRole ? 'on' : ''}" data-role="${r.id}"><span class="dot role-dot"></span>${r.short}</button>`).join('')}</div>`}
        <p class="muted small">Плеер сразу откроет вашу партию, а «Без меня» выключит её — играете поверх группы.</p>
      </div>
    </div>

    ${locked ? `<div class="card grid lock-card" style="margin-bottom:18px">
      <h2>🔒 Табы группы закрыты паролем</h2>
      <p class="muted">Здесь настоящие табы из Songsterr. Введите пароль группы один раз — на этом устройстве он запомнится.</p>
      <form class="row" id="unlockForm"><input type="password" id="bandPass" placeholder="Пароль группы" autocomplete="current-password" style="flex:1;min-width:200px"/><button class="btn primary">Открыть</button></form>
    </div>` : ''}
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

    <div class="row" style="margin:18px 0 10px"><h2>Репертуар</h2><span class="muted small">${songs.length} песен</span></div>
    <div class="song-list">
      ${songs.map((s) => songCard(s)).join('') || '<div class="empty">Пока пусто — добавьте первую песню</div>'}
    </div>
  `;
  view.querySelector('#unlockForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const ok = await unlock(view.querySelector('#bandPass').value);
    if (ok) { toast('Табы группы открыты 🎸'); renderSongs(); } else toast('Неверный пароль');
  });
  const zone = view.querySelector('#importZone');
  view.querySelector('#btnImport').onclick = () => { zone.hidden = false; zone.scrollIntoView({ behavior: 'smooth' }); };
  view.querySelector('#closeImport').onclick = () => (zone.hidden = true);
  view.querySelector('#fileInput').onchange = (e) => importFiles([...e.target.files]);
  ['dragenter', 'dragover'].forEach((t) => view.addEventListener(t, (e) => { e.preventDefault(); zone.hidden = false; zone.classList.add('drag'); }));
  view.addEventListener('dragleave', (e) => { if (!view.contains(e.relatedTarget)) zone.classList.remove('drag'); });
  view.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('drag'); importFiles([...e.dataTransfer.files]); });
  view.querySelector('#btnUrl').onclick = async () => {
    const url = view.querySelector('#urlInput').value.trim();
    if (!url) return;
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
  view.querySelectorAll('.today .chip.role').forEach((c) => (c.onclick = () => {
    st.profile.role = c.dataset.role;
    st.profile.member = c.dataset.member || null;
    if (c.dataset.member && st.sync && !st.sync.member) st.sync.member = c.textContent.trim();
    save();
    renderSongs();
  }));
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

async function openSong(id) {
  const demo = (await demoSongs()).find((s) => s.id === id);
  if (demo?.encrypted && !(await isUnlocked())) {
    toast('Сначала введите пароль группы');
    location.hash = '#/songs';
    return null;
  }
  const lineup = await loadLineup();
  if (demo) return renderPlayer(view, { ...demo, parts: lineup.songs?.[demo.id] || null, members: lineup.members || [] });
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
async function route() {
  if (cleanup) { try { cleanup(); } catch {} cleanup = null; }
  const [, page = 'songs', arg] = (location.hash || '#/songs').split('/');
  document.querySelectorAll('.nav-link').forEach((a) => a.classList.toggle('active', a.dataset.route === (page === 'song' ? 'songs' : page)));
  view.innerHTML = '';
  window.scrollTo(0, 0);
  if (page === 'song') cleanup = await openSong(decodeURIComponent(arg || ''));
  else if (page === 'learn') cleanup = renderLearn(view, arg);
  else if (page === 'drums') cleanup = renderDrums(view);
  else if (page === 'progress') cleanup = renderProgress(view);
  else await renderSongs();
  updStreak();
}
function updStreak() {
  const n = streak();
  document.getElementById('navStreak').innerHTML = `<b>🔥 ${n}</b>${n % 10 === 1 && n % 100 !== 11 ? 'день' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'дня' : 'дней'} подряд`;
}
window.addEventListener('hashchange', route);
window.addEventListener('kb:progress', updStreak);
route();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
