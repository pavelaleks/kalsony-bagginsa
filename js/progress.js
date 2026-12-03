// Прогресс: статистика, неделя, готовность группы, достижения, обмен данными.
import { getState, save, streak, today, ROLES, READINESS, songState, exportState, importState, toast, esc, files, roleName, loadCatalog } from './store.js';
import { syncReady, push, pull, weekMinutes } from './sync.js';

const BADGES = [
  { id: 'first', icon: '🎸', name: 'Первая минута', test: (s) => total(s) >= 1 },
  { id: 'h1', icon: '⏱', name: 'Час практики', test: (s) => total(s) >= 60 },
  { id: 'h10', icon: '🏋️', name: '10 часов', test: (s) => total(s) >= 600 },
  { id: 's3', icon: '🔥', name: '3 дня подряд', test: () => streak() >= 3 },
  { id: 's7', icon: '🌋', name: 'Неделя подряд', test: () => streak() >= 7 },
  { id: 's30', icon: '👑', name: 'Месяц подряд', test: () => streak() >= 30 },
  { id: 'q20', icon: '🧠', name: '20 нот за минуту', test: (s) => (s.quiz.best || 0) >= 20 || (s.quiz.bestBass || 0) >= 20 },
  { id: 'q40', icon: '⚡', name: '40 нот за минуту', test: (s) => (s.quiz.best || 0) >= 40 },
  { id: 'ch30', icon: '🤘', name: '30 смен за минуту', test: (s) => Object.values(s.changes).some((v) => v >= 30) },
  { id: 'full', icon: '🚀', name: 'Песня в полном темпе', test: (s) => Object.values(s.songs).some((x) => Object.values(x.bestSpeed || {}).some((v) => v >= 100)) },
  { id: 'stage', icon: '🎤', name: 'Готово к сцене', test: (s) => Object.values(s.songs).some((x) => Object.values(x.readiness || {}).some((v) => v >= 4)) },
];
function total(s) {
  return Object.values(s.days).reduce((a, b) => a + b, 0);
}

