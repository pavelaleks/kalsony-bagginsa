// Режим руководителя: добавление песен для всей группы прямо с телефона и распределение партий.
// Песня шифруется ключом группы и выкладывается в репозиторий через GitHub API (ключ доступа — только на телефоне руководителя).
import { esc, toast, setLineupCache, loadLineup, loadCatalog } from './store.js';
import { encryptForBand, bandPass } from './bandlock.js';
import { getKeys, addKey, dropKey, mySpace, setMySpace, newId, newKey, inviteLink, encJson, decJson, encryptWith, VAULT } from './spaces.js';

const REPO = 'pavelaleks/kalsony-bagginsa';
const BRANCH = 'main';
const TOKEN_KEY = 'kb-gh-token';

export const isLeader = () => !!localStorage.getItem(TOKEN_KEY);
const token = () => localStorage.getItem(TOKEN_KEY) || '';

async function gh(path, opts = {}) {
  const r = await fetch(`https://api.github.com/repos/${REPO}${path ? '/' + path : ''}`, {
    ...opts,
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token()}`, 'X-GitHub-Api-Version': '2022-11-28', ...(opts.headers || {}) },
  });
  if (!r.ok) {
    const t = await r.text().catch(() => '');
    throw new Error(r.status === 401 ? 'Ключ GitHub недействителен или истёк' : r.status === 403 || r.status === 404 ? 'У ключа нет доступа к репозиторию (нужно «Contents: Read and write»)' : `GitHub ${r.status}: ${t.slice(0, 120)}`);
  }
  return r.status === 204 ? null : r.json();
}
const toB64 = (bytes) => {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(s);
};
const utf8B64 = (str) => toB64(new TextEncoder().encode(str));
const fromB64Utf8 = (b) => new TextDecoder().decode(Uint8Array.from(atob(b.replace(/\n/g, '')), (c) => c.charCodeAt(0)));

async function getJson(path) {
  const f = await gh(`contents/${path}?ref=${BRANCH}`);
  return { sha: f.sha, data: JSON.parse(fromB64Utf8(f.content)) };
}
async function putFile(path, b64content, message, sha) {
  return gh(`contents/${path}`, { method: 'PUT', body: JSON.stringify({ message, content: b64content, branch: BRANCH, ...(sha ? { sha } : {}) }) });
}

// Транслитерация для id песни
const TR = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya' };
const slug = (s) => String(s).toLowerCase().split('').map((c) => TR[c] ?? c).join('').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'song';

// Чтение файла песни: ноты, название, исполнитель
async function readSong(file, onStep) {
  onStep('Читаю файл…');
  const bytes = new Uint8Array(await file.arrayBuffer());
  let score;
  try {
    score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(bytes, new alphaTab.Settings());
  } catch {
    throw new Error('Это не похоже на файл Guitar Pro / MusicXML');
  }
  const base = file.name.replace(/\.[^.]+$/, '').replace(/-\d{2}-\d{2}-\d{4}$/, '');
  const [fa, ft] = base.includes('-') ? [base.split('-')[0], base.split('-').slice(1).join('-')] : ['', base];
  const title = (score.title || ft || base).trim();
  const artist = (score.artist || fa || '').trim();
  return { bytes, score, title, artist };
}

// Загрузка песни: target = 'band' (вся группа) или id личного пространства
export async function uploadSong(file, target, onStep = () => {}) {
  if (target && target !== 'band') return uploadSongForSpace(file, target, onStep);
  const { bytes, score, title, artist } = await readSong(file, onStep);
  onStep('Проверяю общий список…');
  const idx = await getJson('songs/band/index.json');
  let id = slug(`${artist}-${title}`);
  if (idx.data.some((x) => x.id === id)) {
    if (!confirm(`«${title}» уже есть в общем списке. Заменить файл?`)) throw new Error('Отменено');
  }
  onStep('Шифрую ключом группы…');
  const enc = await encryptForBand(bytes);
  onStep('Выкладываю табы…');
  let encSha;
  try { encSha = (await gh(`contents/songs/band/${id}.enc?ref=${BRANCH}`)).sha; } catch {}
  await putFile(`songs/band/${id}.enc`, toB64(enc), `Песня: ${artist} — ${title}`, encSha);
  onStep('Добавляю в общий список…');
  const entry = {
    id, title, artist, file: `songs/band/${id}.enc`, format: 'binary', encrypted: true, source: 'Songsterr',
    tempo: Math.round(score.tempo || 0) || undefined, added: new Date().toISOString().slice(0, 10),
  };
  // список могли поменять — берём свежий sha прямо перед записью
  const fresh = await getJson('songs/band/index.json');
  const list = fresh.data.filter((x) => x.id !== id);
  list.unshift(entry);
  await putFile('songs/band/index.json', utf8B64(JSON.stringify(list, null, 2) + '\n'), `Список песен: + ${title}`, fresh.sha);
  return { entry, bytes };
}

// Убрать песню из общего списка (файл табов удаляется, состав по ней тоже)
export async function removeSongFromBand(id) {
  const idx = await getJson('songs/band/index.json');
  const entry = idx.data.find((x) => x.id === id);
  if (!entry) throw new Error('Песни уже нет в общем списке');
  await putFile('songs/band/index.json', utf8B64(JSON.stringify(idx.data.filter((x) => x.id !== id), null, 2) + '\n'), `Список песен: − ${entry.title}`, idx.sha);
  try {
    const f = await gh(`contents/${entry.file}?ref=${BRANCH}`);
    await gh(`contents/${entry.file}`, { method: 'DELETE', body: JSON.stringify({ message: `Удалена песня: ${entry.title}`, sha: f.sha, branch: BRANCH }) });
  } catch {}
  try {
    const lu = await getJson('songs/band/lineup.json');
    if (lu.data.songs?.[id]) {
      delete lu.data.songs[id];
      await putFile('songs/band/lineup.json', utf8B64(JSON.stringify(lu.data, null, 2) + '\n'), `Состав: − ${entry.title}`, lu.sha);
      setLineupCache(lu.data);
    }
  } catch {}
  return entry;
}

// Сохранить распределение партий песни в общий состав (songs/band/lineup.json)
export async function saveLineup(songId, parts) {
  const cur = await getJson('songs/band/lineup.json');
  cur.data.songs ||= {};
  if (parts.length) cur.data.songs[songId] = parts;
  else delete cur.data.songs[songId];
  await putFile('songs/band/lineup.json', utf8B64(JSON.stringify(cur.data, null, 2) + '\n'), `Кто что играет: ${songId}`, cur.sha);
  setLineupCache(cur.data); // у руководителя — сразу, у остальных — после обновления сайта (1–2 мин)
  return cur.data;
}

// Отрезки партии по реальным нотам: такты, где дорожка звучит (паузы в 2+ такта делят отрезок)
export function autoSegments(score, track, from, to, member) {
  const st = score.tracks[track]?.staves[0];
  if (!st) return [];
  const has = (i) => st.bars[i]?.voices.some((v) => v.beats.some((b) => b.notes.length));
  const sectionAt = (i) => {
    for (let k = i; k >= 0; k--) if (score.masterBars[k]?.section) return score.masterBars[k].section.text || '';
    return '';
  };
  const out = [];
  let cur = null, gap = 0;
  for (let i = from - 1; i <= to - 1 && i < st.bars.length; i++) {
    if (has(i)) {
      if (cur && gap <= 1) cur.to = i + 1;
      else { cur = { member, track, from: i + 1, to: i + 1, note: sectionAt(i) }; out.push(cur); }
      gap = 0;
    } else gap++;
  }
  return out;
}

// Окно «Кто что играет»
export async function openLineupEditor({ score, songId, title, prettyTrack, roles, onSaved }) {
  const lineup = await loadLineup();
  const members = lineup.members || [];
  const cur = lineup.songs?.[songId] || [];
  const bars = score.masterBars.length;
  const trackOpts = (sel) => `<option value="">— не играет</option>` + score.tracks.map((t, i) => {
    const p = prettyTrack(t.name, roles[i]);
    return `<option value="${i}" ${String(sel) === String(i) ? 'selected' : ''}>${esc(p.title)}${p.who ? ' · ' + esc(p.who) : ''}</option>`;
  }).join('');
  const rows = members.map((m) => {
    const segs = cur.filter((p) => p.member === m.id);
    const first = segs[0]?.track ?? '';
    const sw = segs.find((p) => p.track !== first);
    return `<div class="lu-row" data-m="${m.id}">
      <b>${esc(m.name)}</b>
      <select class="lu-t1">${trackOpts(first)}</select>
      <details ${sw ? 'open' : ''}><summary class="muted small">+ переход на другую дорожку</summary>
        <div class="row">с такта <input type="number" class="lu-from" min="2" max="${bars}" value="${sw?.from || ''}" style="width:80px"/> → <select class="lu-t2">${trackOpts(sw?.track ?? '')}</select></div>
      </details>
    </div>`;
  }).join('');
  const ov = document.createElement('div');
  ov.className = 'lu-overlay';
  ov.innerHTML = `<div class="card lu-box">
    <div class="row"><h2>Кто что играет</h2><span class="spacer"></span><button class="btn small ghost" data-act="x">✕</button></div>
    <p class="muted small">${esc(title)}. Такты, где партия молчит, посчитаются сами по нотам.</p>
    ${rows}
    <div class="row"><button class="btn primary" data-act="save" style="flex:1;min-height:48px">Сохранить для всей группы</button></div>
    <p class="muted small" id="luMsg"></p>
  </div>`;
  document.body.appendChild(ov);
  const close = () => ov.remove();
  ov.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'x' || e.target === ov) return close();
    if (act !== 'save') return;
    const parts = [];
    ov.querySelectorAll('.lu-row').forEach((row) => {
      const m = row.dataset.m;
      const t1 = row.querySelector('.lu-t1').value;
      const t2 = row.querySelector('.lu-t2').value;
      const from = +row.querySelector('.lu-from').value || 0;
      if (t1 === '') return;
      if (t2 !== '' && from > 1 && from <= bars) {
        parts.push(...autoSegments(score, +t1, 1, from - 1, m), ...autoSegments(score, +t2, from, bars, m));
      } else parts.push(...autoSegments(score, +t1, 1, bars, m));
    });
    const msg = ov.querySelector('#luMsg');
    msg.textContent = 'Сохраняю…';
    try {
      await saveLineup(songId, parts);
      toast('Партии сохранены — у группы обновится через 1–2 минуты');
      close();
      onSaved?.();
    } catch (err) {
      msg.textContent = err.message;
    }
  });
}

// Страница входа в режим руководителя: #/leader
export function renderLeader(view, arg, sub) {
  const on = isLeader();
  if (on && arg === 'p' && sub) return renderPerson(view, sub);
  view.innerHTML = `
    <div class="page-head learn-head"><a class="btn ghost small back" href="#/songs">←</a><div><h1>Режим руководителя</h1></div></div>
    <div class="card grid">
      ${on ? `<p>✅ Режим руководителя включён на этом устройстве. Эта страница видна только вам.</p>` : `
      <p>Один раз создайте на GitHub ключ доступа к репозиторию приложения:</p>
      <ol class="add-steps">
        <li>Откройте <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">github.com → Fine-grained token</a> (войдите в свой аккаунт GitHub).</li>
        <li><b>Token name</b>: «Кальсоны — телефон». <b>Expiration</b>: 1 год.</li>
        <li><b>Repository access</b>: Only select repositories → <b>kalsony-bagginsa</b>.</li>
        <li><b>Permissions → Repository permissions → Contents</b>: <b>Read and write</b>.</li>
        <li>Нажмите <b>Generate token</b>, скопируйте ключ (начинается с github_pat_) и вставьте сюда:</li>
      </ol>
      <input type="password" id="ldToken" placeholder="github_pat_…" autocomplete="off" autocapitalize="off" spellcheck="false"/>
      <button class="btn primary" id="ldSave" style="min-height:48px">Проверить и включить</button>
      <p class="muted small">Ключ хранится только на этом телефоне. Он даёт доступ только к этому репозиторию.</p>`}
      <p class="small" id="ldMsg"></p>
    </div>
    ${on ? `
    <div class="card grid">
      <h2>Люди и личные песни</h2>
      <div id="ldPeople" class="grid" style="gap:10px"><p class="muted small">Загружаю…</p></div>
    </div>
    <div class="card grid">
      <h2>Песни группы</h2>
      <div id="ldSongs" class="grid" style="gap:8px"><p class="muted small">Загружаю…</p></div>
      <a class="btn primary" href="#/songs" style="min-height:48px">＋ Добавить песню</a>
    </div>
    <div class="card grid">
      <h2>📲 Значок на экране «Домой»</h2>
      <p class="muted small">На iPhone значок «Домой» — отдельное приложение со своей памятью: ключи из Safari туда не переходят. Проще всего: в Safari на странице «Песни» нажмите «📲 Подготовить значок», затем «Поделиться» → «На экран Домой» — значок сразу откроется с табами, режимом руководителя и личными песнями.</p>
      <p class="muted small">Если значок уже стоит и просит ссылку: нажмите кнопку ниже, откройте приложение со значка и на экране с замком нажмите «📋 Вставить ссылку и открыть».</p>
      <button class="btn primary" id="ldTransfer" style="min-height:48px">📋 Скопировать ссылку для переноса</button>
      <p class="muted small">В этой ссылке ваш ключ GitHub — вставляйте только в своё приложение, никому не пересылайте.</p>
    </div>
    <div class="card grid leader-help">
      <h2>Как пользоваться</h2>
      <h3>Добавить песню</h3>
      <ol class="add-steps">
        <li>На Songsterr откройте песню → «⋯» (внизу справа) → «Скачать таб» → <b>Guitar Pro</b>. Файл сохранится в «Загрузки» / «Файлы».</li>
        <li>В приложении: «Песни» → <b>«＋ Добавить песню»</b> → выберите файл.</li>
        <li>Песня шифруется ключом группы и выкладывается. У вас она открывается сразу, у остальных появится через <b>1–2 минуты</b> (им достаточно открыть приложение заново).</li>
        <li>Сразу откроется окно <b>«Кто что играет»</b> — выберите дорожку каждому и нажмите «Сохранить для всей группы».</li>
      </ol>
      <h3>Кто что играет</h3>
      <ul class="add-steps">
        <li>Для каждого участника выберите дорожку из таба (подписи вида «Соло-гитара · Tony Iommi»). «— не играет» — если человек в песне не участвует.</li>
        <li>Если по ходу песни человек переходит на другую дорожку (как Виталя в «Спокойной ночи» на соло с 89-го такта) — раскройте «+ переход на другую дорожку» и укажите такт.</li>
        <li>Такты, где партия молчит, считаются сами — поэтому у каждого будет «выход через N тактов» и «Без меня».</li>
        <li>Поменять распределение — кнопка <b>👥</b> в шапке песни или «👥 Партии» в списке выше.</li>
      </ul>
      <h3>Убрать песню</h3>
      <p class="muted">«🗑 Убрать» в списке выше удаляет песню и её распределение у всех. Вернуть — просто загрузите файл снова.</p>
      <h3>Если что-то не так</h3>
      <ul class="add-steps">
        <li><b>«Ключ GitHub недействителен или истёк»</b> — создайте новый ключ (как в первый раз) и вставьте его здесь, выключив и снова включив режим.</li>
        <li><b>«Нет ключа группы на этом устройстве»</b> — откройте на этом телефоне ссылку-приглашение из чата.</li>
        <li><b>Песня не появилась у остальных</b> — подождите 2 минуты и попросите полностью закрыть и открыть приложение.</li>
        <li><b>Файл «не похож на Guitar Pro»</b> — на Songsterr выбирайте именно формат Guitar Pro (не MIDI/MP3).</li>
        <li>Не публикуйте ключ GitHub и ссылку на эту страницу. Если ключ утёк — удалите его на GitHub (Settings → Personal access tokens) и создайте новый.</li>
      </ul>
    </div>
    <div class="card grid">
      <button class="btn" id="ldOff">Выключить режим руководителя на этом устройстве</button>
    </div>` : ''}`;
  if (on) { renderSongsList(view); renderPeople(view); }
  view.querySelector('#ldTransfer')?.addEventListener('click', async () => toast((await copyText(transferLink())) ? 'Скопировано — вставьте в приложении со значка' : 'Не получилось скопировать'));
  view.querySelector('#ldOff')?.addEventListener('click', () => {
    if (!confirm('Выключить режим руководителя на этом устройстве? Ключ GitHub будет забыт.')) return;
    localStorage.removeItem(TOKEN_KEY); toast('Режим руководителя выключен'); renderLeader(view);
  });
  view.querySelector('#ldSave')?.addEventListener('click', async () => {
    const t = view.querySelector('#ldToken').value.trim();
    const msg = view.querySelector('#ldMsg');
    if (!t) return;
    msg.textContent = 'Проверяю…';
    localStorage.setItem(TOKEN_KEY, t);
    try {
      const repo = await gh('');
      if (!repo.permissions?.push) throw new Error('У ключа нет права записи (Contents: Read and write)');
      toast('Режим руководителя включён');
      location.hash = '#/songs';
    } catch (err) {
      localStorage.removeItem(TOKEN_KEY);
      msg.style.color = 'var(--bad)';
      msg.textContent = err.message;
    }
  });
}

async function renderSongsList(view) {
  const el = view.querySelector('#ldSongs');
  if (!el) return;
  const songs = (await loadCatalog()).filter((x) => x.encrypted || x.source === 'Songsterr' || (x.space && x.space === mySpace()));
  const lineup = await loadLineup();
  el.innerHTML = songs.length ? songs.map((x) => `
    <div class="ld-song" data-id="${esc(x.id)}">
      <div class="ld-info"><b>${esc(x.title)}</b><small class="muted">${esc(x.artist || '')}${x.space ? ' · 🔒 только я' : ''}${x.category === 'riff' ? ' · рифф' : x.category === 'solo' ? ' · соло' : ''}${x.space ? '' : lineup.songs?.[x.id] ? ' · партии распределены' : x.category === 'riff' || x.category === 'solo' ? '' : ' · <span style="color:var(--accent)">партии не распределены</span>'}</small></div>
      ${x.space ? `<a class="btn small" href="#/song/${encodeURIComponent(x.id)}">▶</a>` : `<a class="btn small" href="#/song/${encodeURIComponent(x.id)}/lineup">👥 Партии</a>`}
      <button class="btn small ghost" data-del="${esc(x.id)}" ${x.space ? `data-space="${x.space}" data-sid="${esc(x.sid)}"` : ''}>🗑</button>
    </div>`).join('') : '<p class="muted">Пока нет песен</p>';
  el.onclick = async (e) => {
    const b = e.target.closest('[data-del]');
    if (!b) return;
    const title = b.closest('.ld-song').querySelector('b').textContent;
    if (!confirm(b.dataset.space ? `Убрать «${title}»?` : `Убрать «${title}» у всей группы?`)) return;
    b.disabled = true;
    if (b.dataset.space) {
      try { await removeSpaceSong(b.dataset.space, b.dataset.sid); toast('Убрано'); b.closest('.ld-song').remove(); } catch (err) { toast(err.message); b.disabled = false; }
      return;
    }
    try {
      await removeSongFromBand(b.dataset.del);
      toast(`«${title}» убрана — у группы исчезнет через 1–2 минуты`);
      b.closest('.ld-song').remove();
    } catch (err) {
      toast(err.message);
      b.disabled = false;
    }
  };
}

// ---------- Личные пространства (только руководитель) ----------
const fromB64Bytes = (b) => Uint8Array.from(atob(b.replace(/\n/g, '')), (c) => c.charCodeAt(0));
async function getEnc(path, key) {
  const f = await gh(`contents/${path}?ref=${BRANCH}`);
  return { sha: f.sha, data: await decJson(key, fromB64Bytes(f.content)) };
}
async function shaOf(path) {
  try { return (await gh(`contents/${path}?ref=${BRANCH}`)).sha; } catch { return undefined; }
}
async function putEnc(path, key, obj, message, sha) {
  return putFile(path, toB64(await encJson(key, obj)), message, sha);
}
const myKey = () => getKeys()[mySpace()];

// Сейф: { me, people: [{ space, name, key, added }] }
export async function loadVault() {
  if (!mySpace() || !myKey()) return null;
  try { return await getEnc(VAULT, myKey()); }
  catch (e) { if (/GitHub 404|нет доступа/.test(e.message)) return { sha: undefined, data: { me: mySpace(), people: [] } }; throw e; }
}
export async function vaultExists() { return !!(await shaOf(VAULT)); }
// Первый вход: создаём «Только я» и сейф
export async function createMySpace() {
  const space = newId(), key = newKey();
  await putEnc(`songs/s/${space}/index.enc`, key, { name: 'Только я', songs: [] }, 'Личное пространство');
  const sha = await shaOf(VAULT);
  await putEnc(VAULT, key, { me: space, people: [] }, 'Сейф ссылок', sha);
  addKey(space, key);
  setMySpace(space);
}
export async function addPerson(name) {
  const space = newId(), key = newKey();
  await putEnc(`songs/s/${space}/index.enc`, key, { name, songs: [] }, 'Новое пространство');
  const fresh = await loadVault();
  fresh.data.people = [...(fresh.data.people || []), { space, name, key, added: new Date().toISOString().slice(0, 10) }];
  await putEnc(VAULT, myKey(), fresh.data, 'Сейф ссылок: + человек', fresh.sha);
  addKey(space, key);
  return { space, key, name };
}
export async function removePerson(space) {
  const v = await loadVault();
  try {
    const items = await gh(`contents/songs/s/${space}?ref=${BRANCH}`);
    for (const f of items) await gh(`contents/${f.path}`, { method: 'DELETE', body: JSON.stringify({ message: 'Удалено пространство', sha: f.sha, branch: BRANCH }) });
  } catch {}
  v.data.people = (v.data.people || []).filter((p) => p.space !== space);
  await putEnc(VAULT, myKey(), v.data, 'Сейф ссылок: − человек', v.sha);
  dropKey(space);
}
export async function renamePerson(space, name) {
  const v = await loadVault();
  const p = v.data.people.find((x) => x.space === space);
  if (!p) return;
  p.name = name;
  await putEnc(VAULT, myKey(), v.data, 'Сейф ссылок: имя', v.sha);
  const idx = await getEnc(`songs/s/${space}/index.enc`, p.key);
  idx.data.name = name;
  await putEnc(`songs/s/${space}/index.enc`, p.key, idx.data, 'Имя пространства', idx.sha);
}
async function uploadSongForSpace(file, space, onStep) {
  const key = getKeys()[space];
  if (!key) throw new Error('Нет ключа этого пространства на устройстве');
  const { bytes, score, title, artist } = await readSong(file, onStep);
  const sid = slug(`${artist}-${title}`);
  onStep('Шифрую личным ключом…');
  const enc = await encryptWith(key, bytes);
  onStep('Выкладываю табы…');
  const path = `songs/s/${space}/${sid}.enc`;
  await putFile(path, toB64(enc), 'Личная песня', await shaOf(path));
  onStep('Обновляю список…');
  const idx = await getEnc(`songs/s/${space}/index.enc`, key);
  const e = { id: sid, title, artist, file: path, tempo: Math.round(score.tempo || 0) || undefined, added: new Date().toISOString().slice(0, 10) };
  idx.data.songs = [e, ...(idx.data.songs || []).filter((x) => x.id !== sid)];
  await putEnc(`songs/s/${space}/index.enc`, key, idx.data, 'Личный список', idx.sha);
  return { entry: { ...e, id: `p-${space}-${sid}`, personal: true }, bytes };
}
export async function removeSpaceSong(space, sid) {
  const key = getKeys()[space];
  const idx = await getEnc(`songs/s/${space}/index.enc`, key);
  const e = (idx.data.songs || []).find((x) => x.id === sid);
  idx.data.songs = (idx.data.songs || []).filter((x) => x.id !== sid);
  await putEnc(`songs/s/${space}/index.enc`, key, idx.data, 'Личный список', idx.sha);
  if (e) { const sha = await shaOf(e.file); if (sha) await gh(`contents/${e.file}`, { method: 'DELETE', body: JSON.stringify({ message: 'Удалена личная песня', sha, branch: BRANCH }) }); }
}
async function spaceSongs(space) {
  return (await getEnc(`songs/s/${space}/index.enc`, getKeys()[space])).data.songs || [];
}
// Кому можно загрузить песню: для выпадающего списка
export async function uploadTargets() {
  const out = [{ id: 'band', name: 'Вся группа' }];
  if (!mySpace()) return out;
  out.push({ id: mySpace(), name: 'Только я' });
  try { (await loadVault())?.data.people.forEach((p) => out.push({ id: p.space, name: p.name })); } catch {}
  return out;
}

// Перенос на значок «Домой» (у iPhone там отдельная память): все ключи одной ссылкой
const b64u = (str) => toB64(new TextEncoder().encode(str)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
// fill: ссылка «зашита» в значок и срабатывает при каждом его запуске — тогда только дополняем
// недостающее и ничего не перезаписываем (иначе старый ключ GitHub из значка затёр бы новый)
export function transferLink({ fill = false } = {}) {
  const data = { b: bandPass(), t: token(), k: getKeys(), me: mySpace() };
  Object.keys(data).forEach((k) => { if (!data[k] || (typeof data[k] === 'object' && !Object.keys(data[k]).length)) delete data[k]; });
  if (fill) data.f = 1;
  return `${location.origin}${location.pathname}#/join/t.${b64u(JSON.stringify(data))}`;
}
export function applyTransfer(code) {
  const raw = code.replace(/-/g, '+').replace(/_/g, '/');
  const data = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(raw), (c) => c.charCodeAt(0))));
  let added = 0;
  if (data.t && !(data.f && token())) { localStorage.setItem(TOKEN_KEY, data.t); added++; }
  const have = getKeys();
  Object.entries(data.k || {}).forEach(([s, k]) => { if (!(data.f && have[s])) { addKey(s, k); added++; } });
  if (data.me && !(data.f && mySpace())) setMySpace(data.me);
  return { ...data, added };
}

