// Плеер песни: табы (alphaTab), разложение по партиям, живой гриф, бегущая лента, тренажёр скорости.
import { decryptFile } from './bandlock.js';
import { decryptSpaceFile } from './spaces.js';
import { pagesFromSurface, canvasesToPdf, saveFile } from './pdf.js';
import { voicings } from './theory.js';
import { micMode, micErrorText } from './music.js';
import { isLeader, openLineupEditor } from './leader.js';
import { recs, ROLES, songState, getState, save, addMinutes, toast, esc, READINESS, roleName } from './store.js';
import { fretboardSVG, fretboardVerticalSVG, chordDiagramSVG, pianoSVG, findChord, detectChord, noteName, noteColor, bendLabel, DRUM_PADS, drumPadFor, drumKitSVG, KIT_NAMES } from './music.js';

const TPQ = 960; // тиков на четверть
const AUDIO_BUFFER_MS = 800;
// Губная гармошка (диатоническая, строй Рихтера, «До» — C): какое отверстие и выдох/вдох даёт каждую ноту.
// Запись как в табах для гармошки: «5» — выдох в 5-е отверстие, «-6» — вдох, «-3'» — вдох с бендом на полтона.
const HARP_BLOW = [60, 64, 67, 72, 76, 79, 84, 88, 91, 96];
const HARP_DRAW = [62, 67, 71, 74, 77, 81, 83, 86, 89, 93];
const HARP_MAP = (() => {
  const m = new Map();
  const add = (midi, h, draw, bend) => { if (!m.has(midi)) m.set(midi, { h, draw, bend }); };
  HARP_BLOW.forEach((n, i) => add(n, i + 1, false, 0));
  HARP_DRAW.forEach((n, i) => add(n, i + 1, true, 0));
  HARP_DRAW.forEach((n, i) => { if (i < 6) for (let b = 1; n - b > HARP_BLOW[i]; b++) add(n - b, i + 1, true, b); });
  HARP_BLOW.forEach((n, i) => { if (i >= 7) for (let b = 1; n - b > HARP_DRAW[i]; b++) add(n - b, i + 1, false, b); });
  return m;
})();
const isHarpTrack = (t) => t.playbackInfo.program === 22 || /harmonica|гармон|гармош/i.test(t.name);
const harpLabel = (x) => (x ? `${x.draw ? '-' : ''}${x.h}${"'".repeat(x.bend)}` : '?');
// октава, в которой партия ложится на гармошку «До» удобнее всего (без бендов)
function harpShift(midis) {
  let best = 0, bestScore = -1;
  for (const sh of [0, 12, -12, 24]) {
    const sc = midis.reduce((a, m) => { const x = HARP_MAP.get(m + sh); return a + (!x ? 0 : x.bend ? 1 : 3); }, 0);
    if (sc > bestScore) { bestScore = sc; best = sh; }
  }
  return best;
}
const ROLE_COLOR = { rhythm: '#ffb547', lead: '#ff7a45', bass: '#46d1c0', drums: '#b48cff', keys: '#6fa8ff', vocals: '#ff8fc7' };
// телефон: узкий экран или телефон боком (низкий экран)
const isMobile = () => matchMedia('(max-width: 820px), (max-height: 500px) and (orientation: landscape)').matches;
const isPortraitPhone = () => matchMedia('(max-width: 820px) and (orientation: portrait)').matches;
const fmt = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

// Понятное название дорожки: «Noel Hogan | Fender Telecaster | Lead Guitar» → «Соло-гитара · Noel Hogan»
const TRACK_RU = [
  [/lead vocal|vocal|вокал|voice/i, 'Вокал'], [/lead guitar|solo guitar|^solo$/i, 'Соло-гитара'], [/rhythm guitar/i, 'Ритм-гитара'],
  [/bass/i, 'Бас'], [/drum|kit|percussion/i, 'Барабаны'], [/tambourine/i, 'Бубен'], [/acoustic/i, 'Акустическая гитара'],
  [/clean guitar/i, 'Чистая гитара'], [/overdub|extra guitar/i, 'Доп. гитара'], [/organ/i, 'Орган'], [/piano|keys/i, 'Клавиши'],
];
export function prettyTrack(name, role) {
  const raw = String(name || '');
  const segs = raw.split('|').map((x) => x.trim()).filter(Boolean);
  const last = segs[segs.length - 1] || raw;
  if (/fuck|shit|bitch|сука|бля/i.test(raw)) return { title: role ? roleName(role) : 'Дорожка', who: '' }; // без мата из чужих подписей
  const ru = TRACK_RU.find(([re]) => re.test(last))?.[1];
  const who = segs.length > 1 ? segs[0] : '';
  return { title: ru || last, who: who.length > 22 ? who.slice(0, 21) + '…' : who };
}

function guessRoles(score) {
  const roles = [];
  let guitars = 0;
  const hasRhythmName = score.tracks.some((t) => /rhythm|ритм/i.test(t.name));
  score.tracks.forEach((t, i) => {
    const st = t.staves[0];
    const n = `${t.name} ${t.shortName}`.toLowerCase();
    const p = t.playbackInfo.program;
    let r;
    if (st.isPercussion) r = 'drums';
    else if (/vocal|voice|вокал|голос|пение/.test(n)) r = 'vocals';
    else if (/bass|бас/.test(n) || (p >= 32 && p <= 39)) r = 'bass';
    else if (/key|piano|synth|organ|pad|клав|пиан|синт|орган/.test(n) || p <= 23 || (p >= 48 && p <= 55) || (p >= 80 && p <= 103)) r = 'keys';
    else if (/rhythm|ритм/.test(n)) r = 'rhythm';
    else if (/lead|solo|соло/.test(n)) r = 'lead';
    else if (p >= 52 && p <= 85 && !(p >= 80)) r = 'vocals'; // в Songsterr вокал часто записан «саксофоном»
    else r = guitars++ === 0 && !hasRhythmName ? 'rhythm' : 'lead';
    roles[i] = r;
  });
  return roles;
}