export function renderProgress(view) {
  const s = getState();
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    days.push({ k: today(d), lbl: ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'][d.getDay()], v: s.days[today(d)] || 0 });
  }
  const max = Math.max(s.profile.dailyGoal || 20, ...days.map((d) => d.v));
  const week = days.reduce((a, d) => a + d.v, 0);
  BADGES.forEach((b) => { if (!s.badges[b.id] && b.test(s)) s.badges[b.id] = Date.now(); });
  save();

  view.innerHTML = `
    <div class="page-head">
      <div><h1>Прогресс</h1><p class="muted">Всё, что вы делаете в приложении, считается автоматически.</p></div>
    </div>
    <div class="stats">
      <div class="card stat"><span class="muted small">Серия</span><b>🔥 ${streak()}</b><span class="muted small">${plural(streak(), 'день', 'дня', 'дней')} подряд</span></div>
      <div class="card stat"><span class="muted small">За неделю</span><b>${Math.round(week)}</b><span class="muted small">минут</span></div>
      <div class="card stat"><span class="muted small">Всего</span><b>${Math.round(total(s) / 6) / 10}</b><span class="muted small">часов</span></div>
      <div class="card stat"><span class="muted small">Ноты за минуту</span><b>${s.quiz.best || 0}</b><span class="muted small">рекорд (гитара)</span></div>
    </div>
    <div class="card grid" style="margin-top:14px">
      <div class="row"><h2>Неделя</h2><span class="spacer"></span>
        <label class="row small muted">Цель в день <input type="number" id="goal" value="${s.profile.dailyGoal || 20}" min="5" max="240" style="width:80px"/> мин</label></div>
      <div class="week">${days.map((d, i) => `<div class="${i === 6 ? 'today-col' : ''}"><i style="height:${(d.v / max) * 100}%;${d.v >= (s.profile.dailyGoal || 20) ? '' : 'opacity:.55'}"></i><span>${d.lbl}<br/>${Math.round(d.v)}</span></div>`).join('')}</div>
    </div>
    <div class="card grid" style="margin-top:14px">
      <div class="row"><h2>Готовность группы к репетиции</h2></div>
      <p class="muted small">Каждый ставит статус своей партии. Песни, где у кого-то «разбираю», — кандидаты на следующую репетицию.</p>
      <div class="overflow"><table class="matrix" id="matrix"><tr><td class="muted">Загрузка…</td></tr></table></div>
    </div>
    <div class="card grid" style="margin-top:14px">
      <h2>Достижения</h2>
      <div class="badges">${BADGES.map((b) => `<div class="badge ${s.badges[b.id] ? 'got' : ''}"><b>${b.icon}</b>${b.name}</div>`).join('')}</div>
    </div>
    <div class="card grid" style="margin-top:14px" id="bandCard">
      <div class="row"><h2>Общий рейтинг группы <span class="muted small" style="font-weight:500">(необязательно)</span></h2><span class="spacer"></span><button class="btn small" id="bandRefresh" ${syncReady() ? '' : 'hidden'}>⟳ Обновить</button></div>
      <div id="bandBody"></div>
      <details ${syncReady() ? '' : 'open'}>
        <summary class="muted small" style="cursor:pointer">Для того, кто настраивает (один раз на всю группу)</summary>
        <div class="grid" style="margin-top:10px;grid-template-columns:repeat(auto-fit,minmax(220px,1fr))">
          <label class="field">Моё имя в группе<input type="text" id="sMember" value="${esc(s.sync?.member || s.profile.name || '')}" placeholder="Паша"/></label>
          <label class="field">Код группы (одинаковый у всех)<input type="text" id="sBand" value="${esc(s.sync?.band || '')}" placeholder="kalsony-2026"/></label>
          <label class="field">Supabase URL<input type="url" id="sUrl" value="${esc(s.sync?.url || '')}" placeholder="https://xxxx.supabase.co"/></label>
          <label class="field">Supabase anon key<input type="text" id="sKey" value="${esc(s.sync?.key || '')}" placeholder="eyJhbGciOi..."/></label>
        </div>
        <div class="row" style="margin-top:10px"><button class="btn primary small" id="sSave">Подключить</button>
        <span class="muted small">Технические поля: их заполняет один человек по инструкции из README (раздел «Общий прогресс группы») и присылает остальным. Остальным достаточно вписать своё имя и код группы.</span></div>
      </details>
    </div>
    <div class="card grid" style="margin-top:14px">
      <h2>Резервная копия</h2>
      <p class="muted small">Версия приложения: <b>${esc((document.querySelector('script[type=module]')?.src.match(/v=([\w]+)/) || [])[1] || 'dev')}</b> — если у кого-то не так, как у всех, сравните версии и перезапустите приложение.</p>
      <p class="muted small">Сейчас данные хранятся на этом устройстве. Сохраните файл и перешлите в общий чат или перенесите на другое устройство.</p>
      <div class="row">
        <button class="btn" id="exp">Сохранить прогресс (.json)</button>
        <label class="btn">Загрузить прогресс<input type="file" id="imp" accept=".json" hidden/></label>
      </div>
    </div>`;
  view.querySelector('#goal').onchange = (e) => { s.profile.dailyGoal = +e.target.value; save(); renderProgress(view); };
  view.querySelector('#exp').onclick = () => {
    const blob = new Blob([exportState()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `kalsony-progress-${today()}.json`;
    a.click();
  };
  view.querySelector('#imp').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try { importState(await f.text()); toast('Прогресс загружен'); renderProgress(view); } catch { toast('Не удалось прочитать файл'); }
  };
  const st2 = s;
  view.querySelector('#sSave').onclick = async () => {
    st2.sync = {
      member: view.querySelector('#sMember').value.trim(),
      band: view.querySelector('#sBand').value.trim().toLowerCase(),
      url: view.querySelector('#sUrl').value.trim(),
      key: view.querySelector('#sKey').value.trim(),
    };
    st2.profile.name = st2.sync.member;
    save();
    if (!syncReady()) return toast('Заполните все четыре поля');
    try { await push(); toast('Подключено ✓'); renderProgress(view); } catch (e) { toast('Ошибка: ' + e.message.slice(0, 120)); }
  };
  view.querySelector('#bandRefresh').onclick = () => loadBand(true);
  async function loadBand(withPush) {
    const el = view.querySelector('#bandBody');
    if (!el) return;
    if (!syncReady()) {
      el.innerHTML = '<p class="muted small">Подключите общую базу — и здесь появится рейтинг недели и готовность каждого участника по песням.</p>';
      return;
    }
    el.innerHTML = '<p class="muted small">Загрузка…</p>';
    try {
      if (withPush) await push();
      const rows = await pull();
      const songs = await songList();
      const ranked = [...rows].sort((a, b) => weekMinutes(b.data?.days) - weekMinutes(a.data?.days));
      el.innerHTML = `
        <h3>Рейтинг недели</h3>
        <div class="grid" style="gap:6px">${ranked.map((r, i) => `
          <div class="mixer-row role-${safeRole(r.role)}" style="grid-template-columns:28px 12px 1fr auto auto">
            <b>${['🥇', '🥈', '🥉'][i] || i + 1}</b><span class="dot role-dot"></span>
            <div class="name">${esc(r.member)}${r.member === st2.sync.member ? ' (я)' : ''}<small>${esc(roleName(safeRole(r.role)))} · обновлено ${new Date(r.updated_at).toLocaleString('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</small></div>
            <span class="pill">${Math.round(weekMinutes(r.data?.days))} мин</span><span class="pill">🔥 ${num(r.data?.streak)}</span>
          </div>`).join('')}</div>
        <h3 style="margin-top:12px">Кто что выучил</h3>
        <div class="overflow"><table class="matrix"><tr><th>Песня</th>${ranked.map((r) => `<th><span class="dot role-dot role-${safeRole(r.role)}"></span> ${esc(r.member)}</th>`).join('')}</tr>
        ${songs.map((sg) => `<tr><td>${esc(sg.title)}</td>${ranked.map((r) => {
          // данные других участников приходят из общей базы — доверять им нельзя: только числа в допустимых пределах
          const lvl = Math.max(0, Math.min(4, num(r.data?.songs?.[sg.id]?.readiness?.[r.role])));
          const sp = num(r.data?.songs?.[sg.id]?.bestSpeed?.[r.role]);
          return `<td class="lvl-${lvl}">${READINESS[lvl]}${sp ? ` <span class="muted small">${sp}%</span>` : ''}</td>`;
        }).join('')}</tr>`).join('')}</table></div>
        <p class="muted small">Песни импортируются у каждого отдельно — чтобы совпадали, кладите общие табы в папку songs/ репозитория.</p>`;
    } catch (e) {
      el.innerHTML = `<p class="muted small" style="color:var(--bad)">Не получилось связаться с базой: ${esc(e.message.slice(0, 200))}</p>`;
    }
  }
  async function songList() {
    let songs = [];
    try { songs = (await loadCatalog()).filter((x) => x.category !== 'riff'); } catch {}
    try { songs = songs.concat(await files.all()); } catch {}
    return songs;
  }
  loadBand(true);

  (async () => {
    let songs = [];
    try { songs = (await loadCatalog()).filter((x) => x.category !== 'riff'); } catch {}
    try { songs = songs.concat(await files.all()); } catch {}
    const m = view.querySelector('#matrix');
    if (!m) return;
    m.innerHTML = `<tr><th>Песня</th>${ROLES.map((r) => `<th><span class="dot role-dot role-${r.id}"></span> ${r.short}</th>`).join('')}</tr>` +
      songs.map((sg) => {
        const ss = songState(sg.id);
        return `<tr><td><a href="#/song/${encodeURIComponent(sg.id)}">${esc(sg.title)}</a></td>${ROLES.map((r) => {
          const v = ss.readiness[r.id] ?? 0;
          return `<td><select class="lvl-${v}" data-song="${esc(sg.id)}" data-role="${r.id}">${READINESS.map((x, i) => `<option value="${i}" ${i === v ? 'selected' : ''}>${x}</option>`).join('')}</select></td>`;
        }).join('')}</tr>`;
      }).join('');
    m.onchange = (e) => {
      const t = e.target;
      songState(t.dataset.song).readiness[t.dataset.role] = +t.value;
      t.className = 'lvl-' + t.value;
      save();
    };
  })();
}

function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

// Защита от подмены данных в общей базе: роль только из списка, числа только числа
function safeRole(r) {
  return ROLES.some((x) => x.id === r) ? r : 'rhythm';
}
function num(v) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? n : 0;
}
