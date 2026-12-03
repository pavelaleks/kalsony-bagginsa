// Режим руководителя: добавление песен для всей группы прямо с телефона и распределение партий.
// Песня шифруется ключом группы и выкладывается в репозиторий через GitHub API (ключ доступа — только на телефоне руководителя).
import { esc, toast, setLineupCache, loadLineup, loadCatalog } from './store.js';
import { encryptForBand } from './bandlock.js';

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

// Загрузка песни для всей группы. Возвращает запись каталога.
export async function uploadSongForBand(file, onStep = () => {}) {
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
export function renderLeader(view) {
  const on = isLeader();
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
      <h2>Песни группы</h2>
      <div id="ldSongs" class="grid" style="gap:8px"><p class="muted small">Загружаю…</p></div>
      <a class="btn primary" href="#/songs" style="min-height:48px">＋ Добавить песню</a>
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
  if (on) renderSongsList(view);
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
  const songs = (await loadCatalog()).filter((x) => x.encrypted || x.source === 'Songsterr');
  const lineup = await loadLineup();
  el.innerHTML = songs.length ? songs.map((x) => `
    <div class="ld-song" data-id="${esc(x.id)}">
      <div class="ld-info"><b>${esc(x.title)}</b><small class="muted">${esc(x.artist || '')}${x.category === 'riff' ? ' · рифф' : ''}${lineup.songs?.[x.id] ? ' · партии распределены' : x.category === 'riff' ? '' : ' · <span style="color:var(--accent)">партии не распределены</span>'}</small></div>
      <a class="btn small" href="#/song/${encodeURIComponent(x.id)}/lineup">👥 Партии</a>
      <button class="btn small ghost" data-del="${esc(x.id)}">🗑</button>
    </div>`).join('') : '<p class="muted">Пока нет песен</p>';
  el.onclick = async (e) => {
    const b = e.target.closest('[data-del]');
    if (!b) return;
    const title = b.closest('.ld-song').querySelector('b').textContent;
    if (!confirm(`Убрать «${title}» у всей группы?`)) return;
    b.disabled = true;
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