export function renderPlayer(view, song, onMeta = null) {
  const st = getState();
  const ss = songState(song.id);
  const myRole = st.profile.role || 'rhythm';
  // Состав группы: кто какую дорожку играет и в каких тактах (songs/band/lineup.json)
  const parts = song.parts || null;
  const members = song.members || [];
  // чья партия открыта — запоминаем отдельно для каждой песни (общих «профилей» нет)
  let me = members.some((m) => m.id === ss.member) ? ss.member : null;
  // место, где остановились в этой песне (для «Продолжить» и перезагрузки страницы)
  const lastAll = (() => { try { return JSON.parse(localStorage.getItem('kb-last') || 'null'); } catch { return null; } })();
  const resume = song.startMode !== 'riff' && lastAll?.id === song.id ? lastAll : null;
  let positionValid = false; // пока не восстановили место — не перезаписываем его нулём
  const memberName = (id) => members.find((m) => m.id === id)?.name || id;
  const myParts = () => (parts && me ? parts.filter((p) => p.member === me) : []);
  const partsAt = (bar) => (parts || []).filter((p) => bar >= p.from && bar <= p.to);
  // телефон: «Учить» — только табы и гриф постоянного размера; компьютер — «Оба»
  let viewMode = isMobile() ? 'learn' : 'both';
  const TAB_SIZES = [0.8, 0.95, 1.1, 1.3];
  let tabSize = Math.min(TAB_SIZES.length - 1, Math.max(0, +(localStorage.getItem('kb-tab-size') ?? 1)));

  view.innerHTML = `
  <div class="player" data-view="${viewMode}">
    <div class="player-head">
      <a class="btn ghost small back" href="#/songs" aria-label="К списку песен">←<span class="back-lbl"> Песни</span></a>
      <div class="ttl">
        <h1>${esc(song.title)}</h1>
        <div class="muted small">${esc(song.artist || '')}${song.demo ? ' · <span style="color:var(--accent)">учебная аранжировка</span>' : ''}</div>
      </div>
      <div class="spacer"></div>
      ${isLeader() && !song.personal ? '<button class="btn small" id="lineupBtn" title="Кто что играет (руководитель)">👥</button>' : ''}
      <button class="btn small lyr-toggle" id="lyrToggle" hidden title="Показать/скрыть слова">🎤</button>
      <button class="btn small learn-only mix-cycle" id="mixCycle" title="Что звучит: все / без меня / только я">🎧 Все</button>
      <button class="btn small learn-only" id="tabSize" title="Размер табов" aria-label="Размер табов">Aa</button>
      <div class="tabs" id="viewSeg">
        <button data-v="focus">Фокус</button><button data-v="score">Табы</button><button data-v="both" class="hide-m">Оба</button>
      </div>
    </div>
    <div class="player-roles">
      <span class="muted small">Партия:</span>
      <div class="chips scroll" id="memberChips" hidden>${(song.members || []).filter((m) => !m.guest || parts?.some((p) => p.member === m.id)).map((m) => `<button class="chip role role-${m.role}" data-member="${m.id}"><span class="dot role-dot"></span>${esc(m.name)}</button>`).join('')}</div>
      <div class="chips scroll" id="roleChips">${ROLES.map((r) => `<button class="chip role role-${r.id}" data-role="${r.id}"><span class="dot role-dot"></span><span class="lbl-l">${r.short}</span><span class="lbl-s">${{ drums: 'Удар.', keys: 'Клав.' }[r.id] || r.short}</span></button>`).join('')}</div>
      <div class="chips" id="mixMode">
        <button class="chip" data-mix="all">Все</button>
        <button class="chip" data-mix="minus" title="Минусовка: всё, кроме моей партии">Без меня</button>
        <button class="chip" data-mix="solo">Только я</button>
      </div>
    </div>

    <section class="stage card" id="stage">
      <div class="stage-top">
        <div class="chord-now" id="chordNow">—</div>
        <div class="stage-meta">
          <div class="bar-line"><div class="bar-of" id="barOf">Такт — из —</div><button class="neck-btn" id="neckToggle" title="Повернуть гриф" aria-label="Повернуть гриф">⇅</button></div>
          <div class="beat-bar" id="beatBar"></div>
          <div class="chord-next">Дальше: <b id="chordNext">—</b></div>
        </div>
        <div class="chord-diag" id="chordDiag"></div>
      </div>
      <div class="loop-bar" id="loopBar" hidden></div>
      <div class="step-big" id="stepBig" hidden></div>
      <div class="lyrics" id="lyrics" hidden></div>
      <div class="who-now" id="whoNow" hidden></div>
      <div class="count-big" id="countBig" hidden></div>
      <div class="viz" id="viz"></div>
      <canvas class="ribbon" id="ribbon" height="150"></canvas>
      <div class="chord-strip" id="chordStrip"></div>
    </section>

    <button class="tabs-fab" id="tabsFab" aria-label="Открыть табы на весь экран">🎼 Табы</button>
    <div class="score-full-bar" id="scoreFullBar">
      <button class="btn small" id="scoreClose" aria-label="Закрыть табы на весь экран">✕</button>
      <b id="sfChord">—</b><span class="muted" id="sfBar"></span>
      <span class="spacer"></span><span class="muted sf-hint">тап по такту — играть оттуда</span>
    </div>
    <div class="score-wrap" id="scoreWrap">
      <div class="score-loading" id="scoreLoading">Загружаю ноты…</div>
      <div id="alphaTab"></div>
    </div>

    <aside class="side">
      <div class="card">
        <div class="row" style="margin-bottom:8px"><h3>Скорость</h3><span class="spacer"></span><span class="muted small">тон не меняется</span></div>
        <div class="chips speed-presets" id="speedPresets" style="margin-bottom:12px">
          <button class="chip" data-sp="50">🐢 50%</button><button class="chip" data-sp="75">75%</button><button class="chip" data-sp="100">100%</button>
          <button class="chip" data-sp="slow" title="Зациклить текущую часть и разгонять с 50% до 100%">Учить медленно</button>
        </div>
        <div class="row" style="margin-bottom:8px"><h3>Части песни</h3><span class="spacer"></span><span class="muted small">тап — перейти, ещё тап — зациклить</span></div>
        <div class="sections" id="sections"></div>
      </div>
      <div class="card" id="lyrShiftCard" hidden>
        <div class="row" style="margin-bottom:6px"><h3>🎤 Слова</h3><span class="spacer"></span><span class="muted small">если подсветка спешит или опаздывает</span></div>
        <div class="row lyr-shift">
          <button class="btn small" data-ls="-50" title="Слова раньше">◀ раньше</button>
          <b id="lyrShiftVal">0 мс</b>
          <button class="btn small" data-ls="50" title="Слова позже">позже ▶</button>
          <button class="btn small" data-ls="0" title="Сбросить">↺</button>
        </div>
      </div>
      <div class="card">
        <div class="row" style="margin-bottom:6px"><h3>Партии</h3><span class="spacer"></span><span class="muted small">👁 — показать табы</span></div>
        <div id="mixer"></div>
      </div>
      <div class="card grid rec-off" hidden>
        <div class="row"><h3>Мои дубли</h3><span class="spacer"></span><button class="btn small" id="btnRec2">⏺ Записать</button></div>
        <p class="muted small">Запись с микрофона поверх минуса (ваша партия выключается). Потом слушаете себя вместе с группой и сразу слышите, где ушли из ритма.</p>
        <div id="recList"></div>
        <label class="field">Сдвиг записи относительно группы: <span id="latVal">0</span> мс
          <input type="range" id="latency" min="-300" max="300" step="10" value="0"/>
        </label>
      </div>
      <div class="card grid">
        <h3>Ноты на бумаге и файлы</h3>
        <div class="row">
          <button class="btn" id="pdfPart">🖨 PDF этой партии</button>
          <button class="btn" id="pdfAll">🖨 PDF всех партий</button>
          <button class="btn" id="midiDl">🎹 MIDI</button>
        </div>
        <p class="muted small">Откроется лист с нотами — нажмите «Сохранить PDF» и выберите «Сохранить как PDF». На iPhone: «Поделиться» → «Напечатать» → в превью «Поделиться» → «Сохранить в Файлы». MIDI открывается в GarageBand, Cubase и т.п. — можно сделать свою минусовку.</p>
      </div>
      <div class="card grid">
        <h3>Ссылка и заметки</h3>
        <select id="readiness" hidden>${READINESS.map((r, i) => `<option value="${i}">${r}</option>`).join('')}</select>
        <div id="bestInfo" hidden></div>
        <label class="field">Ссылка на Songsterr
          <input type="url" id="songsterr" placeholder="https://www.songsterr.com/a/wsa/..." value="${esc(ss.songsterr)}"/>
        </label>
        <div class="row">
          <a class="btn small" id="openSongsterr" target="_blank" rel="noopener">Открыть в Songsterr ↗</a>
        </div>
        <label class="field">Заметки к репетиции
          <textarea id="notes" placeholder="Например: в припеве глушить ладонью, на 3-м куплете брейк">${esc(ss.notes)}</textarea>
        </label>
      </div>
    </aside>
  </div>

  <div class="transport" id="transport">
    <div class="progress-line" id="progLine"></div>
    <button class="btn icon" id="btnBack" title="В начало">⏮</button>
    <button class="btn primary play" id="btnPlay" disabled title="Играть / пауза (пробел)">▶</button>
    <div class="time tnum" id="time">0:00 / 0:00</div>
    <div class="speed">
      <button class="btn small" id="spMinus" aria-label="Медленнее">−</button>
      <input type="range" id="speed" min="25" max="125" step="5" value="100" aria-label="Скорость"/>
      <button class="btn small" id="spPlus" aria-label="Быстрее">+</button>
      <b class="tnum" id="speedVal">100%</b>
    </div>
    <button class="btn small cap-btn" id="btnLoop" title="Повтор">🔁<span class="cap">Повтор</span></button>
    <button class="btn small cap-btn" id="btnTrainer" title="Тренажёр: постепенно разгоняет темп">📈<span class="cap">Разгон</span></button>
    <button class="btn small cap-btn rec-off" id="btnRec" hidden title="Записать себя поверх минуса">⏺<span class="cap">Запись</span></button>
    <span class="trainer-badge" id="trainerInfo"></span>
    <button class="btn small hide-m" id="btnMetro" title="Метроном">Метроном</button>
    <button class="btn small hide-m" id="btnCount" title="Отсчёт перед стартом">Отсчёт</button>
  </div>`;

  const $ = (id) => view.querySelector('#' + id);
  const playerEl = view.querySelector('.player');
  const wrap = $('scoreWrap');

  // ---------- alphaTab ----------
  const api = new alphaTab.AlphaTabApi($('alphaTab'), {
    core: { fontDirectory: 'vendor/alphatab/font/', useWorkers: true },
    display: { scale: isMobile() ? TAB_SIZES[tabSize] : 0.95, layoutMode: 'page' },
    player: {
      playerMode: 'EnabledSynthesizer',
      outputMode: 'WebAudioAudioWorklets',
      bufferTimeInMilliseconds: AUDIO_BUFFER_MS, // запас против провалов звука на слабых телефонах
      soundFont: 'vendor/alphatab/soundfont/sonivox.sf2',
      scrollElement: wrap,
      enableCursor: true,
      enableAnimatedBeatCursor: true,
      enableUserInteraction: true,
      scrollOffsetY: -40,
    },
  });

  let score = null;
  let roles = [];
  let viewTrack = 0; // какой трек показываем в табах и на грифе
  let timeline = []; // [{tick, dur, notes:[{s,f,midi,pad}], beat}]
  let chordEvents = []; // [{tick, name}]

  let bars = []; // [{start, end, num, den, index}]
  let sections = []; // [{name, start, end}]
  let mixMode = 'all';
  let pos = { tick: 0, at: performance.now(), tempo: 120, playing: false, endTick: 1 };
  let lastTick = 0;
  let loopSection = -1;
  let loop = null; // текущий повтор (см. «Повтор» ниже)
  let trainer = null; // {steps:[..], i, passes, need}
  let currentBeatIdx = -1;
  let destroyed = false;
  const muted = new Set();
  let rec = null; // запись дубля {recorder, chunks, startTick, startedAt, offset, stream}
  let take = null; // проигрываемый дубль {audio, url}

  // если партий одной роли несколько — берём ту, где есть подписи аккордов, иначе самую насыщенную нотами
  const trackWeight = (i) => {
    const st0 = score.tracks[i].staves[0];
    let notes = 0, labels = 0;
    for (const b of st0.bars) for (const be of b.voices[0]?.beats || []) { if (be.notes.length) notes++; if (be.chordId != null) labels++; }
    return labels * 20 + notes;
  };
  // Экран не гаснет, пока играет музыка (Wake Lock API; на старых телефонах просто ничего не делает)
  let wake = null;
  async function requestWake() {
    try {
      if ('wakeLock' in navigator && !wake && !document.hidden) {
        wake = await navigator.wakeLock.request('screen');
        wake.addEventListener('release', () => (wake = null));
      }
    } catch {}
  }
  function releaseWake() {
    try { wake?.release(); } catch {}
    wake = null;
  }
  function onVisibility() {
    if (!document.hidden && pos.playing) requestWake(); // после возврата в приложение блокировку надо взять заново
  }
  document.addEventListener('visibilitychange', onVisibility);
  const roleTrackIdx = (role) => {
    const idx = roles.map((r, i) => (r === role ? i : -1)).filter((i) => i >= 0);
    if (idx.length <= 1) return idx[0] ?? -1;
    return idx.sort((a, b) => trackWeight(b) - trackWeight(a))[0];
  };
  let neckMode = localStorage.getItem('kb-neck') || 'auto'; // auto | v | h
  function isVertical() {
    if (!score || viewMode === 'learn') return false;
    const st0 = score.tracks[viewTrack].staves[0];
    if (st0.isPercussion || !st0.tuning?.length || ['keys', 'vocals'].includes(roles[viewTrack])) return false;
    return neckMode === 'v' || (neckMode === 'auto' && isPortraitPhone() && playerEl.dataset.view === 'focus');
  }
  function updStageLayout() {
    $('stage').classList.toggle('vertical', isVertical());
    $('stage').classList.toggle('neck-zoom', neckZoom);
    fitStage();
  }
  // Телефон: сцена («Фокус») или окно нот («Табы») занимают ровно экран до панели транспорта,
  // чтобы при игре ничего не надо было прокручивать. Остальное (части, микшер, заметки) — ниже по странице.
  let fitH = 0;
  function fitStage() {
    if (destroyed) return;
    const on = isMobile() && ['focus', 'score', 'learn'].includes(viewMode);
    playerEl.classList.toggle('fit', on);
    if (!on) { fitH = 0; playerEl.style.removeProperty('--fit-h'); return; }
    const target = viewMode === 'focus' ? $('stage') : wrap;
    const top = target.getBoundingClientRect().top + window.scrollY;
    const bottom = $('transport').getBoundingClientRect().top; // панель закреплена внизу экрана
    // «Учить»: табы занимают всё место между строкой аккорда и грифом
    const below = viewMode === 'learn' ? $('viz').offsetHeight + 6 : 0;
    const h = Math.max(viewMode === 'focus' ? 200 : 120, Math.round(bottom - top - below - 8));
    if (h === fitH) return;
    fitH = h;
    playerEl.style.setProperty('--fit-h', h + 'px');
  }
  const fitObserver = 'ResizeObserver' in window ? new ResizeObserver(() => requestAnimationFrame(fitStage)) : null;

  // В «Учить» у гитары и баса — только табулатура (без нотного стана): вдвое меньше места, крупнее цифры
  const isTabTrack = (i) => {
    const st0 = score?.tracks[i]?.staves[0];
    return !!st0 && !harp[i] && !st0.isPercussion && !!st0.tuning?.length && !['keys', 'vocals'].includes(roles[i]);
  };
  function renderTrack(i) {
    const prof = harp[i] ? alphaTab.StaveProfile.Score : viewMode === 'learn' && isTabTrack(i) ? alphaTab.StaveProfile.Tab : alphaTab.StaveProfile.Default;
    const scale = isMobile() ? TAB_SIZES[tabSize] : 0.95;
    if (api.settings.display.staveProfile !== prof || api.settings.display.scale !== scale) {
      api.settings.display.staveProfile = prof;
      api.settings.display.scale = scale;
      api.updateSettings();
    }
    api.renderTracks([score.tracks[i]]);
  }
  let harp = {}; // дорожки губной гармошки: { shift } — на сколько полутонов выше записи играть
  api.scoreLoaded.on((s) => {
    score = s;
    harp = {};
    s.tracks.forEach((t, i) => {
      if (!isHarpTrack(t)) return;
      const beats = t.staves[0].bars.flatMap((b) => b.voices.flatMap((v) => v.beats));
      const shift = harpShift(beats.flatMap((be) => be.notes.filter((n) => !n.isTieDestination).map((n) => n.realValue)));
      harp[i] = { shift };
      // над нотами — номера отверстий
      beats.forEach((be) => {
        const ns = be.notes.filter((n) => !n.isTieDestination);
        if (ns.length) be.text = ns.map((n) => harpLabel(HARP_MAP.get(n.realValue + shift))).join(' ');
      });
    });
    if (song.local !== false && song.format !== 'tex' && s.title && onMeta) onMeta(s.title, s.artist);
    const guessed = guessRoles(s);
    roles = s.tracks.map((_, i) => ss.roles[i] || guessed[i]);
    const mine = roleTrackIdx(myRole);
    viewTrack = mine >= 0 ? mine : 0;
    if (parts) {
      view.querySelectorAll('#memberChips .chip').forEach((c) => {
        const t = parts.find((p) => p.member === c.dataset.member)?.track;
        if (t != null && roles[t]) c.className = `chip role role-${roles[t]}`;
        else c.style.opacity = 0.4;
      });
      $('memberChips').hidden = false;
      $('roleChips').hidden = true;
      if (myParts().length && s.tracks[myParts()[0].track]) viewTrack = myParts()[0].track;
    }
    if (resume?.track) {
      const ti = s.tracks.findIndex((t) => t.name === resume.track);
      if (ti >= 0) viewTrack = ti;
    }
    buildMixer();
    renderTrack(viewTrack);
    applyMix();
    setRoleChips();
  });
  // после перерисовки (смена партии, размер табов) — к текущему месту, а не в начало
  api.renderFinished.on(() => { $('scoreLoading')?.remove(); scrollTabsSoon(); });
  let scrollT = 0;
  function scrollTabsSoon() {
    clearTimeout(scrollT);
    scrollT = setTimeout(() => { try { if (!destroyed) api.scrollToCursor(); } catch {} }, 80);
  }
  api.error.on((err) => {
    console.error(err);
    const el = $('scoreLoading') || view.querySelector('.score-wrap');
    if (!el) return;
    if (!$('scoreLoading')) { const d = document.createElement('div'); d.id = 'scoreLoading'; d.className = 'score-loading'; el.prepend(d); }
    $('scoreLoading').innerHTML = `Не получилось открыть ноты.<br><small>${esc(err?.message || String(err))}</small><br><small>Проверьте, что это файл Guitar Pro / MusicXML, или скачайте его заново.</small>`;
    $('stage').querySelector('#chordNow').textContent = '⚠';
    toast('Файл не открылся — подробности в окне нот');
    try { setView('score'); } catch {}
  });
  api.soundFontLoad?.on?.((e) => {
    const p = Math.round((e.loaded / Math.max(1, e.total)) * 100);
    $('btnPlay').title = `Загрузка звуков ${p}%`;
  });
  api.playerReady.on(() => {
    $('btnPlay').disabled = false;
    $('btnPlay').title = 'Играть / пауза (пробел)';
    // если место восстановили до готовности плеера — повторяем перемотку
    if (pendingSeek != null) setTimeout(() => { if (pendingSeek != null && !pos.playing) { api.tickPosition = pendingSeek; pos.tick = pendingSeek; draw(true); } }, 50);
  });
  api.midiLoaded.on(() => {
    if (pendingRestore && performance.now() < pendingRestore.until) {
      const r = pendingRestore;
      pendingRestore = null;
      api.tickPosition = r.tick;
      pos.tick = r.tick;
      if (r.play) setTimeout(() => api.play(), 60);
    }
    pendingRestore = null;
    buildTimeline();
    updStageLayout();
    draw(true);
    if (!startApplied) { startApplied = true; applyStart(); }
  });
  api.playerStateChanged.on((e) => {
    pos.playing = e.state === 1;
    if (pos.playing) pendingSeek = null;
    if (!pos.playing) saveLast();
    pos.playing ? requestWake() : releaseWake();
    onRecPlayerState(pos.playing);
    $('btnPlay').textContent = pos.playing ? '❚❚' : '▶';
    if (pos.playing) loopTick();
  });
  api.playerPositionChanged.on((e) => {
    // распознаём, что петля прошла круг (позиция прыгнула назад)
    if (!e.isSeek && e.currentTick + TPQ < lastTick && pos.playing && loop) onPassComplete();
    // переход (часть песни, ◀ ▶, продолжить) — табы сами прокручиваются к этому месту, даже на паузе
    if (e.isSeek) scrollTabsSoon();
    // тап по такту вне повтора — повтор переезжает туда (тот же размер)
    if (e.isSeek && loop && bars.length) {
      const a = bars[loop.from], z = bars[loop.to];
      if (a && z && (e.currentTick < a.start || e.currentTick >= z.end)) setTimeout(() => moveLoopTo(e.currentTick), 0);
    }
    lastTick = e.currentTick;
    pos = { ...pos, tick: e.currentTick, at: performance.now(), tempo: e.modifiedTempo || e.originalTempo || 120, endTick: e.endTick || 1 };
    $('time').textContent = `${fmt(e.currentTime)} / ${fmt(e.endTime)}`;
    $('progLine').style.width = `${(e.currentTick / Math.max(1, e.endTick)) * 100}%`;
    if (!pos.playing) draw(true);
  });
  api.playerFinished.on(() => onPassComplete());


  // ---------- построение временной шкалы ----------
  function trackTimeline(ti) {
    const out = [];
    const cache = api.tickCache;
    if (!cache || !score) return out;
    const track = score.tracks[ti];
    const staff = track.staves[0];
    const tuning = staff.tuning || [];
    for (const mbl of cache.masterBars) {
      const bar = staff.bars[mbl.masterBar.index];
      if (!bar) continue;
      for (const voice of bar.voices) {
        for (const beat of voice.beats) {
          if (beat.isRest || !beat.notes.length) continue;
          // залигованная нота с бендом остаётся: на ней держат или опускают подтяжку
          const notes = beat.notes.filter((n) => !n.isTieDestination || (n.hasBend && !staff.isPercussion)).map((n) => {
            const midi = n.realValue;
            const s = staff.isPercussion || !tuning.length ? null : tuning.length - n.string + 1;
            // хай-хэт: в Guitar Pro 7 артикуляция 4 — полуоткрытый, 5 — открытый (обе звучат как MIDI 46)
            const hh = staff.isPercussion && midi === 46 ? (n.percussionArticulation === 4 ? 'half' : 'open') : staff.isPercussion && [42, 44].includes(midi) ? 'closed' : null;
            const bend = n.hasBend && n.bendPoints?.length ? { type: n.bendType, pts: n.bendPoints.map((b) => ({ offset: b.offset, value: b.value })) } : null;
            return { s, f: n.fret, midi, hh, pad: staff.isPercussion ? drumPadFor(midi) : null, dead: n.isDead, bend, tied: n.isTieDestination };
          });
          if (notes.length) out.push({ tick: mbl.start + beat.playbackStart, dur: beat.playbackDuration, notes, beat });
        }
      }
    }
    out.sort((a, b) => a.tick - b.tick);
    return out;
  }
  // Барабаны бывают разбиты на несколько дорожек (бочка, малый, хэт, тарелки — как в «Дороге в небо»).
  // Барабанщику показываем их вместе: одна установка и одни кружки на всю ударную установку.
  const kitTracks = () => score.tracks.map((t, i) => (t.staves[0]?.isPercussion ? i : -1)).filter((i) => i >= 0);
  function viewTimeline(ti) {
    if (!score?.tracks[ti]?.staves[0]?.isPercussion || kitTracks().length < 2) return trackTimeline(ti);
    const byTick = new Map();
    for (const j of kitTracks()) for (const x of trackTimeline(j)) {
      const notes = x.notes.filter((n) => n.pad); // бубен и прочее, чего нет на установке, не показываем
      if (!notes.length) continue;
      const e = byTick.get(x.tick);
      if (e) { e.notes.push(...notes); e.dur = Math.max(e.dur, x.dur); }
      else byTick.set(x.tick, { ...x, notes: [...notes] });
    }
    return [...byTick.values()].sort((a, b) => a.tick - b.tick);
  }
  // дорожки партии: у барабанщика — вся установка (для «Без меня» / «Только я»)
  const partTracks = (p) => (score?.tracks[p.track]?.staves[0]?.isPercussion ? kitTracks() : [p.track]);
  function buildTimeline() {
    const cache = api.tickCache;
    if (!cache || !score) return;
    bars = cache.masterBars.map((m, i) => ({ start: m.start, end: m.end, num: m.masterBar.timeSignatureNumerator, den: m.masterBar.timeSignatureDenominator, index: i, scoreBar: m.masterBar.index + 1, mb: m.masterBar }));
    // секции
    sections = [];
    bars.forEach((b) => {
      if (b.mb.section) sections.push({ name: b.mb.section.text || b.mb.section.marker || 'Часть', start: b.start, end: null });
    });
    if (!sections.length) {
      // без разметки — делим по 8 тактов
      for (let i = 0; i < bars.length; i += 8) sections.push({ name: `Такты ${i + 1}–${Math.min(bars.length, i + 8)}`, start: bars[i].start, end: null });
    }
    sections.forEach((s, i) => (s.end = i + 1 < sections.length ? sections[i + 1].start : bars[bars.length - 1].end));
    buildChords(cache);
    buildLyrics(cache);
    // склеиваем повторы подряд для ленты аккордов
    timeline = viewTimeline(viewTrack);
    renderSections();
    renderChordStrip();
    renderBest();
  }

  // Аппликатура аккорда по реальным нотам удара (6-струнная гитара): тонкая→толстая, -1 = не звучит
  function shapeOfBeat(beat, staff) {
    const n = staff.tuning?.length;
    if (n !== 6 || beat.notes.length < 3) return null;
    const frets = [-1, -1, -1, -1, -1, -1];
    for (const note of beat.notes) {
      if (note.isTieDestination && !note.fret) continue;
      frets[n - note.string] = note.fret;
    }
    return frets.filter((f) => f >= 0).length >= 3 ? frets : null;
  }
  // Аккорды песни: в каждом такте берём подписи самой «аккордовой» дорожки, где они есть
  // (ритм → клавиши → прочее → соло). Если подписей нет совсем — распознаём по нотам.
  function buildChords(cache) {
    const prio = { rhythm: 0, keys: 1, bass: 3, vocals: 4, lead: 2 };
    const order = score.tracks.map((t, i) => i).filter((i) => !score.tracks[i].staves[0].isPercussion)
      .sort((a, b) => (prio[roles[a]] ?? 2) - (prio[roles[b]] ?? 2));
    const ev = [];
    for (const m of cache.masterBars) {
      let found = null;
      for (const ti of order) {
        const staff = score.tracks[ti].staves[0];
        const bar = staff.bars[m.masterBar.index];
        const beats = bar?.voices[0]?.beats || [];
        const labelled = beats.filter((b) => b.chordId != null && b.chord?.name);
        if (!labelled.length) continue;
        found = labelled.map((b) => {
          // форма: сам удар или следующий аккордовый удар в такте этой же дорожки
          let shape = shapeOfBeat(b, staff);
          if (!shape) for (const nb of beats) if (nb.playbackStart >= b.playbackStart && (shape = shapeOfBeat(nb, staff))) break;
          // если у этой дорожки формы нет, ищем на ритм-гитаре в этот момент
          if (!shape) for (const tj of order) {
            const st2 = score.tracks[tj].staves[0];
            const b2 = st2.bars[m.masterBar.index]?.voices[0]?.beats.find((x) => x.playbackStart >= b.playbackStart && shapeOfBeat(x, st2));
            if (b2) { shape = shapeOfBeat(b2, st2); break; }
          }
          return { tick: m.start + b.playbackStart, name: b.chord.name, shape };
        });
        break;
      }
      if (found) ev.push(...found);
    }
    if (!ev.length) {
      // подписей нет: распознаём по самой аккордовой дорожке
      let best = null;
      order.forEach((ti) => {
        const tl = trackTimeline(ti);
        const c = tl.filter((x) => x.notes.length >= 3).length;
        if (!best || c > best.c) best = { c, tl, ti };
      });
      best?.tl.forEach((x) => {
        if (x.notes.length < 3) return;
        const nm = detectChord(x.notes.map((n) => n.midi));
        if (nm) ev.push({ tick: x.tick, name: nm, shape: shapeOfBeat(x.beat, score.tracks[best.ti].staves[0]) });
      });
    }
    ev.sort((a, b) => a.tick - b.tick);
    chordEvents = [];
    for (const e of ev) {
      const last = chordEvents[chordEvents.length - 1];
      if (!last || last.name !== e.name) chordEvents.push(e);
      else if (!last.shape && e.shape) last.shape = e.shape;
    }
    lastChordIdx = -2;
  }
  function pickChords() {} // аккорды общие для всех партий, пересчитывать при смене дорожки не нужно

  // Форма аккорда для показа: по нотам таба, иначе из библиотеки. Заготовки Songsterr (showDiagram=false) не используем.
  // ---------- Слова песни (караоке по вокальной дорожке из таба) ----------
  let lyricLines = []; // [{start, end, words:[{tick, text}]}]
  let lyrOn = localStorage.getItem('kb-lyrics') !== 'off';
  let lastLyrKey = '';
  function buildLyrics(cache) {
    lyricLines = [];
    // вокальная дорожка с наибольшим количеством слов
    let best = null;
    score.tracks.forEach((t) => {
      const words = [];
      for (const m of cache.masterBars) {
        const bar = t.staves[0]?.bars[m.masterBar.index];
        bar?.voices.forEach((v) => v.beats.forEach((b) => {
          const txt = (b.lyrics || []).filter((x) => x && x.trim()).join(' ').trim();
          if (txt) words.push({ tick: m.start + b.playbackStart, dur: b.playbackDuration, text: txt });
        }));
      }
      if (words.length && (!best || words.length > best.length)) best = words;
    });
    if (!best) return;
    best.sort((a, b) => a.tick - b.tick);
    // строки — как в тексте песни: по точкам и паузам, длинные — по запятой; никогда не посреди слова («Сосе-|ди»)
    let line = null;
    for (const w of best) {
      const prev = line?.words[line.words.length - 1];
      const gap = prev ? w.tick - (prev.tick + prev.dur) : Infinity;
      const len = line ? line.words.reduce((a, x) => a + x.text.length, 0) : 0;
      const midWord = prev && /-$/.test(prev.text);
      const stop = prev && /[.!?…;:]["»)]?$/.test(prev.text);
      const comma = prev && /,["»)]?$/.test(prev.text);
      if (!line || (!midWord && ((gap > TPQ * 1.5 && len >= 14) || gap > TPQ * 4 || stop || (comma && len > 24) || len > 44))) {
        line = { start: w.tick, end: w.tick + w.dur, words: [] };
        lyricLines.push(line);
      }
      line.words.push(w);
      line.end = w.tick + w.dur;
    }
    $('lyrToggle').hidden = false;
    $('lyrShiftCard').hidden = false;
    showLyrShift();
    $('lyrToggle').classList.toggle('on', lyrOn);
    $('lyrics').hidden = !lyrOn;
    $('stage').classList.toggle('has-lyrics', lyrOn);
  }
  // слог «при-» + «вет» склеиваем без пробела
  const joinWords = (ws, cur) => ws.map((w, i) => {
    const glue = /-$/.test(w.text);
    const t = esc(w.text.replace(/-$/, '').replace(/\+/g, ' ')); // «в+ночь» в табах Songsterr — это «в ночь»
    const cls = cur == null ? '' : i < cur ? 'sung' : i === cur ? 'now' : '';
    return `<span class="${cls}">${t}</span>${glue ? '' : ' '}`;
  }).join('');
  // Сдвиг слов для этой песни (мс, «+» — слова позже): певец часто поёт чуть позади сетки таба,
  // а блютус-наушники запаздывают со звуком — подсветка тогда спешит. Запоминается на этом устройстве.
  const LYR_SHIFT = 'kb-lyr-shift:' + song.id;
  let lyrShift = +(localStorage.getItem(LYR_SHIFT) || 0);
  function showLyrShift() {
    $('lyrShiftVal').textContent = lyrShift === 0 ? '0 мс' : `${lyrShift > 0 ? 'позже на ' : 'раньше на '}${Math.abs(lyrShift)} мс`;
  }
  view.querySelectorAll('[data-ls]').forEach((b) => b.addEventListener('click', () => {
    const d = +b.dataset.ls;
    lyrShift = d === 0 ? 0 : Math.max(-1000, Math.min(1000, lyrShift + d));
    if (lyrShift) localStorage.setItem(LYR_SHIFT, lyrShift); else localStorage.removeItem(LYR_SHIFT);
    showLyrShift();
    lastLyrKey = '';
    draw(true);
  }));
  function drawLyrics(tick) {
    if (!lyrOn || !lyricLines.length) return;
    if (lyrShift) tick -= (lyrShift * pos.tempo * TPQ) / 60000;
    // текущая строка: та, что звучит, или ближайшая следующая (показываем заранее)
    let li = lyricLines.findIndex((l) => tick < l.end + TPQ / 2);
    if (li < 0) {
      // слова закончились — не держим на экране последнюю строку до конца песни
      // слова закончились — прячем окошко, место нужнее табам
      if (lastLyrKey !== 'end') { lastLyrKey = 'end'; $('lyrics').hidden = true; }
      return;
    }
    if ($('lyrics').hidden) $('lyrics').hidden = false;
    const line = lyricLines[li];
    let cur = -1;
    line.words.forEach((w, i) => { if (tick + 40 >= w.tick) cur = i; });
    const before = tick < line.start - TPQ * 4; // до строки ещё далеко — проигрыш
    const key = li + ':' + cur + ':' + before;
    if (key === lastLyrKey) return;
    lastLyrKey = key;
    const next = lyricLines[li + 1];
    const barOfTick = (t) => (bars.find((b) => t >= b.start && t < b.end) || bars[0])?.scoreBar;
    $('lyrics').innerHTML = before
      ? `<div class="lyr-wait">♪ проигрыш — слова с такта ${barOfTick(line.start)}</div><div class="lyr-next">${joinWords(line.words)}</div>`
      : `<div class="lyr-line">${joinWords(line.words, cur)}</div>${next ? `<div class="lyr-next">${joinWords(next.words)}</div>` : ''}`;
  }
  view.querySelector('#lineupBtn')?.addEventListener('click', () => score && showLineupEditor());
  $('lyrToggle').addEventListener('click', () => {
    lyrOn = !lyrOn;
    localStorage.setItem('kb-lyrics', lyrOn ? 'on' : 'off');
    $('lyrToggle').classList.toggle('on', lyrOn);
    $('lyrics').hidden = !lyrOn;
    $('stage').classList.toggle('has-lyrics', lyrOn);
    lastLyrKey = '';
    draw(true);
  });

  function chordShape(ev) {
    if (!ev) return null;
    // полная форма из таба (если в нём звучит настоящий аккорд хотя бы на 4 струнах)
    if (ev.shape && ev.shape.filter((f) => f >= 0).length >= 4) return { name: ev.name, frets: ev.shape };
    // иначе стандартная аппликатура: библиотека → генератор аппликатур
    const lib = findChord(ev.name) || (ev.name.includes('/') ? null : findChord(ev.name.split('/')[0]));
    if (lib) return lib;
    try { const v = voicings(ev.name)[0]; if (v) return v; } catch {}
    return ev.shape ? { name: ev.name, frets: ev.shape } : null;
  }

  // ---------- отрисовка «сцены» ----------
  const curTick = () => {
    if (!pos.playing) return pos.tick;
    const dt = performance.now() - pos.at;
    const t = Math.min(pos.tick + (dt * pos.tempo * TPQ) / 60000, pos.endTick);
    // в повторе не «заглядываем» за его конец, пока плеер не прыгнул в начало
    return loop && bars[loop.to] && pos.tick < bars[loop.to].end ? Math.min(t, bars[loop.to].end - 1) : t;
  };
  const findIdx = (arr, tick) => {
    let lo = 0, hi = arr.length - 1, ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (arr[mid].tick <= tick) { ans = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return ans;
  };
  let lastChordIdx = -2, lastBarIdx = -2, lastBeatNum = -2;
  // «Гриф крупно» — тап по грифу
  let neckZoom = localStorage.getItem('kb-neck-zoom') === '1';
  let zoomWin = null;
  // Крупный отсчёт «4-3-2-1» только в такте перед вступлением выбранной партии
  function updCountdown(bar, bn) {
    const el = $('countBig');
    let show = '';
    if (me && parts && pos.playing) {
      const nb = bar.scoreBar;
      const inPart = myParts().some((p) => nb >= p.from && nb <= p.to);
      const next = myParts().filter((p) => p.from > nb).sort((a, b) => a.from - b.from)[0];
      if (!inPart && next && next.from - nb === 1) show = String(bar.num - bn);
    }
    if (el.hidden !== !show) el.hidden = !show;
    if (show && el.textContent !== show) {
      el.textContent = show;
      el.classList.remove('tick'); void el.offsetWidth; el.classList.add('tick');
    }
  }
  function draw(force = false) {
    if (destroyed || !bars.length) return;
    const tick = curTick();
    // такт и доля
    let bi = bars.findIndex((b) => tick >= b.start && tick < b.end);
    if (bi < 0) bi = tick >= (bars[bars.length - 1]?.end ?? 0) ? bars.length - 1 : 0;
    const bar = bars[bi];
    const beatLen = (TPQ * 4) / bar.den;
    const bn = Math.min(bar.num - 1, Math.floor((tick - bar.start) / beatLen));
    if (bi !== lastBarIdx || bn !== lastBeatNum || force) {
      lastBarIdx = bi; lastBeatNum = bn;
      $('barOf').innerHTML = `Такт <b>${bar.scoreBar}</b> из ${score.masterBars.length}`;
      // тонкая полоска такта: сегмент на каждую долю, текущий заполняется по ходу
      if ($('beatBar').childElementCount !== bar.num) $('beatBar').innerHTML = Array.from({ length: bar.num }, () => '<i><b></b></i>').join('');
      [...$('beatBar').children].forEach((seg, i) => { seg.classList.toggle('on', i === bn); seg.firstChild.style.width = i < bn ? '100%' : '0%'; });
      // лёгкая вспышка названия аккорда на сильную долю
      if (bn === 0 && pos.playing) { const cn = $('chordNow'); cn.classList.remove('pulse'); void cn.offsetWidth; cn.classList.add('pulse'); }
      updCountdown(bar, bn);
      renderSections(tick);
      updLineup(bar.scoreBar);
    }
    if (pos.playing) {
      const seg = $('beatBar').children[bn];
      if (seg) seg.firstChild.style.width = `${Math.min(100, ((tick - bar.start - bn * beatLen) / beatLen) * 100)}%`;
    }
    if (parts && mixMode === 'minus') applyTimedMix(curBarAhead());
    // аккорд
    const ci = findIdx(chordEvents, tick + 30);
    if (ci !== lastChordIdx || force) {
      lastChordIdx = ci;
      const cur = chordEvents[ci];
      const nxt = chordEvents.slice(ci + 1).find((e) => e.name !== cur?.name);
      const cname = cur?.name || (chordEvents.length ? '—' : '·');
      $('chordNow').textContent = cname;
      // длинные названия (Dadd9/F#) уменьшаем, чтобы влезали в ширину телефона
      $('chordNow').style.setProperty('--k', cname.length <= 3 ? 1 : cname.length <= 5 ? 0.78 : cname.length <= 7 ? 0.62 : 0.52);
      $('chordNext').textContent = nxt?.name || '—';
      const shape = chordShape(cur);
      $('chordDiag').innerHTML = shape && roles[viewTrack] !== 'drums' ? chordDiagramSVG(shape, { size: isMobile() ? 0.62 : 0.75, color: ROLE_COLOR[roles[viewTrack]] }) : '';
      view.querySelectorAll('#chordStrip button').forEach((b, i) => {
        b.classList.toggle('on', i === ci);
        b.classList.toggle('past', i < ci);
      });
      const onBtn = view.querySelector('#chordStrip button.on');
      if (onBtn && pos.playing) {
        // прокручиваем только саму ленту аккордов (scrollIntoView дёргал бы всю страницу)
        const strip = $('chordStrip');
        strip.scrollTo({
          left: onBtn.offsetLeft - strip.offsetLeft - (strip.clientWidth - onBtn.offsetWidth) / 2,
          top: onBtn.offsetTop - strip.offsetTop - (strip.clientHeight - onBtn.offsetHeight) / 2,
          behavior: 'smooth',
        });
      }
    }
    // гриф / пэды / клавиши
    const ti = findIdx(timeline, tick + 20);
    const active = ti >= 0 && tick < timeline[ti].tick + Math.max(timeline[ti].dur, TPQ / 4) ? ti : -1;
    if (active !== currentBeatIdx || force) {
      currentBeatIdx = active;
      renderViz(ti, active, chordEvents[ci]);
    }
    drawLyrics(tick);
    if (scoreFull) syncScoreBar();
    drawRibbon(tick);
  }
  // Барабаны: нарисованная установка (по умолчанию) или сетка пэдов
  let drumView = localStorage.getItem('kb-drumview') || 'kit';
  let hhState = 'closed', lastDrumBeat = null, lastFlashAt = 0, flashT = 0;
  const kitPiece = (n) => (n.midi === 44 ? 'hhp' : n.pad === 'hho' ? 'hh' : n.pad);
  function drumViz(el, cur, next) {
    playerEl.classList.add('is-drum');
    if (!el.querySelector('.dk')) {
      el.innerHTML = `<div class="dk"><div class="dk-top"><b class="dk-now">—</b>
        <span class="tabs dk-seg"><button data-dv="kit">Установка</button><button data-dv="pads">Сетка</button></span></div><div class="dk-body"></div></div>`;
      el.querySelector('.dk-seg').addEventListener('click', (e) => {
        const b = e.target.closest('[data-dv]');
        if (!b) return;
        e.stopPropagation();
        drumView = b.dataset.dv;
        localStorage.setItem('kb-drumview', drumView);
        el.querySelector('.dk-body').innerHTML = '';
        drumViz(el, cur, next);
      });
    }
    el.querySelectorAll('[data-dv]').forEach((b) => b.classList.toggle("on", b.dataset.dv === drumView));
    const body = el.querySelector('.dk-body');
    const notes = cur?.notes || [];
    const order = ['kick', 'snare', 'hh', 'hhp', 'crash', 'ride', 'tom1', 'tom2', 'floor'];
    const hit = new Set(notes.map(kitPiece));
    const open = notes.some((n) => n.hh === 'open' || n.hh === 'half');
    const half = notes.some((n) => n.hh === 'half');
    if (notes.length) el.querySelector('.dk-now').textContent = order.filter((p) => hit.has(p)).map((p) => (p === 'hh' && open ? (half ? 'Хай-хэт полуоткр.' : 'Хай-хэт откр.') : KIT_NAMES[p])).join(' + ');
    if (drumView === 'pads') {
      const ph = new Set(notes.map((n) => n.pad)), pn = new Set(next?.notes.map((n) => n.pad));
      body.innerHTML = `<div class="drumkit">${DRUM_PADS.map((p) => `<div class="pad ${ph.has(p.id) ? 'hit' : ''} ${pn.has(p.id) ? 'next' : ''}">${p.name}</div>`).join('')}</div>`;
      return;
    }
    if (!body.querySelector('svg')) body.innerHTML = drumKitSVG();
    const svg = body.querySelector('svg');
    // хай-хэт остаётся открытым до следующего удара по нему (как на настоящей установке)
    const hhNote = notes.find((n) => n.hh);
    if (hhNote) hhState = hhNote.hh;
    svg.classList.toggle('hh-open', hhState === 'open');
    svg.classList.toggle('hh-half', hhState === 'half');
    // вспышка — короткий импульс в момент удара (длина подстраивается под плотность ритма), а не горение всю долю
    if (cur && cur !== lastDrumBeat) {
      lastDrumBeat = cur;
      const now = performance.now();
      const ms = Math.max(50, Math.min(130, (now - lastFlashAt) * 0.45));
      lastFlashAt = now;
      clearTimeout(flashT);
      body.querySelectorAll('.kp.on').forEach((g) => g.classList.remove('on'));
      void svg.getBBox();
      body.querySelectorAll('.kp').forEach((g) => { if (hit.has(g.dataset.p)) g.classList.add('on'); });
      flashT = setTimeout(() => {
        body.querySelectorAll('.kp.on').forEach((g) => g.classList.remove('on'));
      }, ms);
    }
  }
  function renderViz(ti, active, chordEv) {
    const el = $('viz');
    if (!score) return;
    const role = roles[viewTrack];
    const color = ROLE_COLOR[role] || '#ffb547';
    const staff = score.tracks[viewTrack].staves[0];
    const cur = active >= 0 ? timeline[active] : null;
    const next = timeline[ti + 1] && (!cur || timeline[ti + 1] !== cur) ? timeline[ti + 1] : timeline[active + 1];
    if (staff.isPercussion) {
      drumViz(el, cur, next);
      return;
    }
    playerEl.classList.remove('is-drum');
    if (harp[viewTrack]) { harpViz(el, cur, next, color); return; }
    const tuning = staff.tuning;
    if (!tuning || !tuning.length || role === 'keys' || role === 'vocals') {
      const all = timeline.flatMap((x) => x.notes.map((n) => n.midi));
      const lo = Math.max(21, Math.min(...all, 60) - 2), hi = Math.min(108, Math.max(...all, 72) + 2);
      const on = new Map((cur?.notes || []).map((n) => [n.midi, color]));
      const nx = new Set((next?.notes || []).map((n) => n.midi));
      el.innerHTML = `<div class="fb-wrap">${pianoSVG({ from: lo - (lo % 12), to: hi + (11 - (hi % 12)), on, next: nx })}</div>`;
      return;
    }
    const maxFret = Math.max(0, ...timeline.map((x) => Math.max(...x.notes.map((n) => n.f || 0))));
    if (viewMode === 'learn' && isMobile()) {
      learnNeck(el, { tuning, maxFret, ti, active, cur, next, chordEv, role, color });
      return;
    }
    const vertical = isVertical();
    let frets = Math.min(24, Math.max(vertical ? 7 : el.clientWidth < 520 ? 7 : 12, maxFret + 1));
    let startFret = 0;
    if (neckZoom) {
      // «Гриф крупно»: только лады, где партия играет сейчас и в ближайшие такты (окно не дёргается без нужды)
      const tick = curTick(), span = (bars[0] ? bars[0].end - bars[0].start : TPQ * 4);
      const near = timeline.filter((x) => x.tick > tick - span && x.tick < tick + span * 2).flatMap((x) => x.notes.map((n) => n.f)).filter((f) => f > 0);
      const lo = near.length ? Math.min(...near) : 1, hi = near.length ? Math.max(...near) : 4;
      if (!zoomWin || lo < zoomWin.from + 1 || hi > zoomWin.to - 1 || zoomWin.to - zoomWin.from > Math.max(5, hi - lo + 3)) {
        const from = Math.max(0, lo - 1);
        zoomWin = { from, to: Math.min(24, Math.max(from + 5, hi + 1)) };
      }
      startFret = zoomWin.from;
      frets = zoomWin.to;
    }
    const { marks, sounding, hiFrets } = neckMarks({ cur, next, chordEv, role, color, tuning });
    el.innerHTML = vertical
      ? `<div class="vneck">${fretboardVerticalSVG({ tuning, frets, startFret, big: neckZoom, marks: marks.filter((m) => !m.bend).concat(marks.filter((m) => m.bend).map((m) => ({ ...m, bend: null }))), activeStrings: sounding.map((z) => z.s), activeColor: color })}</div>`
      : `<div class="fb-wrap">${fretboardSVG({ tuning, frets, startFret, marks, sounding, hiFrets })}</div>`;
  }

  // Губная гармошка: 10 отверстий, сверху ноты выдоха, снизу — вдоха; горит то, во что дуть сейчас
  function harpViz(el, cur, next, color) {
    const sh = harp[viewTrack].shift;
    const pick = (ev) => (ev?.notes || []).map((n) => HARP_MAP.get(n.midi + sh)).filter(Boolean);
    const now = pick(cur), nx = pick(next);
    const W = 36, X0 = 8, Y = 30, H = 34;
    let svg = `<svg viewBox="0 0 ${X0 * 2 + W * 10} 96" class="harp-svg">`;
    svg += `<rect x="${X0 - 4}" y="${Y - 4}" width="${W * 10 + 8}" height="${H + 8}" rx="8" fill="#2a2420" stroke="#5b4e44"/>`;
    for (let h = 1; h <= 10; h++) {
      const x = X0 + (h - 1) * W;
      const on = now.find((n) => n.h === h), soon = nx.find((n) => n.h === h);
      svg += `<text x="${x + W / 2}" y="${Y - 10}" class="harp-note${on && !on.draw ? ' on' : ''}" text-anchor="middle">${noteName(HARP_BLOW[h - 1] - sh)}</text>`;
      svg += `<text x="${x + W / 2}" y="${Y + H + 20}" class="harp-note${on && on.draw ? ' on' : ''}" text-anchor="middle">${noteName(HARP_DRAW[h - 1] - sh)}</text>`;
      svg += `<rect x="${x + 4}" y="${Y + 4}" width="${W - 8}" height="${H - 8}" rx="5" fill="${on ? color : '#14110f'}" ${soon && !on ? 'stroke="#f1e9df" stroke-dasharray="4 3" stroke-width="2"' : ''}/>`;
      svg += `<text x="${x + W / 2}" y="${Y + H / 2 + 6}" text-anchor="middle" class="harp-num${on ? ' on' : ''}">${h}</text>`;
    }
    svg += '</svg>';
    const say = now.length
      ? `<b style="color:${color}">${now.map(harpLabel).join(' ')}</b> ${now[0].draw ? 'вдох ↓' : 'выдох ↑'}${now.some((n) => n.bend) ? ' · бенд' : ''}`
      : nx.length ? `<span class="muted">дальше: <b>${nx.map(harpLabel).join(' ')}</b></span>` : '<span class="muted">пауза</span>';
    el.innerHTML = `<div class="harp"><div class="harp-now">${say}<span class="muted harp-key">гармошка До (C)${sh === 12 ? ', на октаву выше записи' : sh === -12 ? ', на октаву ниже записи' : ''}</span></div>${svg}</div>`;
  }

  // Метки грифа: ноты текущего и следующего такта — бледные кружки цвета ноты (виден рисунок фразы),
  // следующая нота — белое кольцо, текущая — крупная, с кругами; звучащая часть струны гаснет, пока нота звучит
  function neckMarks({ cur, next, chordEv, role, color, tuning }) {
    const marks = [];
    // бледная аппликатура аккорда — только если ЭТА партия сама играет аккорды в этом такте,
    // иначе это чужие аккорды (ритм-гитары) и они только отвлекают
    if (tuning.length === 6 && chordEv && role !== 'lead' && bars.length) {
      const bi = barIdxAt(cur ? cur.tick : curTick());
      const from = bars[bi].start, to = bars[bi].end;
      let chordy = false;
      for (let i = Math.max(0, findIdx(timeline, from - 1)); i < timeline.length && timeline[i].tick < to && !chordy; i++) {
        if (timeline[i].tick >= from && timeline[i].notes.filter((n) => !n.dead).length >= 3) chordy = true;
      }
      if (chordy) chordShape(chordEv)?.frets.forEach((f, i) => { if (f > 0) marks.push({ s: i + 1, f, color, ring: true, r: 12, opacity: 0.3 }); });
    }
    const curKey = new Set((cur?.notes || []).map((n) => `${n.s}:${n.f}`));
    if (bars.length) {
      const bi = barIdxAt(cur ? cur.tick : curTick());
      const from = bars[bi].start, to = (bars[bi + 1] || bars[bi]).end;
      const seen = new Set(curKey);
      for (let i = Math.max(0, findIdx(timeline, from - 1)); i < timeline.length && timeline[i].tick < to; i++) {
        if (timeline[i].tick < from) continue;
        for (const n of timeline[i].notes) {
          const k = `${n.s}:${n.f}`;
          if (!n.s || n.dead || n.tied || seen.has(k)) continue;
          seen.add(k);
          marks.push({ s: n.s, f: n.f, color: noteColor(n.midi), ring: true, r: 11, opacity: 0.55, label: noteName(n.midi) });
        }
      }
    }
    next?.notes.forEach((n) => n.s && !n.tied && marks.push({ s: n.s, f: n.f, color: '#ffffff', ring: true, r: 14, opacity: 0.85, label: '' }));
    const secs = pos.playing && cur ? (Math.max(cur.dur, TPQ / 4) / TPQ) * 60 / (pos.tempo || 120) : 0;
    const sounding = [];
    cur?.notes.forEach((n) => {
      if (!n.s) return;
      const c = n.dead ? '#9c8f84' : noteColor(n.midi);
      if (n.bend) {
        marks.push({ s: n.s, f: n.f, color: c, r: 14, label: noteName(n.midi), bend: { ...n.bend, secs }, bendText: bendLabel(n.bend) });
        return;
      }
      if (!n.dead) sounding.push({ s: n.s, f: n.f, color: c, secs });
      marks.push({ s: n.s, f: n.f, color: c, r: 15, pulse: pos.playing && !n.dead, label: n.dead ? '×' : noteName(n.midi) });
    });
    const hiFrets = (cur?.notes || []).map((n) => n.f).filter((f) => f > 0);
    return { marks, sounding, hiFrets };
  }

  // «Учить» на телефоне: гриф всегда одного размера (лады не сжимаются и не растягиваются),
  // а если партия уходит выше по грифу — он плавно сдвигается вбок, как камера за рукой
  const LN_K = 0.8; // масштаб чертежа fretboardSVG: лад ≈ 46 px
  let lnFrets = 0;
  function learnNeck(el, { tuning, maxFret, ti, active, cur, next, chordEv, role, color }) {
    if (!el.querySelector('.ln')) {
      el.innerHTML = '<div class="ln"><div class="ln-scroll"><div class="ln-board"></div></div><div class="ln-open"></div></div>';
      el.querySelector('.ln-scroll').addEventListener('scroll', (e) => el.querySelector('.ln').classList.toggle('panned', e.target.scrollLeft > 24), { passive: true });
    }
    const scroller = el.querySelector('.ln-scroll'), board = el.querySelector('.ln-board');
    const frets = Math.max(5, Math.min(24, maxFret + 1));
    const W = 100 + frets * 58;
    // если вся партия помещается — гриф на всю ширину; размер фиксируется на всю песню
    if (lnFrets !== frets || !board.style.width) {
      lnFrets = frets;
      board.style.width = Math.round(W * Math.max(LN_K, (scroller.clientWidth || 340) / W)) + 'px';
    }
    const k = board.offsetWidth / W;
    const { marks, sounding, hiFrets } = neckMarks({ cur, next, chordEv, role, color, tuning });
    board.innerHTML = fretboardSVG({ tuning, frets, marks, sounding, hiFrets });
    // струны с названиями и открытые ноты — всегда видны слева, даже когда гриф сдвинут
    const n = tuning.length, H = 44 + 26 * (n - 1) + 18;
    const openS = new Set((cur?.notes || []).filter((x) => x.s && x.f === 0 && !x.dead).map((x) => x.s));
    el.querySelector('.ln-open').innerHTML = `<svg viewBox="0 0 40 ${H}" style="height:${Math.round(H * k)}px">${tuning.map((m, i) => {
      const y = 22 + i * 26;
      return openS.has(i + 1)
        ? `<circle cx="22" cy="${y}" r="13" fill="${noteColor(m)}"/><text x="22" y="${y + 4}" fill="#1a1208" font-size="11" font-weight="800" text-anchor="middle" font-family="sans-serif">${noteName(m)}</text>`
        : `<text x="12" y="${y + 4}" fill="${noteColor(m)}" font-size="12" font-weight="700" font-family="sans-serif">${noteName(m)}</text>`;
    }).join('')}</svg>`;
    // сдвиг: держим в кадре ноты текущего и следующего такта; двигаем, только когда они выходят за край
    const fw = (W - 70) / (frets + 0.5);
    const xOf = (f) => (54 + (f - 0.5) * fw) * k;
    const tick = curTick(), span = bars[0] ? bars[0].end - bars[0].start : TPQ * 4;
    const near = [];
    for (let i = Math.max(0, ti); i < timeline.length && timeline[i].tick < tick + span; i++) timeline[i].notes.forEach((x) => x.f > 0 && near.push(x.f));
    if (!near.length) return;
    const vw = scroller.clientWidth, sl = scroller.scrollLeft;
    const lo = xOf(Math.min(...near)) - fw * k * 0.7, hi = xOf(Math.max(...near)) + fw * k * 0.7;
    // текущая нота (с запасом под подпись бенда) должна быть в кадре всегда
    const curF = (cur?.notes || []).map((x) => x.f).filter((f) => f > 0);
    const cLo = curF.length ? xOf(Math.min(...curF)) - 60 : null, cHi = curF.length ? xOf(Math.max(...curF)) + 70 : null;
    const curOut = cLo != null && (cLo < sl + (sl > 0 ? 40 : 0) || cHi > sl + vw);
    if (lo < sl + (sl > 0 ? 40 : 0) || hi > sl + vw || curOut) {
      let left = hi - lo > vw - 40 ? lo - 40 : lo - 40 - (vw - 40 - (hi - lo)) * 0.35;
      // весь такт не помещается — сдвигаем так, чтобы текущая нота не уходила за край
      if (cLo != null && (cHi > left + vw || cLo < left + 40)) left = cHi > left + vw ? cHi - vw : cLo - 40;
      scroller.scrollTo({ left: Math.max(0, Math.round(left)), behavior: pos.playing ? 'smooth' : 'auto' });
    }
  }

  // бегущая лента (как в видео-уроках): неподвижная линия, ноты едут справа налево
  const ribbon = $('ribbon');
  let lastRibbonAt = 0;
  function drawRibbon(tick) {
    // на телефонах ~30 кадров/с: экономим процессор для звука
    const nowT = performance.now();
    if (pos.playing && isMobile() && nowT - lastRibbonAt < 33) return;
    lastRibbonAt = nowT;
    if (!score || !ribbon.isConnected || ribbon.offsetParent === null) return;
    const dpr = window.devicePixelRatio || 1;
    const w = ribbon.clientWidth;
    const staff = score.tracks[viewTrack].staves[0];
    const role = roles[viewTrack];
    const color = ROLE_COLOR[role] || '#ffb547';
    const isDrum = staff.isPercussion;
    const isTab = !isDrum && staff.tuning?.length && role !== 'keys' && role !== 'vocals';
    const lanes = isDrum ? DRUM_PADS.map((p) => p.name) : isTab ? staff.tuning.map((m) => noteName(m)) : null;
    const h = isDrum ? (viewMode === 'learn' ? 170 : 190) : isTab ? 28 + staff.tuning.length * 22 : 150;
    if (ribbon.width !== Math.round(w * dpr) || ribbon.height !== Math.round(h * dpr)) {
      ribbon.width = Math.round(w * dpr); ribbon.height = Math.round(h * dpr); ribbon.style.height = h + 'px';
    }
    const c = ribbon.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    const left = 34;
    const headX = left + (w - left) * 0.28;
    const barTicks = bars[0] ? bars[0].end - bars[0].start : TPQ * 4;
    const ppt = ((w - left) * 0.5) / barTicks; // ~2 такта на экран
    const xOf = (t) => headX + (t - tick) * ppt;
    const top = 22;
    const laneH = lanes ? (h - top - 6) / lanes.length : 0;
    const yLane = (i) => top + laneH * i + laneH / 2;
    c.font = '700 11px -apple-system, sans-serif';
    c.textBaseline = 'middle';
    // линии дорожек
    if (lanes) lanes.forEach((name, i) => {
      c.strokeStyle = '#3a322b'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(left, yLane(i)); c.lineTo(w, yLane(i)); c.stroke();
      c.fillStyle = '#a89a8b'; c.textAlign = 'left';
      c.fillText(isDrum ? name.slice(0, 4) : name, 2, yLane(i));
    });
    // такты и аккорды
    for (const b of bars) {
      const x = xOf(b.start);
      if (x < left - 50 || x > w + 10) continue;
      c.strokeStyle = '#6f6458'; c.lineWidth = 1.5;
      c.beginPath(); c.moveTo(x, top - 4); c.lineTo(x, h - 4); c.stroke();
      c.fillStyle = '#6f6458'; c.textAlign = 'left'; c.fillText(String(b.index + 1), x + 3, 8);
    }
    for (const e of chordEvents) {
      const x = xOf(e.tick);
      if (x < left - 40 || x > w) continue;
      c.fillStyle = color; c.textAlign = 'left'; c.font = '800 13px -apple-system, sans-serif';
      c.fillText(e.name, x + 3, top - 10 + 14 > top ? 8 + 0 : 8);
      c.font = '700 11px -apple-system, sans-serif';
    }
    // ноты
    const from = tick - barTicks * 0.7, to = tick + barTicks * 2.2;
    let i0 = findIdx(timeline, from);
    if (i0 < 0) i0 = 0;
    if (!lanes) {
      // клавиши: «пиано-ролл»
      const all = timeline.map((x) => x.notes.map((n) => n.midi)).flat();
      const lo = Math.min(...all, 60), hi = Math.max(...all, 72);
      const yOf = (m) => h - 8 - ((m - lo) / Math.max(1, hi - lo)) * (h - top - 14);
      for (let i = i0; i < timeline.length && timeline[i].tick < to; i++) {
        const x = timeline[i];
        const past = x.tick + x.dur < tick;
        const now = x.tick <= tick && tick < x.tick + x.dur;
        x.notes.forEach((n) => {
          c.fillStyle = now ? color : past ? 'rgba(111,168,255,0.25)' : 'rgba(111,168,255,0.6)';
          const x1 = Math.max(left, xOf(x.tick)), x2 = xOf(x.tick + x.dur) - 2;
          if (x2 > x1) { c.beginPath(); c.roundRect(x1, yOf(n.midi) - 4, x2 - x1, 8, 3); c.fill(); }
        });
      }
    } else {
      for (let i = i0; i < timeline.length && timeline[i].tick < to; i++) {
        const x = timeline[i];
        const px = xOf(x.tick);
        if (px < left - 10) continue;
        const now = x.tick <= tick && tick < x.tick + Math.max(x.dur, TPQ / 4);
        const past = !now && x.tick < tick;
        for (const n of x.notes) {
          const lane = isDrum ? DRUM_PADS.findIndex((p) => p.id === n.pad) : n.s - 1;
          if (lane < 0) continue;
          const y = yLane(lane);
          const r = now ? 11 : 9;
          c.beginPath(); c.arc(px, y, r, 0, Math.PI * 2);
          c.fillStyle = now ? color : past ? '#2c2621' : '#14110f';
          c.fill();
          c.lineWidth = 2; c.strokeStyle = past ? '#4a3f35' : color; c.stroke();
          if (!isDrum) {
            c.fillStyle = now ? '#1a1208' : past ? '#6f6458' : '#f1e9df';
            c.textAlign = 'center';
            c.fillText(n.dead ? '×' : String(n.f), px, y + 0.5);
          }
        }
      }
    }
    // линия воспроизведения
    c.fillStyle = color;
    c.fillRect(headX - 1.5, top - 6, 3, h - top + 2);
    c.globalAlpha = 0.15; c.fillRect(headX - 8, top - 6, 16, h - top + 2); c.globalAlpha = 1;
  }

  let raf = 0;
  function loopTick() {
    cancelAnimationFrame(raf);
    const step = () => {
      if (destroyed) return;
      draw();
      if (pos.playing) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }
  window.addEventListener('resize', onResize);
  function onResize() { updStageLayout(); draw(true); }

  // ---------- части, аккорды, микшер ----------
  function renderSections(tick = curTick()) {
    const el = $('sections');
    if (!el) return;
    if (!el.dataset.built || el.childElementCount !== sections.length) {
      el.innerHTML = sections.map((s, i) => `<button class="chip" data-i="${i}">${esc(s.name)}</button>`).join('');
      el.dataset.built = '1';
    }
    [...el.children].forEach((b, i) => {
      const s = sections[i];
      b.classList.toggle('cur', tick >= s.start && tick < s.end);
      b.classList.toggle('loop', i === loopSection);
      if (bars.length && myParts().length) {
        const fromBar = (bars.find((x) => x.start >= s.start) || bars[0]).scoreBar;
        const toBar = (bars.find((x) => x.end >= s.end) || bars[bars.length - 1]).scoreBar;
        b.classList.toggle('mine', myParts().some((p) => p.from <= toBar && p.to >= fromBar));
      }
    });
  }
  // тап по строке «▶ Павел — соло…» — на начало своей партии (текущей или ближайшей)
  $('whoNow').addEventListener('click', (e) => {
    if (!me || !bars.length) return;
    e.stopPropagation();
    const nb = bars[barIdxAt(curTick())].scoreBar;
    const p = myParts().filter((x) => x.to >= nb).sort((a, b) => a.from - b.from)[0] || myParts().sort((a, b) => a.from - b.from)[0];
    const b = p && bars.find((x) => x.scoreBar === p.from);
    if (!b) return;
    if (loop) setLoop(loop.scope === 'riff' ? 'part' : loop.scope, b.start);
    api.tickPosition = b.start; pos.tick = b.start;
    draw(true);
    scrollTabsSoon();
    toast(`Такт ${p.from}: ${p.note || 'ваша партия'}`);
  });
  $('sections').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const s = sections[+b.dataset.i];
    // тап по части — всегда на её начало; если включён повтор, он переезжает на эту часть
    if (loop) setLoop(loop.scope === 'riff' ? 'part' : loop.scope, s.start);
    api.tickPosition = s.start;
    pos.tick = s.start;
    draw(true);
    scrollTabsSoon();
    renderSections();
  });
  function renderChordStrip() {
    const secStarts = new Set(sections.map((s) => s.start));
    $('chordStrip').innerHTML = chordEvents.length
      ? chordEvents.map((e, i) => {
          const isSec = [...secStarts].some((t) => Math.abs(t - e.tick) < TPQ / 2);
          return `<button data-i="${i}" class="${isSec ? 'sec-start' : ''}">${esc(e.name)}</button>`;
        }).join('')
      : '<span class="muted small">В табах нет подписей аккордов и не удалось их распознать</span>';
  }
  $('chordStrip').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) api.tickPosition = chordEvents[+b.dataset.i].tick;
  });

  function buildMixer() {
    $('mixer').innerHTML = score.tracks.map((t, i) => `
      <div class="mixer-row role-${roles[i]} ${i === viewTrack ? 'viewing' : ''}" data-i="${i}">
        <span class="dot role-dot"></span>
        <div class="name" title="${esc(t.name)}">${esc(prettyTrack(t.name, roles[i]).title)}${prettyTrack(t.name).who ? ` <span class="muted" style="font-weight:500">· ${esc(prettyTrack(t.name).who)}</span>` : ''}<small>${parts ? [...new Set(parts.filter((p) => p.track === i).map((p) => memberName(p.member)))].join(', ') || roleName(roles[i]) : roleName(roles[i])}</small></div>
        <select data-act="role" aria-label="Роль партии">${ROLES.map((r) => `<option value="${r.id}" ${r.id === roles[i] ? 'selected' : ''}>${r.short}</option>`).join('')}</select>
        <button class="btn small ${i === viewTrack ? 'on' : ''}" data-act="view" title="Показать табы этой партии">👁</button>
        <button class="btn small" data-act="mute" title="Заглушить">M</button>
      </div>`).join('');
  }
  $('mixer').addEventListener('change', (e) => {
    const row = e.target.closest('.mixer-row');
    if (e.target.dataset.act === 'role') {
      const i = +row.dataset.i;
      roles[i] = e.target.value;
      ss.roles[i] = e.target.value;
      save();
      buildMixer();
      applyMix();
    }
  });
  $('mixer').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const i = +btn.closest('.mixer-row').dataset.i;
    if (btn.dataset.act === 'view') setViewTrack(i);
    if (btn.dataset.act === 'mute') {
      muted.has(i) ? muted.delete(i) : muted.add(i);
      api.changeTrackMute([score.tracks[i]], muted.has(i) || timedMuted.has(i));
      updMuteButtons();
    }
  });
  let pendingRestore = null;
  let startApplied = false;
  // Сразу к делу: «Учить рифф» (петля на риффе, 60%) или «Продолжить» (то же место и скорость)
  function loopBars(from, to) {
    const a = bars.findIndex((b) => b.scoreBar === from), z = bars.length - 1 - [...bars].reverse().findIndex((b) => b.scoreBar === to);
    if (a < 0 || z >= bars.length) return false;
    applyLoop(a, z, 'riff');
    api.tickPosition = bars[a].start;
    pos.tick = bars[a].start;
    return true;
  }
  function showLineupEditor() {
    openLineupEditor({ score, songId: song.id, title: song.title, prettyTrack, roles,
      onSaved: () => {
        // перерисовать плеер с новым составом (и убрать «/lineup» из адреса, чтобы окно не открылось снова)
        const plain = '#/song/' + encodeURIComponent(song.id);
        if (location.hash !== plain) location.hash = plain;
        else window.dispatchEvent(new HashChangeEvent('hashchange'));
      } });
  }
  function applyStart() {
    if (song.startMode === 'lineup' && isLeader() && !song.personal) { setTimeout(showLineupEditor, 400); }
    const riff = song.riff;
    if (song.startMode === 'riff' && riff) {
      if (score.tracks[riff.track] && riff.track !== viewTrack) setViewTrack(riff.track);
      setTimeout(() => {
        if (loopBars(riff.from, riff.to)) {
          setSpeed(60);
          toast(`${song.category === 'solo' ? 'Соло' : 'Рифф'}: такты ${riff.from}–${riff.to} по кругу на 60%. «Разгон» — поднять темп до 100%`);
          draw(true);
        }
      }, 300);
    } else if (resume) {
      if (resume.speed) setSpeed(resume.speed);
      if (resume.tick > 0) {
        seekTo(resume.tick);
        if (song.startMode === 'resume' || resume.bar > 1) toast(`Продолжаем: такт ${resume.bar}, ${resume.speed || 100}%`);
      }
    }
    positionValid = true;
  }
  // перемотка, которая переживает готовность плеера (до playerReady позиция может сброситься)
  function seekTo(tick) {
    api.tickPosition = tick;
    pos.tick = tick;
    lastTick = tick;
    draw(true);
    pendingSeek = tick;
  }
  let pendingSeek = null;
  const getLast = () => { try { return JSON.parse(localStorage.getItem('kb-last') || 'null'); } catch { return null; } };
  function saveLast() {
    if (!score || !positionValid) return;
    try {
      localStorage.setItem('kb-last', JSON.stringify({ id: song.id, title: song.title, artist: song.artist || '', member: me, track: score.tracks[viewTrack]?.name || '', trackLabel: prettyTrack(score.tracks[viewTrack]?.name, roles[viewTrack]).title, tick: Math.round(pos.tick), bar: bars.find((b) => pos.tick >= b.start && pos.tick < b.end)?.scoreBar || 1, speed: Math.round(api.playbackSpeed * 100), at: Date.now() }));
    } catch {}
  }
  function setViewTrack(i) {
    viewTrack = i;
    buildMixer();
    // перерисовка табов пересобирает MIDI и сбрасывает позицию — запоминаем и восстанавливаем
    if (bars.length) {
      pendingRestore = { tick: curTick(), play: pos.playing, until: performance.now() + 4000 };
    }
    renderTrack(i);
    timeline = viewTimeline(i);
    lnFrets = 0;

    currentBeatIdx = -2;
    applyMix();
    setRoleChips();
    updStageLayout();
    draw(true);
  }
  function setRoleChips() {
    view.querySelectorAll('#roleChips .chip').forEach((c) => {
      const has = roles.includes(c.dataset.role);
      c.classList.toggle('on', c.dataset.role === roles[viewTrack]);
      c.hidden = !has; // партий, которых нет в файле, не показываем — остальные помещаются в одну строку
    });
    view.querySelectorAll('#memberChips .chip').forEach((c) => c.classList.toggle('on', c.dataset.member === me));
    view.querySelectorAll('#mixMode .chip').forEach((c) => c.classList.toggle('on', c.dataset.mix === mixMode));
    $('mixCycle').textContent = { all: '🎧 Все', minus: '🎧 Без меня', solo: '🎧 Только я' }[mixMode];
    $('mixCycle').classList.toggle('on', mixMode !== 'all');
    $('readiness').value = ss.readiness[roles[viewTrack]] ?? 0;
    renderBest();
  }
  $('roleChips').addEventListener('click', (e) => {
    const c = e.target.closest('.chip');
    if (!c || !score) return;
    const i = roleTrackIdx(c.dataset.role);
    if (i < 0) return toast('В этом файле нет такой партии — назначьте роль в списке «Партии»');
    st.profile.role = c.dataset.role;
    save();
    setViewTrack(i);
  });
  $('mixCycle').addEventListener('click', () => {
    view.querySelector(`#mixMode [data-mix="${{ all: 'minus', minus: 'solo', solo: 'all' }[mixMode]}"]`)?.click();
  });
  // размер табов: 4 ступени, запоминается; меняется только по кнопке, сам по себе — никогда
  $('tabSize').addEventListener('click', () => {
    if (!score) return;
    tabSize = (tabSize + 1) % TAB_SIZES.length;
    localStorage.setItem('kb-tab-size', tabSize);
    if (bars.length) pendingRestore = { tick: curTick(), play: pos.playing, until: performance.now() + 4000 };
    renderTrack(viewTrack);
    toast(`Размер табов: ${['мелко', 'обычно', 'крупно', 'очень крупно'][tabSize]}`);
  });
  $('mixMode').addEventListener('click', (e) => {
    const c = e.target.closest('.chip');
    if (!c) return;
    mixMode = c.dataset.mix;
    applyMix();
    setRoleChips();
    toast({ all: 'Играют все партии', minus: 'Минусовка: ваша партия выключена — играйте сами!', solo: 'Только ваша партия' }[mixMode]);
  });
  function applyMix() {
    if (!score) return;
    const tr = score.tracks;
    api.changeTrackSolo(tr, false);
    api.changeTrackMute(tr, false);
    timedMuted.clear();
    if (muted.size) api.changeTrackMute([...muted].map((i) => tr[i]).filter(Boolean), true); // ручные «M» сохраняем
    updMuteButtons();
    if (myParts().length) {
      // по составу группы: глушим/солируем только мои дорожки и только в моих тактах
      const mine = [...new Set(myParts().flatMap(partTracks))].map((i) => tr[i]).filter(Boolean);
      if (mixMode === 'solo') api.changeTrackSolo(mine, true);
      if (mixMode === 'minus') applyTimedMix(curBarAhead());
      return;
    }
    if (mixMode === 'minus') api.changeTrackMute([tr[viewTrack]], true);
    if (mixMode === 'solo') api.changeTrackSolo([tr[viewTrack]], true);
  }
  const timedMuted = new Set();
  // какие дорожки звучат в режиме «Только я»
  const soloSet = () => (myParts().length ? new Set(myParts().flatMap(partTracks)) : new Set([viewTrack]));
  function updMuteButtons() {
    view.querySelectorAll('.mixer-row').forEach((row) => {
      const i = +row.dataset.i;
      const b = row.querySelector('[data-act="mute"]');
      if (!b) return;
      const soloOff = mixMode === 'solo' && !soloSet().has(i);
      b.classList.toggle('on', muted.has(i) || timedMuted.has(i) || soloOff);
      row.classList.toggle('silent', soloOff || muted.has(i) || timedMuted.has(i));
      b.title = timedMuted.has(i) ? 'Заглушено: сейчас ваши такты («Без меня»)' : 'Заглушить';
    });
  }
  // номер такта в партитуре (как в составе группы и в Songsterr) с небольшим упреждением
  function curBarAhead() {
    // синтезатор готовит звук заранее (буфер), поэтому глушим с упреждением на длину буфера
    const ahead = ((AUDIO_BUFFER_MS + 150) / 1000) * (pos.tempo / 60) * TPQ;
    const t = curTick() + ahead;
    const b = bars.find((x) => t >= x.start && t < x.end) || bars[0];
    return b ? b.scoreBar : 1;
  }
  function applyTimedMix(bar) {
    if (!score || mixMode !== 'minus' || !myParts().length) return;
    const want = new Set(myParts().filter((p) => bar >= p.from && bar <= p.to).flatMap(partTracks));
    let changed = false;
    for (const t of [...timedMuted]) if (!want.has(t)) { if (!muted.has(t)) api.changeTrackMute([score.tracks[t]], false); timedMuted.delete(t); changed = true; }
    for (const t of want) if (!timedMuted.has(t)) { api.changeTrackMute([score.tracks[t]], true); timedMuted.add(t); changed = true; }
    if (changed) updMuteButtons();
  }
  let lastWhoBar = -1;
  let lastMySeg = null;
  function updLineup(bar) {
    if (!parts) return;
    if (bar === lastWhoBar) return;
    lastWhoBar = bar;
    const now = partsAt(bar);
    const el = $('whoNow');
    el.hidden = false;
    const mineNow = now.filter((p) => p.member === me);
    // моя партия перешла на другую дорожку (например, с перебора на соло) — переключаем гриф и табы.
    // Только в момент перехода: если человек сам открыл чужую дорожку (👁), не мешаем.
    // у одного человека две партии сразу (бас и вставка гармошки) — главнее короткая вставка
    mineNow.sort((a, b) => (a.to - a.from) - (b.to - b.from));
    const seg = mineNow[0] || null;
    const myTracks = new Set(myParts().map((p) => p.track));
    const switched = seg && seg.track !== viewTrack && myTracks.has(viewTrack); // смотрю свою дорожку, а играть надо на другой
    if (seg) lastMySeg = seg;
    if (switched && score.tracks[seg.track]) {
      lastWhoBar = -1;
      setViewTrack(seg.track);
      toast(`Переход: ${prettyTrack(score.tracks[mineNow[0].track].name, roles[mineNow[0].track]).title}`);
      return;
    }
    let status = '';
    if (me) {
      if (mineNow.length) {
        const p = mineNow[0];
        const notes = mineNow.map((x) => x.note).filter(Boolean).join(' + ');
        status = `<b class="you">▶ ${esc(memberName(me))}${notes ? ' — ' + esc(notes) : ''}</b> <span class="muted">до такта ${p.to}</span>`;
      } else {
        const next = myParts().filter((p) => p.from > bar).sort((a, b) => a.from - b.from)[0];
        status = next
          ? `<b class="wait">${esc(memberName(me))}: выход через ${next.from - bar} ${plural(next.from - bar, 'такт', 'такта', 'тактов')}</b> <span class="muted">(такт ${next.from}${next.note ? ', ' + esc(next.note) : ''})</span>`
          : `<b class="muted">${esc(memberName(me))}: партия закончилась</b>`;
      }
    }
    const others = now.filter((p) => p.member !== me).map((p) => {
      const m = members.find((x) => x.id === p.member);
      return `<span class="role-${m?.role}"><span class="dot role-dot"></span> ${esc(memberName(p.member))}${p.note ? ` <span class="muted">${esc(p.note)}</span>` : ''}</span>`;
    });
    el.innerHTML = `${status}<div class="who-list">${others.join('')}</div>`;
  }
  function plural(n, one, few, many) {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  }
  $('memberChips').addEventListener('click', (e) => {
    const c = e.target.closest('.chip');
    if (!c || !score) return;
    me = c.dataset.member;
    lastMySeg = null;
    ss.member = me;
    save();
    lastWhoBar = -1;
    const curBar = curBarAhead();
    const t = (myParts().find((p) => curBar >= p.from && curBar <= p.to) || myParts()[0])?.track;
    if (t != null && score.tracks[t]) setViewTrack(t);
    else { setRoleChips(); toast(`У ${memberName(me)} нет партии в этой песне`); }
    renderSections();
  });

  // ---------- транспорт ----------
  // Звук включаем прямо в нажатии ▶: браузеры (особенно iPhone) дают запустить звук только из жеста пользователя
  function playPauseWithSound() {
    try { api.player?.output?.activate?.(); } catch {}
    // iPhone: один раз напомним про переключатель «Без звука» сбоку
    if (/iPhone|iPad/.test(navigator.userAgent) && !localStorage.getItem('kb-ios-tip')) {
      localStorage.setItem('kb-ios-tip', '1');
      toast('Нет звука? Выключите беззвучный режим (переключатель сбоку iPhone) и прибавьте громкость');
    }
    const wasPlaying = pos.playing;
    api.playPause();
    if (!wasPlaying) {
      const t0 = pos.tick;
      setTimeout(() => {
        // через 1,5 с позиция не сдвинулась — значит, звук не запустился
        if (!destroyed && pos.playing && Math.abs(pos.tick - t0) < 10) toast('Нет звука? Нажмите ▶ ещё раз. На iPhone проверьте переключатель «Без звука» сбоку.');
      }, 1500);
    }
  }
  $('btnPlay').addEventListener('click', playPauseWithSound);
  // Руки заняты инструментом: на телефоне тап по любому свободному месту сцены — играть / пауза.
  // Это прямой жест пользователя, поэтому звук стартует и на iOS.
  // тап по грифу — крупно/обычно
  $('viz').addEventListener('click', () => {
    if (score?.tracks[viewTrack]?.staves[0].isPercussion) return; // у барабанов крупного грифа нет
    if (viewMode === 'learn') return; // в «Учить» гриф и так постоянного размера
    neckZoom = !neckZoom;
    zoomWin = null;
    localStorage.setItem('kb-neck-zoom', neckZoom ? '1' : '0');
    updStageLayout();
    currentBeatIdx = -2;
    draw(true);
    toast(neckZoom ? 'Гриф крупно — только нужные лады. Тап ещё раз — обычный вид' : 'Обычный гриф');
  });
  $('stage').addEventListener('click', (e) => {
    if (!isMobile() || $('btnPlay').disabled) return;
    if (e.target.closest('button, a, input, select, textarea, .chord-strip, .viz')) return;
    const stage = $('stage');
    stage.dataset.fx = pos.playing ? '❚❚' : '▶';
    stage.classList.remove('tapfx');
    void stage.offsetWidth; // перезапуск анимации
    stage.classList.add('tapfx');
    playPauseWithSound();
  });
  $('btnBack').addEventListener('click', () => {
    // в начало песни (повтор выключается — иначе плеер держался бы внутри него); табы прокручиваются туда же
    if (loop) clearLoop();
    api.stop();
    api.tickPosition = 0; pos.tick = 0; lastTick = 0;
    draw(true);
    scrollTabsSoon();
    toast('В начало песни');
  });
  const setSpeed = (pct) => {
    pct = Math.max(25, Math.min(125, pct));
    api.playbackSpeed = pct / 100;
    $('speed').value = pct;
    $('speedVal').textContent = pct + '%';
  };
  $('speed').addEventListener('input', (e) => setSpeed(+e.target.value));
  $('speedVal').style.cursor = 'pointer';
  $('speedVal').title = 'Нажмите: 50% → 75% → 100%';
  $('speedVal').addEventListener('click', () => {
    const v = +$('speed').value;
    setSpeed(v < 75 ? 75 : v < 100 ? 100 : 50);
  });
  $('speedPresets').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sp]');
    if (!b) return;
    if (b.dataset.sp !== 'slow') return setSpeed(+b.dataset.sp);
    // «Учить медленно»: зацикливаем текущую часть и разгоняем 50 → 100 %
    if (!loop) setLoop('part');
    trainer = null;
    startTrainer(50);
  });
  $('spMinus').addEventListener('click', () => setSpeed(+$('speed').value - 5));
  $('spPlus').addEventListener('click', () => setSpeed(+$('speed').value + 5));
  // ---------- Повтор: часть песни или 1/2/4 такта с текущего места ----------
  // loop = {from, to, scope} — индексы в bars[]; scope: part | 1 | 2 | 4 | riff (объявлен вверху)
  let loopScope = localStorage.getItem('kb-loop-scope') || 'part';
  const barIdxAt = (tick) => { const i = bars.findIndex((b) => tick >= b.start && tick < b.end); return i < 0 ? (tick >= (bars[bars.length - 1]?.end ?? 0) ? bars.length - 1 : 0) : i; };
  const secIdxAt = (tick) => Math.max(0, sections.findIndex((x) => tick >= x.start && tick < x.end));
  function applyLoop(from, to, scope) {
    from = Math.max(0, Math.min(bars.length - 1, from));
    to = Math.max(from, Math.min(bars.length - 1, to));
    const r = new alphaTab.synth.PlaybackRange();
    r.startTick = bars[from].start; r.endTick = bars[to].end;
    api.playbackRange = r;
    api.isLooping = true;
    loop = { from, to, scope };
    loopSection = sections.findIndex((x) => x.start === r.startTick && x.end === r.endTick);
    const t = curTick();
    if (t < r.startTick || t >= r.endTick) { api.tickPosition = r.startTick; pos.tick = r.startTick; }
    $('btnLoop').classList.add('on');
    renderLoopBar();
    renderSections();
    draw(true);
  }
  // scope — что повторять; anchor — с какого места (по умолчанию: где сейчас играет)
  function setLoop(scope, anchor = curTick()) {
    if (!bars.length) return;
    loopScope = scope;
    if (scope !== 'riff') localStorage.setItem('kb-loop-scope', scope);
    if (scope === 'part' && sections.length) {
      const sec = sections[secIdxAt(anchor)];
      return applyLoop(barIdxAt(sec.start), barIdxAt(sec.end - 1), 'part');
    }
    const n = +scope || 2, from = barIdxAt(anchor);
    applyLoop(from, from + n - 1, String(n));
  }
  function moveLoopTo(tick) {
    if (!loop) return;
    if (loop.scope === 'part' || loop.scope === 'riff') return setLoop(loop.scope === 'riff' ? 'part' : 'part', tick);
    setLoop(loop.scope, tick);
  }
  function shiftLoop(dir) {
    if (!loop) return;
    if (loop.scope === 'part') {
      const i = secIdxAt(bars[loop.from].start) + dir;
      if (i < 0 || i >= sections.length) return;
      setLoop('part', sections[i].start);
    } else {
      const len = loop.to - loop.from + 1;
      const from = Math.max(0, Math.min(bars.length - len, loop.from + dir * len));
      applyLoop(from, from + len - 1, loop.scope);
      api.tickPosition = bars[from].start; pos.tick = bars[from].start;
    }
    if (trainer) { trainer.passes = 0; updTrainer(); }
  }
  function clearLoop() {
    loop = null;
    loopSection = -1;
    api.playbackRange = null;
    api.isLooping = false;
    $('btnLoop').classList.remove('on');
    stopTrainer();
    renderLoopBar();
    renderSections();
  }
  function renderLoopBar() {
    const el = $('loopBar');
    el.hidden = !loop;
    playerEl.classList.toggle('has-loop', !!loop);
    if (!loop) { el.innerHTML = ''; fitStage(); return; }
    const a = bars[loop.from], z = bars[loop.to];
    const sec = sections[secIdxAt(a.start)];
    const what = a.scoreBar === z.scoreBar ? `такт ${a.scoreBar}` : `такты ${a.scoreBar}–${z.scoreBar}`;
    const sc = (v, t) => `<button class="chip${loop.scope === v ? ' on' : ''}" data-lb="${v}">${t}</button>`;
    const tr = trainer
      ? `<div class="lb-train"><b>📈 ${trainer.steps[trainer.i]}%</b><span>круг ${trainer.passes + 1}/${trainer.need}</span>
          <i class="lb-steps">${trainer.steps.map((p, i) => `<u class="${i < trainer.i ? 'done' : i === trainer.i ? 'cur' : ''}"></u>`).join('')}</i></div>`
      : '';
    el.innerHTML = `<div class="lb-row"><b>🔁 ${what}</b><span class="muted lb-sec">${esc(sec?.name || '')}</span><span class="spacer"></span>
        <button class="btn small" data-lb="prev" aria-label="Повтор раньше">◀</button><button class="btn small" data-lb="next" aria-label="Повтор дальше">▶</button>
        <button class="btn small" data-lb="off" aria-label="Выключить повтор">✕</button></div>
      <div class="lb-row lb-scope">${sc('part', 'Вся часть')}${sc('4', '4 такта')}${sc('2', '2 такта')}${sc('1', '1 такт')}</div>${tr}`;
    fitStage();
    requestAnimationFrame(() => playerEl.style.setProperty('--lb-h', el.offsetHeight + 'px'));
  }
  $('loopBar').addEventListener('click', (e) => {
    const b = e.target.closest('[data-lb]');
    if (!b || !loop) return;
    e.stopPropagation();
    const v = b.dataset.lb;
    if (v === 'off') { clearLoop(); toast('Повтор выключен'); }
    else if (v === 'prev') shiftLoop(-1);
    else if (v === 'next') shiftLoop(1);
    else { setLoop(v, bars[loop.from].start); if (trainer) { trainer.passes = 0; updTrainer(); } }
  });
  $('btnLoop').addEventListener('click', () => {
    if (loop) { clearLoop(); toast('Повтор выключен'); return; }
    setLoop(loopScope === 'riff' ? 'part' : loopScope);
    toast('Повтор: выберите, что крутить — часть или 1–4 такта. Тап по другому такту — повтор переедет туда');
  });
  $('btnMetro').addEventListener('click', (e) => {
    api.metronomeVolume = api.metronomeVolume > 0 ? 0 : 1;
    e.target.classList.toggle('on', api.metronomeVolume > 0);
  });
  $('btnCount').addEventListener('click', (e) => {
    api.countInVolume = api.countInVolume > 0 ? 0 : 1;
    e.target.classList.toggle('on', api.countInVolume > 0);
  });
  function stopTrainer() {
    if (!trainer) return;
    trainer = null;
    $('btnTrainer').classList.remove('on');
    $('trainerInfo').textContent = '';
    $('stepBig').hidden = true;
    renderLoopBar();
  }
  $('btnTrainer').addEventListener('click', () => {
    if (trainer) { stopTrainer(); toast('Разгон выключен — повтор остаётся'); return; }
    // разгон всегда на коротком куске: если повтор не выбран — берём текущую часть
    if (!loop) setLoop(loopScope === 'riff' ? 'part' : loopScope);
    startTrainer();
  });
  function startTrainer(forceStart) {
    const best = ss.bestSpeed[roles[viewTrack]] || 0;
    const start = forceStart || Math.max(50, Math.min(85, best ? best - 10 : 60));
    const steps = [];
    for (let p = start; p < 100; p += 10) steps.push(p);
    steps.push(100);
    trainer = { steps, i: 0, passes: 0, need: 2 };
    setSpeed(steps[0]);
    $('btnTrainer').classList.add('on');
    updTrainer();
    toast(`Разгон: ${steps.join(' → ')}%. Каждая ступень — 2 круга, потом быстрее.`);
  }
  function updTrainer() {
    const big = $('stepBig');
    big.hidden = !trainer;
    if (!trainer) return;
    const pct = trainer.steps[trainer.i];
    big.innerHTML = `<span>Шаг ${trainer.i + 1} из ${trainer.steps.length}</span><b>${pct >= 100 ? 'Полный темп' : pct + '% темпа'}</b><i>круг ${trainer.passes + 1} из ${trainer.need}</i>`;
    $('trainerInfo').textContent = `Шаг ${trainer.i + 1} из ${trainer.steps.length} · круг ${trainer.passes + 1}/${trainer.need}`;
    renderLoopBar();
  }
  function onPassComplete() {
    const role = roles[viewTrack];
    const pct = Math.round(api.playbackSpeed * 100);
    if (!ss.bestSpeed[role] || pct > ss.bestSpeed[role]) {
      ss.bestSpeed[role] = pct;
      save();
      renderBest();
      if (pct >= 100) toast('🔥 Пройдено в полном темпе!');
    }
    if (trainer) {
      trainer.passes++;
      if (trainer.passes >= trainer.need) {
        trainer.passes = 0;
        if (trainer.i < trainer.steps.length - 1) {
          trainer.i++;
          setSpeed(trainer.steps[trainer.i]);
          toast(trainer.steps[trainer.i] === 100 ? '🚀 Последняя ступень — ПОЛНЫЙ ТЕМП' : `Ступень ${trainer.i + 1}: ${trainer.steps[trainer.i]}%`);
        } else {
          toast('🏆 Разгон завершён! Партия в темпе.');
          if ((ss.readiness[role] || 0) < 3) { ss.readiness[role] = 3; save(); $('readiness').value = 3; }
          stopTrainer();
        }
      }
      updTrainer();
      if (!trainer) $('trainerInfo').textContent = '';
    }
  }
  function renderBest() {
    const role = roles[viewTrack];
    const b = ss.bestSpeed[role];
    const m = Math.round(ss.minutes[role] || 0);
    $('bestInfo').textContent = `${roleName(role)}: лучший темп ${b ? b + '%' : '—'} · практика ${m} мин`;
  }

  $('readiness').addEventListener('change', (e) => {
    ss.readiness[roles[viewTrack]] = +e.target.value;
    save();
    window.dispatchEvent(new CustomEvent('kb:progress'));
  });
  $('songsterr').addEventListener('change', (e) => { ss.songsterr = e.target.value.trim(); save(); updSongsterr(); });
  $('notes').addEventListener('input', (e) => { ss.notes = e.target.value; save(); });
  function updSongsterr() {
    $('openSongsterr').href = ss.songsterr || song.songsterr || `https://www.songsterr.com/?pattern=${encodeURIComponent(`${song.artist || ''} ${song.title}`.trim())}`;
  }
  updSongsterr();

  // ---------- PDF и MIDI ----------
  // Печать / PDF без всплывающих окон: белый лист с нотами поверх приложения + системная печать
  let printApi = null;
  function printTracks(indexes) {
    if (!score) return;
    closePrint();
    const ov = document.createElement('div');
    ov.className = 'print-overlay';
    const part = indexes.length === 1 ? prettyTrack(score.tracks[indexes[0]]?.name, roles[indexes[0]]).title : 'все партии';
    const fname = `${song.title} — ${part}.pdf`.replace(/[\\/:*?"<>|]/g, '-');
    ov.innerHTML = `
      <div class="print-bar">
        <button class="btn" data-act="close">✕ Закрыть</button>
        <b>${esc(song.title)}</b><span class="spacer"></span>
        <button class="btn primary" data-act="save" disabled>⬇ Скачать PDF</button>
        <button class="btn print-only-desk" data-act="print" disabled title="Системная печать">🖨</button>
      </div>
      <div class="print-status">Готовлю ноты…</div>
      <div class="print-fit"><div class="print-sheet"></div></div>
      <button class="btn print-close-fab" data-act="close" aria-label="Закрыть">✕</button>`;
    document.body.appendChild(ov);
    document.body.classList.add('printing');
    const sheet = ov.querySelector('.print-sheet'), fit = ov.querySelector('.print-fit');
    const SHEET_W = 800; // лист всегда одной ширины — как A4; на узком экране показываем уменьшенным
    const k = Math.min(1, (ov.clientWidth - 16) / SHEET_W);
    sheet.style.width = SHEET_W + 'px';
    sheet.style.transform = `scale(${k})`;
    printApi = new alphaTab.AlphaTabApi(sheet, {
      core: { engine: 'html5', fontDirectory: 'vendor/alphatab/font/', useWorkers: false, enableLazyLoading: false },
      display: { scale: 0.9, layoutMode: 'page', stretchForce: 0.8 },
      player: { playerMode: 'Disabled' },
    });
    let pdf = null;
    printApi.renderFinished.on(() => {
      fit.style.height = Math.ceil(sheet.offsetHeight * k) + 'px';
      // холсты дорисовываются чуть позже события — даём им кадр
      setTimeout(() => {
        fit.style.height = Math.ceil(sheet.offsetHeight * k) + 'px';
        try {
          const pages = pagesFromSurface(sheet.querySelector('.at-surface') || sheet);
          if (!pages.length) throw new Error('нет нот');
          pdf = canvasesToPdf(pages);
          ov.querySelector('.print-status').textContent = `Готово: ${pages.length} ${pages.length === 1 ? 'лист' : pages.length < 5 ? 'листа' : 'листов'}. «Скачать PDF» — на телефоне откроется «Поделиться» → «Сохранить в Файлы».`;
          ov.querySelector('[data-act="save"]').disabled = false;
        } catch (err) {
          ov.querySelector('.print-status').textContent = 'Файл не собрался (' + (err?.message || err) + '). Можно распечатать через 🖨.';
        }
        ov.querySelector('[data-act="print"]').disabled = false;
      }, 300);
    });
    printApi.error.on((err) => (ov.querySelector('.print-status').textContent = 'Не получилось подготовить ноты: ' + (err?.message || err)));
    printApi.renderScore(score, indexes);
    ov.addEventListener('click', async (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'print') window.print();
      if (act === 'close') closePrint();
      if (act === 'save' && pdf) {
        const r = await saveFile(pdf, fname);
        if (r === 'downloaded') toast('PDF скачан');
      }
    });
  }
  function closePrint() {
    try { printApi?.destroy(); } catch {}
    printApi = null;
    document.querySelector('.print-overlay')?.remove();
    document.body.classList.remove('printing');
  }
  $('pdfPart').addEventListener('click', () => printTracks([viewTrack]));
  $('pdfAll').addEventListener('click', () => printTracks(score ? score.tracks.map((_, i) => i) : []));
  $('midiDl').addEventListener('click', () => {
    if (!score) return;
    try { api.downloadMidi(); toast('MIDI-файл сохраняется'); } catch { toast('Не получилось сохранить MIDI'); }
  });

  // ---------- запись себя поверх минуса ----------
  let latency = +(localStorage.getItem('kb-latency') || 0);
  $('latency').value = latency;
  $('latVal').textContent = latency;
  $('latency').addEventListener('input', (e) => {
    latency = +e.target.value;
    $('latVal').textContent = latency;
    localStorage.setItem('kb-latency', latency);
  });
  let recStarting = false;
  async function startRec() {
    if (rec || recStarting) return; // защита от двойного нажатия, пока браузер спрашивает микрофон
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast(micErrorText(null));
    stopTake();
    let stream;
    recStarting = true;
    micMode(true); // iPhone: режим «запись и воспроизведение», иначе микрофон не включится
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch (err) {
      micMode(false);
      return toast(micErrorText(err));
    } finally {
      recStarting = false;
    }
    if (destroyed) { stream.getTracks().forEach((t) => t.stop()); return; } // ушли со страницы, пока ждали микрофон
    if (pos.playing) api.pause();
    mixMode = 'minus';
    applyMix();
    setRoleChips();
    const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((m) => MediaRecorder.isTypeSupported?.(m)) || '';
    const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const r = { recorder, chunks: [], stream, startTick: pos.tick, startedAt: performance.now(), offset: null, speed: api.playbackSpeed, role: roles[viewTrack] };
    rec = r;
    recorder.ondataavailable = (e) => e.data.size && r.chunks.push(e.data);
    recorder.onstop = () => saveRec(r);
    recorder.start();
    setRecUI(true);
    api.play();
  }
  function stopRec() {
    const r = rec;
    if (!r) return;
    rec = null;
    r.endedAt = performance.now();
    if (r.recorder.state !== 'inactive') r.recorder.stop();
    r.stream.getTracks().forEach((t) => t.stop());
    micMode(false);
    if (pos.playing) api.pause();
    setRecUI(false);
  }
  async function saveRec(r) {
    if (!r || !r.chunks.length || destroyed) return;
    const blob = new Blob(r.chunks, { type: r.chunks[0].type || 'audio/webm' });
    const dur = ((r.endedAt || performance.now()) - r.startedAt) / 1000;
    if (dur < 2) return toast('Слишком короткая запись');
    await recs.put({ id: 'rec-' + Date.now(), song: song.id, role: r.role, blob, startTick: r.startTick, offset: r.offset ?? 0, speed: r.speed, dur, at: Date.now() });
    toast('Дубль сохранён — нажмите ▶, чтобы послушать с группой');
    renderRecs();
  }
  function onRecPlayerState(playing) {
    if (rec && playing && rec.offset == null) rec.offset = performance.now() - rec.startedAt; // момент старта музыки внутри записи
    if (rec && !playing && rec.offset != null) stopRec();
    if (take && playing && !take.started) {
      take.started = true;
      take.audio.currentTime = Math.max(0, (take.r.offset + latency) / 1000);
      take.audio.play().catch(() => toast('Телефон не дал включить запись — нажмите ▶ у дубля ещё раз'));
    }
    if (take && !playing && take.started) stopTake();
  }
  function setRecUI(on) {
    ['btnRec', 'btnRec2'].forEach((id) => {
      $(id).classList.toggle('on', on);
      $(id).style.color = on ? '#ff6b5b' : '';
    });
    $('btnRec2').textContent = on ? '■ Стоп' : '⏺ Записать';
  }
  const toggleRec = () => (rec ? stopRec() : startRec());
  $('btnRec').addEventListener('click', toggleRec);
  $('btnRec2').addEventListener('click', toggleRec);
  function stopTake() {
    if (!take) return;
    take.audio.pause();
    URL.revokeObjectURL(take.url);
    take = null;
  }
  async function playTake(r) {
    stopTake();
    if (pos.playing) api.pause();
    const url = URL.createObjectURL(r.blob);
    take = { r, url, audio: new Audio(url), started: false };
    take.audio.onended = () => api.pause();
    const i = roleTrackIdx(r.role);
    if (i >= 0 && i !== viewTrack) setViewTrack(i);
    mixMode = 'minus';
    applyMix();
    setRoleChips();
    api.playbackSpeed = r.speed || 1;
    $('speed').value = Math.round((r.speed || 1) * 100);
    $('speedVal').textContent = $('speed').value + '%';
    api.tickPosition = r.startTick;
    setTimeout(() => api.play(), 120);
  }
  let recUrls = [];
  async function renderRecs() {
    recUrls.forEach((u) => URL.revokeObjectURL(u));
    closePrint();
    recUrls = [];
    let list = [];
    try { list = (await recs.all()).filter((r) => r.song === song.id).sort((a, b) => b.at - a.at); } catch {}
    const el = $('recList');
    if (!el) return;
    el.innerHTML = list.length
      ? list.map((r) => `<div class="mixer-row role-${r.role}" data-id="${r.id}" style="grid-template-columns:12px 1fr auto auto auto">
          <span class="dot role-dot"></span>
          <div class="name">${new Date(r.at).toLocaleString('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}<small>${roleName(r.role)} · ${Math.round(r.dur)} с · ${Math.round((r.speed || 1) * 100)}%</small></div>
          <button class="btn small" data-act="play" title="Слушать с группой">▶</button>
          <a class="btn small" data-act="dl" title="Скачать" download="dubl-${esc(song.id)}-${r.id}.${(r.blob.type || '').includes('mp4') ? 'm4a' : 'webm'}">⬇</a>
          <button class="btn small" data-act="del" title="Удалить">🗑</button>
        </div>`).join('')
      : '<p class="muted small">Пока нет дублей.</p>';
    el.querySelectorAll('[data-act="dl"]').forEach((a) => {
      const r = list.find((x) => x.id === a.closest('[data-id]').dataset.id);
      a.href = URL.createObjectURL(r.blob);
      recUrls.push(a.href);
    });
    el.onclick = async (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const r = list.find((x) => x.id === b.closest('[data-id]').dataset.id);
      if (b.dataset.act === 'play') playTake(r);
      if (b.dataset.act === 'del' && confirm('Удалить дубль?')) { await recs.del(r.id); renderRecs(); }
    };
  }
  renderRecs();

  // вид: фокус / табы / оба
  const seg = $('viewSeg');
  // ---------- Табы на весь экран ----------
  let scoreFull = false;
  let sfHistory = false; // открыли табы — добавили шаг в историю, чтобы «назад» закрывал их
  function setScoreFull(on, fromBack = false) {
    if (scoreFull === on) return;
    scoreFull = on;
    if (on && !sfHistory) { history.pushState({ kbScoreFull: true }, '', location.href); sfHistory = true; }
    if (!on && sfHistory) { sfHistory = false; if (!fromBack) history.back(); }
    $('tabsFab').textContent = on ? '✕ К грифу' : '🎼 Табы';
    playerEl.style.setProperty('--tp-h', $('transport').offsetHeight + 'px');
    playerEl.classList.toggle('score-full', on);
    document.body.classList.toggle('score-full-on', on);
    // alphaTab сам перестроит ноты под новый размер; на всякий случай — событие resize
    requestAnimationFrame(() => { playerEl.style.setProperty('--sf-top', $('scoreFullBar').offsetHeight + 'px'); if (loop) playerEl.style.setProperty('--lb-h', $('loopBar').offsetHeight + 'px'); });
    setTimeout(() => window.dispatchEvent(new Event('resize')), 60);
    if (on) syncScoreBar();
  }
  function syncScoreBar() {
    if (!scoreFull) return;
    $('sfChord').textContent = $('chordNow').textContent;
    $('sfBar').textContent = $('barOf').textContent.replace('Такт ', 'такт ');
  }
  // первый тап по табам (не на весь экран) — разворачиваем, а не перематываем
  // (на компьютере тап по нотам по-прежнему сразу перематывает — там места хватает)
  wrap.addEventListener('pointerdown', (e) => { if (!scoreFull && isMobile()) { e.stopPropagation(); e.preventDefault(); } }, true);
  wrap.addEventListener('click', (e) => { if (!scoreFull && isMobile()) { e.stopPropagation(); e.preventDefault(); setScoreFull(true); } }, true);
  $('scoreClose').addEventListener('click', () => setScoreFull(false));
  // поворот телефона боком в режиме «Табы» — сразу на весь экран
  const landscapeMq = matchMedia('(orientation: landscape) and (max-height: 500px)');
  const isPhone = () => matchMedia('(max-width: 820px), (max-height: 500px)').matches;
  // телефон боком — табы на весь экран, обратно — гриф
  const onOrient = () => {
    if (!isPhone()) return;
    if (landscapeMq.matches) { if (viewMode !== 'score' && viewMode !== 'learn') setView('focus'); setScoreFull(true); }
    else setScoreFull(false);
  };
  $('tabsFab').addEventListener('click', () => setScoreFull(!scoreFull));
  const onPop = () => { if (scoreFull) setScoreFull(false, true); };
  window.addEventListener('popstate', onPop);
  landscapeMq.addEventListener?.('change', onOrient);
  const setView = (v) => {
    viewMode = v;
    if (v === 'score' && landscapeMq.matches) setTimeout(() => setScoreFull(true), 50);
    playerEl.dataset.view = v;
    seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
    requestAnimationFrame(() => { updStageLayout(); draw(true); });
  };
  if (fitObserver) [view.querySelector('.player-head'), view.querySelector('.player-roles'), $('stage'), view.querySelector('.stage-top'), $('viz'), $('whoNow'), $('lyrics')].forEach((el) => fitObserver.observe(el));
  $('neckToggle').addEventListener('click', () => {
    neckMode = isVertical() ? 'h' : 'v';
    localStorage.setItem('kb-neck', neckMode);
    updStageLayout();
    draw(true);
  });
  seg.addEventListener('click', (e) => e.target.dataset.v && setView(e.target.dataset.v));
  setView(viewMode);
  if (isPhone() && landscapeMq.matches) setTimeout(() => setScoreFull(true), 300);
  requestAnimationFrame(() => playerEl.style.setProperty('--tp-h', $('transport').offsetHeight + 'px'));

  // горячие клавиши
  function onKey(e) {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
    if (e.code === 'Space') { e.preventDefault(); playPauseWithSound(); }
    if (e.key === 'ArrowUp') setSpeed(+$('speed').value + 5);
    if (e.key === 'ArrowDown') setSpeed(+$('speed').value - 5);
    if (e.key === 'l' || e.key === 'д') $('btnLoop').click();
  }
  document.addEventListener('keydown', onKey);

  // учёт времени практики
  let acc = 0;
  // перезагрузка/закрытие вкладки — запоминаем место
  window.addEventListener('pagehide', saveLast);
  const practiceTimer = setInterval(() => {
    if (pos.playing && !document.hidden) {
      acc += 15;
      addMinutes(0.25, song.id, roles[viewTrack]);
      saveLast();
      if (acc % 60 === 0) renderBest();
    }
  }, 15000);

  // загрузка
  (async () => {
    try {
      if (song.format === 'tex') {
        const text = song.text ?? (await (await fetch(song.file)).text());
        api.tex(text);
      } else {
        const data = song.data ?? (song.space ? await decryptSpaceFile(song.space, song.file) : song.encrypted ? await decryptFile(song.file + (song.rev ? `?v=${song.rev}` : '')) : await (await fetch(song.file)).arrayBuffer());
        api.load(data instanceof ArrayBuffer ? new Uint8Array(data) : data);
      }
    } catch (err) {
      console.error(err);
      $('scoreLoading').textContent = 'Не удалось открыть файл: ' + err.message;
    }
  })();

  return () => {
    if (scoreFull) { scoreFull = false; playerEl.classList.remove('score-full'); document.body.classList.remove('score-full-on'); }
    window.removeEventListener('popstate', onPop);
    landscapeMq.removeEventListener?.('change', onOrient);
    saveLast();
    destroyed = true;
    if (rec) stopRec();
    stopTake();
    recUrls.forEach((u) => URL.revokeObjectURL(u));
    releaseWake();
    cancelAnimationFrame(raf);
    clearInterval(practiceTimer);
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', saveLast);
    window.removeEventListener('resize', onResize);
    fitObserver?.disconnect();
    try { api.destroy(); } catch {}
  };
}