async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch {}
  const ta = Object.assign(document.createElement('textarea'), { value: t });
  document.body.appendChild(ta); ta.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch {}
  ta.remove(); return ok;
}
async function shareText(title, text) {
  if (navigator.share) { try { await navigator.share({ title, text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  if (await copyText(text)) toast('Ссылка скопирована');
}
const linkBox = (link, label) => `<div class="pp-link"><input readonly value="${esc(link)}" onfocus="this.select()"/>
  <div class="row"><button class="btn primary" data-copy="${esc(link)}">📋 Скопировать</button><button class="btn" data-share="${esc(link)}" data-label="${esc(label)}">📤 Отправить</button></div></div>`;
function bindLinks(root) {
  root.querySelectorAll('[data-copy]').forEach((b) => (b.onclick = async () => toast((await copyText(b.dataset.copy)) ? 'Ссылка скопирована' : 'Не получилось — выделите и скопируйте вручную')));
  root.querySelectorAll('[data-share]').forEach((b) => (b.onclick = () => shareText(b.dataset.label, b.dataset.share)));
}

// Карточка «Люди» в кабинете
async function renderPeople(view) {
  const el = view.querySelector('#ldPeople');
  if (!el) return;
  if (!mySpace() || !myKey()) {
    const exists = await vaultExists().catch(() => false);
    el.innerHTML = exists ? `
      <p>Сейф ссылок уже создан, но на этом устройстве нет вашей <b>мастер-ссылки</b>. Откройте её (из «Избранного» Telegram или заметок) — все ссылки людей вернутся.</p>
      <button class="btn" id="ppNew">Начать заново (старые ссылки перестанут работать)</button>`
      : `<p class="muted">Личные песни — только для вас или для отдельных людей вне группы (например, дочери). Каждый видит только свои песни.</p>
      <button class="btn primary" id="ppNew" style="min-height:48px">Включить личные пространства</button>`;
    el.querySelector('#ppNew').onclick = async (e) => {
      if (exists && !confirm('Создать новый сейф? Ссылки, выданные раньше, перестанут работать.')) return;
      e.target.disabled = true; e.target.textContent = 'Создаю…';
      try { await createMySpace(); renderPeople(view); } catch (err) { toast(err.message); e.target.disabled = false; }
    };
    return;
  }
  el.innerHTML = '<p class="muted small">Загружаю…</p>';
  let v;
  try { v = await loadVault(); } catch (err) { el.innerHTML = `<p class="small" style="color:var(--bad)">${esc(err.message)}</p>`; return; }
  const people = v.data.people || [];
  el.innerHTML = `
    <div class="pp-master">
      <b>🗝 Ваша мастер-ссылка</b>
      <p class="muted small">Открывает «Только я» и сейф со ссылками всех людей. <b>Сохраните её себе в «Избранное» Telegram.</b> Новый телефон или очистили браузер — откройте её, и всё вернётся. Никому не пересылайте.</p>
      ${linkBox(inviteLink(mySpace(), myKey()), 'Мастер-ссылка')}
    </div>
    <div class="grid" style="gap:0">${people.map((p) => `
      <a class="ld-song pp-person" href="#/leader/p/${p.space}">
        <div class="ld-info"><b>👤 ${esc(p.name)}</b><small class="muted">приглашение с ${esc(p.added || '')}</small></div>
        <span class="btn small">Открыть →</span>
      </a>`).join('') || '<p class="muted small">Пока никого. Пригласите человека — у него будут только его песни, без песен группы.</p>'}</div>
    <form class="row" id="ppAdd"><input id="ppName" placeholder="Имя (например, Даша)" style="flex:1;min-width:160px" autocomplete="off"/><button class="btn primary">＋ Пригласить</button></form>`;
  bindLinks(el);
  el.querySelector('#ppAdd').onsubmit = async (e) => {
    e.preventDefault();
    const name = el.querySelector('#ppName').value.trim();
    if (!name) return el.querySelector('#ppName').focus();
    e.submitter && (e.submitter.disabled = true);
    try {
      const p = await addPerson(name);
      toast(`${name}: ссылка создана и сохранена в сейф`);
      location.hash = '#/leader/p/' + p.space;
    } catch (err) { toast(err.message); e.submitter && (e.submitter.disabled = false); }
  };
}

// Страница человека: его ссылка (всегда можно скопировать заново) и его песни
async function renderPerson(view, space) {
  view.innerHTML = `<div class="page-head learn-head"><a class="btn ghost small back" href="#/leader">←</a><div><h1 id="ppTitle">…</h1></div></div>
    <div class="card grid" id="ppBody"><p class="muted">Загружаю…</p></div>`;
  const body = view.querySelector('#ppBody');
  let v, p;
  try { v = await loadVault(); p = v?.data.people.find((x) => x.space === space); } catch (err) { body.innerHTML = `<p style="color:var(--bad)">${esc(err.message)}</p>`; return; }
  if (!p) { body.innerHTML = '<p>Такого человека нет в сейфе. <a href="#/leader">К кабинету</a></p>'; return; }
  addKey(p.space, p.key);
  view.querySelector('#ppTitle').textContent = '👤 ' + p.name;
  const link = inviteLink(p.space, p.key);
  const msg = `Привет! Это приложение для занятий на гитаре. Открой ссылку — там песни для тебя:\n${link}\n\nЧтобы поставить значок на iPhone: открой ссылку в Safari, на странице песен нажми «📲 Подготовить значок», потом «Поделиться» → «На экран Домой». Так значок сразу откроется с песнями.`;
  body.innerHTML = `
    <h2>Ссылка-приглашение</h2>
    <p class="muted small">Ссылка хранится здесь всегда — потерялась у человека, скопируйте и отправьте снова. По ней видны только песни с этой страницы — песен группы человек не увидит.</p>
    ${linkBox(link, 'Приглашение')}
    <button class="btn" data-share="${esc(msg)}" data-label="Приглашение">💬 Отправить с пояснением</button>
    <h2 style="margin-top:10px">Песни</h2>
    <div id="ppSongs" class="grid" style="gap:0"><p class="muted small">Загружаю…</p></div>
    <label class="btn primary add-file">＋ Добавить песню<input type="file" id="ppFile" accept=".gp,.gp3,.gp4,.gp5,.gpx,.gp7,.musicxml,.xml,.mxl" hidden/></label>
    <p class="small" id="ppMsg"></p>
    <details><summary class="muted small">Ещё</summary>
      <div class="row" style="margin-top:8px"><button class="btn" id="ppRename">✏️ Переименовать</button><button class="btn" id="ppDel" style="color:var(--bad)">Убрать человека</button></div>
    </details>`;
  bindLinks(body);
  const list = async () => {
    const el = body.querySelector('#ppSongs');
    try {
      const songs = await spaceSongs(space);
      el.innerHTML = songs.map((x) => `<div class="ld-song"><div class="ld-info"><b>${esc(x.title)}</b><small class="muted">${esc(x.artist || '')}</small></div>
        <a class="btn small" href="#/song/${encodeURIComponent(`p-${space}-${x.id}`)}">▶</a><button class="btn small ghost" data-rm="${esc(x.id)}">🗑</button></div>`).join('') || '<p class="muted small">Пока пусто</p>';
    } catch (err) { el.innerHTML = `<p class="small" style="color:var(--bad)">${esc(err.message)}</p>`; }
  };
  list();
  body.querySelector('#ppSongs').onclick = async (e) => {
    const b = e.target.closest('[data-rm]');
    if (!b || !confirm('Убрать эту песню?')) return;
    b.disabled = true;
    try { await removeSpaceSong(space, b.dataset.rm); toast('Песня убрана'); list(); } catch (err) { toast(err.message); b.disabled = false; }
  };
  body.querySelector('#ppFile').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const m = body.querySelector('#ppMsg');
    const step = (t) => { m.style.color = 'var(--muted)'; m.textContent = t; };
    try {
      const { entry } = await uploadSong(f, space, step);
      step(`«${entry.title}» добавлена — у человека появится через 1–2 минуты`);
      list();
    } catch (err) { m.style.color = 'var(--bad)'; m.textContent = err.message; }
    e.target.value = '';
  };
  body.querySelector('#ppRename').onclick = async () => {
    const n = prompt('Новое имя', p.name)?.trim();
    if (!n || n === p.name) return;
    try { await renamePerson(space, n); toast('Готово'); renderPerson(view, space); } catch (err) { toast(err.message); }
  };
  body.querySelector('#ppDel').onclick = async () => {
    if (!confirm(`Убрать «${p.name}»? Ссылка перестанет работать, песни с этой страницы удалятся.`)) return;
    try { await removePerson(space); toast('Убрано'); location.hash = '#/leader'; } catch (err) { toast(err.message); }
  };
}
