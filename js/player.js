// Плеер песни: табы (alphaTab), разложение по партиям, живой гриф, бегущая лента, тренажёр скорости.
import { decryptFile } from './bandlock.js';
import { recs, ROLES, songState, getState, save, addMinutes, toast, esc, READINESS, roleName } from './store.js';
import { fretboardSVG, fretboardVerticalSVG, chordDiagramSVG, pianoSVG, findChord, detectChord, noteName, DRUM_PADS, drumPadFor } from './music.js';

const TPQ = 960; // тиков на четверть
const ROLE_COLOR = { rhythm: '#ffb547', lead: '#ff7a45', bass: '#46d1c0', drums: '#b48cff', keys: '#6fa8ff', vocals: '#ff8fc7' };
const isMobile = () => matchMedia('(max-width: 820px)').matches;
const fmt = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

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
    else if (/key|piano|synth|organ|pad|string|клав|пиан|синт|орган|струнн/.test(n) || p <= 23 || (p >= 48 && p <= 55) || (p >= 80 && p <= 103)) r = 'keys';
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
  let me = members.some((m) => m.id === st.profile.member) ? st.profile.member : null;
  const memberName = (id) => members.find((m) => m.id === id)?.name || id;
  const myParts = () => (parts && me ? parts.filter((p) => p.member === me) : []);
  const partsAt = (bar) => (parts || []).filter((p) => bar >= p.from && bar <= p.to);
  let viewMode = isMobile() ? 'focus' : 'both';

  view.innerHTML = `
  <div class="player" data-view="${viewMode}">
    <div class="player-head">
      <a class="btn ghost small back" href="#/songs">← Песни</a>
      <div>
        <h1>${esc(song.title)}</h1>
        <div class="muted small">${esc(song.artist || '')}${song.demo ? ' · <span style="color:var(--accent)">учебная аранжировка</span>' : ''}</div>
      </div>
      <div class="spacer"></div>
      <div class="tabs" id="viewSeg">
        <button data-v="focus">Фокус</button><button data-v="score">Табы</button><button data-v="both" class="hide-m">Оба</button>
      </div>
    </div>
    <div class="player-roles">
      <span class="muted small">Я играю:</span>
      <div class="chips scroll" id="memberChips" hidden>${(song.members || []).map((m) => `<button class="chip role role-${m.role}" data-member="${m.id}"><span class="dot role-dot"></span>${esc(m.name)}</button>`).join('')}</div>
      <div class="chips scroll" id="roleChips">${ROLES.map((r) => `<button class="chip role role-${r.id}" data-role="${r.id}"><span class="dot role-dot"></span>${r.short}</button>`).join('')}</div>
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
          <div class="bar-of" id="barOf">Такт — из —</div>
          <div class="chord-next">Дальше: <b id="chordNext">—</b></div>
        </div>
        <div class="chord-diag" id="chordDiag"></div>
      </div>
      <div class="step-big" id="stepBig" hidden></div>
      <div class="who-now" id="whoNow" hidden></div>
      <div class="beats-row"><div class="beat-circles" id="beatCircles"></div><button class="btn small ghost" id="neckToggle" title="Повернуть гриф">⇅ Гриф</button></div>
      <div class="viz" id="viz"></div>
      <canvas class="ribbon" id="ribbon" height="150"></canvas>
      <div class="chord-strip" id="chordStrip"></div>
    </section>

    <div class="score-wrap" id="scoreWrap">
      <div class="score-loading" id="scoreLoading">Загружаю ноты…</div>
      <div id="alphaTab"></div>
    </div>

    <aside class="side">
      <div class="card">
        <div class="row" style="margin-bottom:8px"><h3>Части песни</h3><span class="spacer"></span><span class="muted small">тап — перейти, ещё тап — зациклить</span></div>
        <div class="sections" id="sections"></div>
      </div>
      <div class="card">
        <div class="row" style="margin-bottom:6px"><h3>Партии</h3><span class="spacer"></span><span class="muted small">👁 — показать табы</span></div>
        <div id="mixer"></div>
      </div>
      <div class="card grid">
        <div class="row"><h3>Мои дубли</h3><span class="spacer"></span><button class="btn small" id="btnRec2">⏺ Записать</button></div>
        <p class="muted small">Запись с микрофона поверх минуса (ваша партия выключается). Потом слушаете себя вместе с группой и сразу слышите, где ушли из ритма.</p>
        <div id="recList"></div>
        <label class="field">Сдвиг записи относительно группы: <span id="latVal">0</span> мс
          <input type="range" id="latency" min="-300" max="300" step="10" value="0"/>
        </label>
      </div>
      <div class="card grid">
        <h3>Моя готовность</h3>
        <div class="row">
          <select id="readiness">${READINESS.map((r, i) => `<option value="${i}">${r}</option>`).join('')}</select>
        </div>
        <div class="muted small" id="bestInfo"></div>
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
      <button class="btn small" id="spMinus">−</button>
      <input type="range" id="speed" min="25" max="125" step="5" value="100" aria-label="Скорость"/>
      <button class="btn small" id="spPlus">+</button>
      <b class="tnum" id="speedVal">100%</b>
    </div>
    <button class="btn small" id="btnLoop" title="Повтор">🔁<span class="hide-m"> Повтор</span></button>
    <button class="btn small" id="btnTrainer" title="Тренажёр: постепенно разгоняет темп">🪜 Разгон</button>
    <button class="btn small" id="btnRec" title="Записать себя поверх минуса">⏺<span class="hide-m"> Запись</span></button>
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
    display: { scale: isMobile() ? 0.78 : 0.95, layoutMode: 'page' },
    player: {
      playerMode: 'EnabledSynthesizer',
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
  let chordsByTrack = [];
  let detectedChords = null;
  let bars = []; // [{start, end, num, den, index}]
  let sections = []; // [{name, start, end}]
  let mixMode = 'all';
  let pos = { tick: 0, at: performance.now(), tempo: 120, playing: false, endTick: 1 };
  let lastTick = 0;
  let loopSection = -1;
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
  const roleTrackIdx = (role) => {
    const idx = roles.map((r, i) => (r === role ? i : -1)).filter((i) => i >= 0);
    if (idx.length <= 1) return idx[0] ?? -1;
    return idx.sort((a, b) => trackWeight(b) - trackWeight(a))[0];
  };
  let neckMode = localStorage.getItem('kb-neck') || 'auto'; // auto | v | h
  function isVertical() {
    if (!score) return false;
    const st0 = score.tracks[viewTrack].staves[0];
    if (st0.isPercussion || !st0.tuning?.length || ['keys', 'vocals'].includes(roles[viewTrack])) return false;
    return neckMode === 'v' || (neckMode === 'auto' && isMobile() && playerEl.dataset.view === 'focus');
  }
  function updStageLayout() {
    $('stage').classList.toggle('vertical', isVertical());
  }

  api.scoreLoaded.on((s) => {
    score = s;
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
    buildMixer();
    api.renderTracks([s.tracks[viewTrack]]);
    applyMix();
    setRoleChips();
  });
  api.renderFinished.on(() => $('scoreLoading')?.remove());
  api.soundFontLoad?.on?.((e) => {
    const p = Math.round((e.loaded / Math.max(1, e.total)) * 100);
    $('btnPlay').title = `Загрузка звуков ${p}%`;
  });
  api.playerReady.on(() => {
    $('btnPlay').disabled = false;
    $('btnPlay').title = 'Играть / пауза (пробел)';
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
  });
  api.playerStateChanged.on((e) => {
    pos.playing = e.state === 1;
    onRecPlayerState(pos.playing);
    $('btnPlay').textContent = pos.playing ? '❚❚' : '▶';
    if (pos.playing) loopTick();
  });
  api.playerPositionChanged.on((e) => {
    // распознаём, что петля прошла круг (позиция прыгнула назад)
    if (!e.isSeek && e.currentTick + TPQ < lastTick && pos.playing) onPassComplete();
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
          const notes = beat.notes.filter((n) => !n.isTieDestination).map((n) => {
            const midi = n.realValue;
            const s = staff.isPercussion || !tuning.length ? null : tuning.length - n.string + 1;
            return { s, f: n.fret, midi, pad: staff.isPercussion ? drumPadFor(midi) : null, dead: n.isDead };
          });
          if (notes.length) out.push({ tick: mbl.start + beat.playbackStart, dur: beat.playbackDuration, notes, beat });
        }
      }
    }
    out.sort((a, b) => a.tick - b.tick);
    return out;
  }
  function buildTimeline() {
    const cache = api.tickCache;
    if (!cache || !score) return;
    bars = cache.masterBars.map((m, i) => ({ start: m.start, end: m.end, num: m.masterBar.timeSignatureNumerator, den: m.masterBar.timeSignatureDenominator, index: i, mb: m.masterBar }));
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
    // аккорды: подписи из табов (по каждой дорожке отдельно)
    chordsByTrack = score.tracks.map((t) => {
      const out = [];
      if (t.staves[0].isPercussion) return out;
      for (const m of cache.masterBars) {
        const bar = t.staves[0].bars[m.masterBar.index];
        bar?.voices[0]?.beats.forEach((b) => {
          if (b.chordId != null && b.chord?.name) out.push({ tick: m.start + b.playbackStart, name: b.chord.name });
        });
      }
      return out.sort((a, b) => a.tick - b.tick);
    });
    detectedChords = null;
    pickChords();
    // склеиваем повторы подряд для ленты аккордов
    timeline = trackTimeline(viewTrack);
    renderSections();
    renderChordStrip();
    renderBest();
  }

  // Выбор дорожки, с которой берём аккорды: текущая (если подписана) → ритм-гитара → самая подписанная → распознавание
  function pickChords() {
    let src = null;
    if ((chordsByTrack[viewTrack]?.length || 0) >= 8) src = chordsByTrack[viewTrack];
    if (!src) {
      const rIdx = roles.map((r, i) => (r === 'rhythm' && chordsByTrack[i]?.length ? i : -1)).filter((i) => i >= 0);
      if (rIdx.length) src = chordsByTrack[rIdx.sort((a, b) => chordsByTrack[b].length - chordsByTrack[a].length)[0]];
    }
    if (!src) {
      const best = chordsByTrack.reduce((m, c, i) => (c.length > (chordsByTrack[m]?.length || 0) ? i : m), 0);
      if (chordsByTrack[best]?.length) src = chordsByTrack[best];
    }
    if (!src) {
      if (!detectedChords) {
        detectedChords = [];
        let best = null;
        score.tracks.forEach((t, ti) => {
          if (t.staves[0].isPercussion) return;
          const tl = trackTimeline(ti);
          const c = tl.filter((x) => x.notes.length >= 3).length;
          if (!best || c > best.c) best = { c, tl };
        });
        best?.tl.forEach((x) => {
          if (x.notes.length < 3) return;
          const nm = detectChord(x.notes.map((n) => n.midi));
          if (nm) detectedChords.push({ tick: x.tick, name: nm });
        });
      }
      src = detectedChords;
    }
    chordEvents = [];
    for (const e of src) {
      const last = chordEvents[chordEvents.length - 1];
      if (!last || last.name !== e.name) chordEvents.push(e);
    }
    lastChordIdx = -2;
  }

  // ---------- отрисовка «сцены» ----------
  const curTick = () => {
    if (!pos.playing) return pos.tick;
    const dt = performance.now() - pos.at;
    return Math.min(pos.tick + (dt * pos.tempo * TPQ) / 60000, pos.endTick);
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
      $('barOf').innerHTML = `Такт <b>${bi + 1}</b> из ${bars.length}`;
      $('beatCircles').innerHTML = Array.from({ length: bar.num }, (_, i) => `<i class="${i === bn ? 'on' : ''} ${i < bn ? 'past' : ''}">${i + 1}</i>`).join('');
      renderSections(tick);
      updLineup(bi + 1);
    }
    // аккорд
    const ci = findIdx(chordEvents, tick + 30);
    if (ci !== lastChordIdx || force) {
      lastChordIdx = ci;
      const cur = chordEvents[ci];
      const nxt = chordEvents.slice(ci + 1).find((e) => e.name !== cur?.name);
      $('chordNow').textContent = cur?.name || (chordEvents.length ? '—' : '·');
      $('chordNext').textContent = nxt?.name || '—';
      const lib = findChord(cur?.name);
      const fromTab = cur && score ? findTabChord(cur.name) : null;
      const shape = fromTab || lib;
      $('chordDiag').innerHTML = shape && roles[viewTrack] !== 'drums' ? chordDiagramSVG(shape, { size: isMobile() ? 0.62 : 0.75, color: ROLE_COLOR[roles[viewTrack]] }) : '';
      view.querySelectorAll('#chordStrip button').forEach((b, i) => {
        b.classList.toggle('on', i === ci);
        b.classList.toggle('past', i < ci);
      });
      const onBtn = view.querySelector('#chordStrip button.on');
      if (onBtn && pos.playing) onBtn.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    }
    // гриф / пэды / клавиши
    const ti = findIdx(timeline, tick + 20);
    const active = ti >= 0 && tick < timeline[ti].tick + Math.max(timeline[ti].dur, TPQ / 4) ? ti : -1;
    if (active !== currentBeatIdx || force) {
      currentBeatIdx = active;
      renderViz(ti, active, chordEvents[ci]);
    }
    drawRibbon(tick);
  }
  function findTabChord(name) {
    for (const t of score.tracks) {
      for (const [, c] of t.staves[0].chords || []) {
        if (c.name === name && c.strings?.length === 6) return { name, frets: c.strings.map((f) => (f == null ? -1 : f)) };
      }
    }
    return null;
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
      const hit = new Set(cur?.notes.map((n) => n.pad));
      const nx = new Set(next?.notes.map((n) => n.pad));
      el.innerHTML = `<div class="drumkit">${DRUM_PADS.map((p) => `<div class="pad ${hit.has(p.id) ? 'hit' : ''} ${nx.has(p.id) ? 'next' : ''}">${p.name}</div>`).join('')}</div>`;
      return;
    }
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
    const vertical = isVertical();
    const frets = Math.min(24, Math.max(vertical ? 7 : el.clientWidth < 520 ? 7 : 12, maxFret + 1));
    const marks = [];
    // форма текущего аккорда (призрачно) — только для 6-струнной гитары
    if (tuning.length === 6 && chordEv && role !== 'lead') {
      const shape = findTabChord(chordEv.name) || findChord(chordEv.name);
      shape?.frets.forEach((f, i) => {
        if (f > 0) marks.push({ s: i + 1, f, color, ring: true, r: 12, opacity: 0.35 });
      });
    }
    // след: 2 предыдущих удара
    for (let k = 2; k >= 1; k--) {
      const prev = timeline[(active >= 0 ? active : ti) - k + (active >= 0 ? 0 : 1)];
      if (!prev || prev === cur) continue;
      prev.notes.forEach((n) => n.s && marks.push({ s: n.s, f: n.f, color, r: 9, opacity: 0.18 + (2 - k) * 0.12 }));
    }
    // следующий удар — пунктирное кольцо
    next?.notes.forEach((n) => n.s && marks.push({ s: n.s, f: n.f, color: '#f1e9df', ring: true, dash: true, r: 13, opacity: 0.7, label: '' }));
    // текущий удар — яркие точки с названием ноты
    cur?.notes.forEach((n) => n.s && marks.push({ s: n.s, f: n.f, color, r: 14, glow: true, label: n.dead ? '×' : noteName(n.midi) }));
    const activeStrings = (cur?.notes || []).map((n) => n.s).filter(Boolean);
    el.innerHTML = vertical
      ? `<div class="vneck">${fretboardVerticalSVG({ tuning, frets, marks, activeStrings, activeColor: color })}</div>`
      : `<div class="fb-wrap">${fretboardSVG({ tuning, frets, marks, activeStrings, activeColor: color })}</div>`;
  }

  // бегущая лента (как в видео-уроках): неподвижная линия, ноты едут справа налево
  const ribbon = $('ribbon');
  function drawRibbon(tick) {
    if (!score || !ribbon.isConnected || ribbon.offsetParent === null) return;
    const dpr = window.devicePixelRatio || 1;
    const w = ribbon.clientWidth;
    const staff = score.tracks[viewTrack].staves[0];
    const role = roles[viewTrack];
    const color = ROLE_COLOR[role] || '#ffb547';
    const isDrum = staff.isPercussion;
    const isTab = !isDrum && staff.tuning?.length && role !== 'keys' && role !== 'vocals';
    const lanes = isDrum ? DRUM_PADS.map((p) => p.name) : isTab ? staff.tuning.map((m) => noteName(m)) : null;
    const h = isDrum ? 190 : isTab ? 28 + staff.tuning.length * 22 : 150;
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
  function onResize() { draw(true); }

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
        const fromBar = bars.findIndex((x) => x.start >= s.start) + 1;
        const toBar = bars.findIndex((x) => x.end >= s.end) + 1;
        b.classList.toggle('mine', myParts().some((p) => p.from <= toBar && p.to >= fromBar));
      }
    });
  }
  $('sections').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const i = +b.dataset.i;
    const s = sections[i];
    const tick = curTick();
    if (tick >= s.start && tick < s.end && loopSection !== i) {
      // уже здесь → зациклить
      loopSection = i;
      const r = new alphaTab.synth.PlaybackRange();
      r.startTick = s.start; r.endTick = s.end;
      api.playbackRange = r;
      api.isLooping = true;
      $('btnLoop').classList.add('on');
      toast(`Повторяем «${s.name}»`);
    } else if (loopSection === i) {
      loopSection = -1;
      api.playbackRange = null;
      toast('Повтор части выключен');
    } else {
      if (loopSection >= 0) { loopSection = -1; api.playbackRange = null; }
      api.tickPosition = s.start;
    }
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
        <div class="name">${esc(t.name)}<small>${parts ? [...new Set(parts.filter((p) => p.track === i).map((p) => memberName(p.member)))].join(', ') || roleName(roles[i]) : roleName(roles[i])}</small></div>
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
      btn.classList.toggle('on', muted.has(i));
      api.changeTrackMute([score.tracks[i]], muted.has(i));
    }
  });
  let pendingRestore = null;
  function setViewTrack(i) {
    viewTrack = i;
    buildMixer();
    // перерисовка табов пересобирает MIDI и сбрасывает позицию — запоминаем и восстанавливаем
    if (bars.length) {
      pendingRestore = { tick: curTick(), play: pos.playing, until: performance.now() + 4000 };
    }
    api.renderTracks([score.tracks[i]]);
    timeline = trackTimeline(i);
    if (chordsByTrack.length) { pickChords(); renderChordStrip(); }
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
      c.style.opacity = has ? 1 : 0.35;
    });
    view.querySelectorAll('#memberChips .chip').forEach((c) => c.classList.toggle('on', c.dataset.member === me));
    view.querySelectorAll('#mixMode .chip').forEach((c) => c.classList.toggle('on', c.dataset.mix === mixMode));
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
    muted.clear();
    timedMuted.clear();
    if (myParts().length) {
      // по составу группы: глушим/солируем только мои дорожки и только в моих тактах
      const mine = [...new Set(myParts().map((p) => p.track))].map((i) => tr[i]).filter(Boolean);
      if (mixMode === 'solo') api.changeTrackSolo(mine, true);
      if (mixMode === 'minus') applyTimedMix(curBarAhead());
      return;
    }
    if (mixMode === 'minus') api.changeTrackMute([tr[viewTrack]], true);
    if (mixMode === 'solo') api.changeTrackSolo([tr[viewTrack]], true);
  }
  const timedMuted = new Set();
  function curBarAhead() {
    const t = curTick() + TPQ / 4; // небольшой запас, чтобы первая нота моего такта уже не звучала
    const i = bars.findIndex((b) => t >= b.start && t < b.end);
    return (i < 0 ? 0 : i) + 1;
  }
  function applyTimedMix(bar) {
    if (!score || mixMode !== 'minus' || !myParts().length) return;
    const want = new Set(myParts().filter((p) => bar >= p.from && bar <= p.to).map((p) => p.track));
    for (const t of [...timedMuted]) if (!want.has(t)) { api.changeTrackMute([score.tracks[t]], false); timedMuted.delete(t); }
    for (const t of want) if (!timedMuted.has(t)) { api.changeTrackMute([score.tracks[t]], true); timedMuted.add(t); }
  }
  let lastWhoBar = -1;
  function updLineup(bar) {
    if (!parts) return;
    applyTimedMix(curBarAhead());
    if (bar === lastWhoBar) return;
    lastWhoBar = bar;
    const now = partsAt(bar);
    const el = $('whoNow');
    el.hidden = false;
    const mineNow = now.filter((p) => p.member === me);
    // моя партия перешла на другую дорожку (например, с перебора на соло) — переключаем гриф и табы
    if (mineNow.length && !mineNow.some((p) => p.track === viewTrack) && score.tracks[mineNow[0].track]) {
      lastWhoBar = -1;
      setViewTrack(mineNow[0].track);
      toast(`Переход: ${score.tracks[mineNow[0].track].name.split('|').pop().trim()}`);
      return;
    }
    let status = '';
    if (me) {
      if (mineNow.length) {
        const p = mineNow[0];
        status = `<b class="you">▶ Твоя партия${p.note ? ' — ' + esc(p.note) : ''}</b> <span class="muted">до такта ${p.to}</span>`;
      } else {
        const next = myParts().filter((p) => p.from > bar).sort((a, b) => a.from - b.from)[0];
        status = next
          ? `<b class="wait">Твой выход через ${next.from - bar} ${plural(next.from - bar, 'такт', 'такта', 'тактов')}</b> <span class="muted">(такт ${next.from}${next.note ? ', ' + esc(next.note) : ''})</span>`
          : `<b class="muted">Твоя партия закончилась</b>`;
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
    st.profile.member = me;
    const m = members.find((x) => x.id === me);
    if (m) st.profile.role = m.role;
    save();
    lastWhoBar = -1;
    const curBar = curBarAhead();
    const t = (myParts().find((p) => curBar >= p.from && curBar <= p.to) || myParts()[0])?.track;
    if (t != null && score.tracks[t]) setViewTrack(t);
    else { setRoleChips(); toast(`У ${memberName(me)} нет партии в этой песне`); }
    renderSections();
  });

  // ---------- транспорт ----------
  $('btnPlay').addEventListener('click', () => api.playPause());
  $('btnBack').addEventListener('click', () => { api.stop(); pos.tick = 0; draw(true); });
  const setSpeed = (pct) => {
    pct = Math.max(25, Math.min(125, pct));
    api.playbackSpeed = pct / 100;
    $('speed').value = pct;
    $('speedVal').textContent = pct + '%';
  };
  $('speed').addEventListener('input', (e) => setSpeed(+e.target.value));
  $('spMinus').addEventListener('click', () => setSpeed(+$('speed').value - 5));
  $('spPlus').addEventListener('click', () => setSpeed(+$('speed').value + 5));
  $('btnLoop').addEventListener('click', () => {
    api.isLooping = !api.isLooping;
    $('btnLoop').classList.toggle('on', api.isLooping);
    toast(api.isLooping ? 'Повтор включён. Выделите такты мышкой/пальцем на табах или выберите часть.' : 'Повтор выключен');
  });
  $('btnMetro').addEventListener('click', (e) => {
    api.metronomeVolume = api.metronomeVolume > 0 ? 0 : 1;
    e.target.classList.toggle('on', api.metronomeVolume > 0);
  });
  $('btnCount').addEventListener('click', (e) => {
    api.countInVolume = api.countInVolume > 0 ? 0 : 1;
    e.target.classList.toggle('on', api.countInVolume > 0);
  });
  $('btnTrainer').addEventListener('click', () => {
    if (trainer) {
      trainer = null;
      $('btnTrainer').classList.remove('on');
      $('trainerInfo').textContent = '';
      $('stepBig').hidden = true;
      return;
    }
    const best = ss.bestSpeed[roles[viewTrack]] || 0;
    const start = Math.max(50, Math.min(85, best ? best - 10 : 60));
    const steps = [];
    for (let p = start; p < 100; p += 10) steps.push(p);
    steps.push(100);
    trainer = { steps, i: 0, passes: 0, need: 2 };
    setSpeed(steps[0]);
    api.isLooping = true;
    $('btnLoop').classList.add('on');
    $('btnTrainer').classList.add('on');
    updTrainer();
    toast(`Разгон: ${steps.join('% → ')}%. По 2 круга на каждой ступени.`);
  });
  function updTrainer() {
    const big = $('stepBig');
    big.hidden = !trainer;
    if (!trainer) return;
    const pct = trainer.steps[trainer.i];
    big.innerHTML = `<span>Шаг ${trainer.i + 1} из ${trainer.steps.length}</span><b>${pct >= 100 ? 'Полный темп' : pct + '% темпа'}</b><i>круг ${trainer.passes + 1} из ${trainer.need}</i>`;
    $('trainerInfo').textContent = `Шаг ${trainer.i + 1} из ${trainer.steps.length} · круг ${trainer.passes + 1}/${trainer.need}`;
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
          trainer = null;
          $('btnTrainer').classList.remove('on');
          $('stepBig').hidden = true;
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

  // ---------- запись себя поверх минуса ----------
  let latency = +(localStorage.getItem('kb-latency') || 0);
  $('latency').value = latency;
  $('latVal').textContent = latency;
  $('latency').addEventListener('input', (e) => {
    latency = +e.target.value;
    $('latVal').textContent = latency;
    localStorage.setItem('kb-latency', latency);
  });
  async function startRec() {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast('Браузер не поддерживает запись с микрофона');
    stopTake();
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch {
      return toast('Нет доступа к микрофону — разрешите его в настройках браузера');
    }
    if (pos.playing) api.pause();
    mixMode = 'minus';
    applyMix();
    setRoleChips();
    const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((m) => MediaRecorder.isTypeSupported?.(m)) || '';
    const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    rec = { recorder, chunks: [], stream, startTick: pos.tick, startedAt: performance.now(), offset: null, speed: api.playbackSpeed, role: roles[viewTrack] };
    recorder.ondataavailable = (e) => e.data.size && rec.chunks.push(e.data);
    recorder.onstop = saveRec;
    recorder.start();
    setRecUI(true);
    api.play();
  }
  function stopRec() {
    if (!rec) return;
    if (rec.recorder.state !== 'inactive') rec.recorder.stop();
    rec.stream.getTracks().forEach((t) => t.stop());
    if (pos.playing) api.pause();
    setRecUI(false);
  }
  async function saveRec() {
    const r = rec;
    rec = null;
    if (!r || !r.chunks.length) return;
    const blob = new Blob(r.chunks, { type: r.chunks[0].type || 'audio/webm' });
    const dur = (performance.now() - r.startedAt) / 1000;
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
      take.audio.play();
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
  async function renderRecs() {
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
  const setView = (v) => {
    viewMode = v;
    playerEl.dataset.view = v;
    seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
    requestAnimationFrame(() => { updStageLayout(); draw(true); });
  };
  $('neckToggle').addEventListener('click', () => {
    neckMode = isVertical() ? 'h' : 'v';
    localStorage.setItem('kb-neck', neckMode);
    updStageLayout();
    draw(true);
  });
  seg.addEventListener('click', (e) => e.target.dataset.v && setView(e.target.dataset.v));
  setView(viewMode);

  // горячие клавиши
  function onKey(e) {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
    if (e.code === 'Space') { e.preventDefault(); api.playPause(); }
    if (e.key === 'ArrowUp') setSpeed(+$('speed').value + 5);
    if (e.key === 'ArrowDown') setSpeed(+$('speed').value - 5);
    if (e.key === 'l' || e.key === 'д') $('btnLoop').click();
  }
  document.addEventListener('keydown', onKey);

  // учёт времени практики
  let acc = 0;
  const practiceTimer = setInterval(() => {
    if (pos.playing && !document.hidden) {
      acc += 15;
      addMinutes(0.25, song.id, roles[viewTrack]);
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
        const data = song.data ?? (song.encrypted ? await decryptFile(song.file) : await (await fetch(song.file)).arrayBuffer());
        api.load(data instanceof ArrayBuffer ? new Uint8Array(data) : data);
      }
    } catch (err) {
      console.error(err);
      $('scoreLoading').textContent = 'Не удалось открыть файл: ' + err.message;
    }
  })();

  return () => {
    destroyed = true;
    if (rec) stopRec();
    stopTake();
    cancelAnimationFrame(raf);
    clearInterval(practiceTimer);
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', onResize);
    try { api.destroy(); } catch {}
  };
}
