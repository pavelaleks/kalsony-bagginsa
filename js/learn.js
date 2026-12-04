// Учёба: гриф и лады, тренажёр нот, аккорды, «минута смены аккордов», бас.
import { getState, save, addMinutes, toast, esc } from './store.js';
import { voicingsTab, circleTab, pentaTab, jamTab, riffsTab, solosTab } from './learn-pro.js';
import { TUNINGS, SCALES, CHORDS, NOTE_NAMES, NOTE_RU, noteName, fretboardSVG, chordDiagramSVG, chordMidis, strum, pluck, nameToPc, findChord } from './music.js';

// Разделы «Учёбы»: главный экран — плитки по группам, раздел открывается целиком (без боковой прокрутки вкладок)
const GROUPS = [
  ['Играть', [
    ['solos', '🌹', 'Соло', 'Красивые гитарные соло: Scorpions, Steelheart, Gary Moore…'],
    ['riffs', '🎸', 'Риффы', 'Знаменитые риффы с настоящими табами'],
    ['jam', '🎷', 'Джем', 'Блюз, джаз, рок под аккомпанемент'],
    ['penta', '🎯', 'Пентатоника', '5 позиций и упражнения'],
    ['bass', '🎸', 'Басовые ходы', 'Тоника, квинта, подходы'],
  ]],
  ['Аккорды', [
    ['voicings', '🖐', 'Аккорды по грифу', 'Любой аккорд во всех позициях'],
    ['chords', '🎵', 'Основные аккорды', 'Аппликатуры и звук'],
    ['changes', '⏱', 'Смена аккордов', 'Минута на пару аккордов'],
    ['circle', '⭕', 'Круг квинт', 'Аккорды тональности'],
  ]],
  ['Гриф, ноты и ритм', [
    ['fretboard', '🎼', 'Гриф и лады', 'Ноты и гаммы на грифе'],
    ['quiz', '🧠', 'Тренажёр нот', 'Найди ноту на время'],
    ['@drums', '🥁', 'Барабаны и метроном', 'Грувы, метроном, «пропуски», разгон темпа'],
  ]],
];
const ALL = GROUPS.flatMap(([, items]) => items);

export function renderLearn(view, tab) {
  const item = ALL.find(([id]) => id === tab);
  if (!item) {
    view.innerHTML = `
      <div class="page-head"><div><h1>Учёба</h1></div></div>
      ${GROUPS.map(([g, items]) => `
        <h3 class="learn-group">${g}</h3>
        <div class="learn-tiles">${items.map(([id, ico, name, desc]) => `
          <a class="card learn-tile" href="${id.startsWith('@') ? '#/' + id.slice(1) : '#/learn/' + id}"><span class="lt-ico">${ico}</span><b>${name}</b><small>${desc}</small></a>`).join('')}
        </div>`).join('')}`;
    return null;
  }
  view.innerHTML = `
    <div class="page-head learn-head">
      <a class="btn ghost small back" href="#/learn" aria-label="Назад к учёбе">←</a>
      <div style="min-width:0"><h1>${item[2]}</h1></div>
    </div>
    <div id="learnBody" class="learn-grid"></div>`;
  const body = view.querySelector('#learnBody');
  const fn = { fretboard, quiz, chords, changes, bass, voicings: voicingsTab, circle: circleTab, penta: pentaTab, jam: jamTab, riffs: riffsTab, solos: solosTab }[tab];
  return fn(body) || null;
}

const instSelect = (id, val) => `<select id="${id}" style="width:auto">${Object.entries(TUNINGS).map(([k, t]) => `<option value="${k}" ${k === val ? 'selected' : ''}>${t.name}</option>`).join('')}</select>`;
const keySelect = (id, val) => `<select id="${id}" style="width:auto">${NOTE_NAMES.map((n) => `<option ${n === val ? 'selected' : ''}>${n}</option>`).join('')}</select>`;

// ---------- Гриф и лады ----------
function fretboard(body) {
  let inst = 'guitar', key = 'A', scale = 'minorPent', mode = 'scale', note = 'A', labels = 'names';
  body.innerHTML = `
    <div class="card grid">
      <div class="row">
        ${instSelect('inst', inst)}
        <div class="tabs" id="fbMode"><button data-m="scale" class="on">Лад / гамма</button><button data-m="note">Где нота</button></div>
        <span id="scaleCtl" class="row">${keySelect('key', key)}
          <select id="scale" style="width:auto">${Object.entries(SCALES).map(([k, s]) => `<option value="${k}" ${k === scale ? 'selected' : ''}>${s.name}</option>`).join('')}</select></span>
        <span id="noteCtl" class="row" hidden>${keySelect('note', note)}</span>
        <select id="labels" style="width:auto"><option value="names">Названия нот</option><option value="degrees">Ступени (1, ♭3, 5…)</option><option value="none">Без подписей</option></select>
      </div>
      <div class="fb-wrap" id="fb"></div>
      <p class="muted small" id="fbHint"></p>
    </div>
    <div class="card grid">
      <h3>Как этим пользоваться</h3>
      <p class="muted small">Для соло: выберите тональность песни (Zombie — E минор, «Спокойная ночь» — A минор) и <b>минорную пентатонику</b>. Все ноты на подсветке «безопасны» для импровизации. Коричневые кружки — тоника (главная нота), на ней хорошо заканчивать фразу. Нажмите на любую ноту, чтобы услышать её.</p>
    </div>`;
  const $ = (id) => body.querySelector('#' + id);
  const DEG = ['1', '♭2', '2', '♭3', '3', '4', '♭5', '5', '♭6', '6', '♭7', '7'];
  function draw() {
    const t = TUNINGS[inst].strings;
    const marks = [];
    const rootPc = nameToPc(mode === 'scale' ? key : note);
    const steps = mode === 'scale' ? SCALES[scale].steps : [0];
    t.forEach((open, i) => {
      for (let f = 0; f <= 15; f++) {
        const pc = (open + f) % 12;
        const rel = (pc - rootPc + 12) % 12;
        if (!steps.includes(rel)) continue;
        const isRoot = rel === 0;
        marks.push({
          s: i + 1, f, color: isRoot ? '#c8742b' : inst === 'bass' ? '#46d1c0' : '#ffb547', r: 11,
          label: labels === 'none' ? '' : labels === 'degrees' ? DEG[rel] : NOTE_NAMES[pc],
        });
      }
    });
    $('fb').innerHTML = fretboardSVG({ tuning: t, frets: 15, marks, onClickData: true });
    $('fbHint').textContent = mode === 'scale' ? `${key} ${SCALES[scale].name.toLowerCase()}: ${steps.map((s) => NOTE_NAMES[(rootPc + s) % 12]).join(' – ')}` : `Нота ${note} (${NOTE_RU[note]}) на всём грифе — найдите все за 10 секунд`;
  }
  $('fb').onclick = (e) => {
    const r = e.target.closest('[data-s]');
    if (!r) return;
    const midi = TUNINGS[inst].strings[r.dataset.s - 1] + +r.dataset.f;
    pluck(midi);
    toast(`${noteName(midi)} · ${NOTE_RU[noteName(midi)]} · струна ${r.dataset.s}, лад ${r.dataset.f}`);
  };
  $('inst').onchange = (e) => { inst = e.target.value; draw(); };
  $('key').onchange = (e) => { key = e.target.value; draw(); };
  $('note').onchange = (e) => { note = e.target.value; draw(); };
  $('scale').onchange = (e) => { scale = e.target.value; draw(); };
  $('labels').onchange = (e) => { labels = e.target.value; draw(); };
  $('fbMode').onclick = (e) => {
    if (!e.target.dataset.m) return;
    mode = e.target.dataset.m;
    $('fbMode').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.m === mode));
    $('scaleCtl').hidden = mode !== 'scale';
    $('noteCtl').hidden = mode !== 'note';
    draw();
  };
  draw();
}

// ---------- Тренажёр нот ----------
function quiz(body) {
  const st = getState();
  let inst = 'guitar', maxFret = 5, running = false, score = 0, wrong = 0, left = 60, q = null, timer = null, mode = 'name';
  body.innerHTML = `
    <div class="card quiz">
      <div class="row">
        ${instSelect('qInst', inst)}
        <select id="qFrets" style="width:auto"><option value="5">Лады 0–5 (начало)</option><option value="7">Лады 0–7</option><option value="12">Лады 0–12 (весь гриф)</option></select>
        <div class="tabs" id="qMode"><button data-m="name" class="on">Назови ноту</button><button data-m="find">Найди на грифе</button></div>
        <span class="spacer"></span>
        <div class="score-pills"><span class="pill">✓ <span id="qScore">0</span></span><span class="pill">✗ <span id="qWrong">0</span></span><span class="pill">⏱ <span id="qLeft">60</span></span><span class="pill">рекорд <span id="qBest">0</span></span></div>
      </div>
      <div class="quiz-q" id="qText">Нажмите «Старт» — 60 секунд, отвечайте как можно быстрее.</div>
      <div class="fb-wrap" id="qFb"></div>
      <div class="note-buttons" id="qBtns">${NOTE_NAMES.map((n) => `<button class="btn" data-n="${n}">${n}<small class="muted" style="font-size:11px;margin-left:4px">${NOTE_RU[n]}</small></button>`).join('')}</div>
      <div class="row"><button class="btn primary" id="qStart">Старт</button><span class="muted small">Совет: сначала выучите ноты на 6-й и 5-й струнах — от них строятся все баррэ-аккорды и басовые партии.</span></div>
    </div>`;
  const $ = (id) => body.querySelector('#' + id);
  const bestKey = () => (inst === 'bass' ? 'bestBass' : 'best');
  const updBest = () => ($('qBest').textContent = st.quiz[bestKey()] || 0);
  updBest();
  function next() {
    const t = TUNINGS[inst].strings;
    const s = 1 + Math.floor(Math.random() * t.length);
    const f = Math.floor(Math.random() * (maxFret + 1));
    q = { s, f, midi: t[s - 1] + f };
    if (mode === 'name') {
      $('qText').textContent = `Какая это нота? (струна ${s}, лад ${f})`;
      $('qFb').innerHTML = fretboardSVG({ tuning: t, frets: Math.max(maxFret, 5), marks: [{ s, f, color: '#ffb547', r: 13, label: '?' }] });
    } else {
      q.target = noteName(q.midi);
      $('qText').innerHTML = `Найдите <b style="color:var(--accent)">${q.target}</b> (${NOTE_RU[q.target]}) на струне ${s}`;
      $('qFb').innerHTML = fretboardSVG({ tuning: t, frets: Math.max(maxFret, 5), marks: [], activeStrings: [s], onClickData: true });
    }
  }
  function answer(ok) {
    const card = body.querySelector('.quiz');
    card.classList.remove('flash-good', 'flash-bad');
    void card.offsetWidth;
    card.classList.add(ok ? 'flash-good' : 'flash-bad');
    if (ok) { score++; pluck(q.midi, 0, { dur: 0.6 }); } else wrong++;
    $('qScore').textContent = score;
    $('qWrong').textContent = wrong;
    if (!ok) toast(`Это ${noteName(q.midi)} (${NOTE_RU[noteName(q.midi)]})`);
    next();
  }
  $('qBtns').onclick = (e) => {
    const b = e.target.closest('[data-n]');
    if (!b || !running || mode !== 'name') return;
    answer(b.dataset.n === noteName(q.midi));
  };
  $('qFb').onclick = (e) => {
    const r = e.target.closest('[data-s]');
    if (!r || !running || mode !== 'find') return;
    if (+r.dataset.s !== q.s) return toast(`Ищем на струне ${q.s}`);
    const midi = TUNINGS[inst].strings[q.s - 1] + +r.dataset.f;
    answer(noteName(midi) === q.target);
  };
  $('qMode').onclick = (e) => {
    if (!e.target.dataset.m || running) return;
    mode = e.target.dataset.m;
    $('qMode').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.m === mode));
    $('qBtns').hidden = mode !== 'name';
  };
  $('qInst').onchange = (e) => { inst = e.target.value; updBest(); };
  $('qFrets').onchange = (e) => (maxFret = +e.target.value);
  $('qStart').onclick = () => {
    if (running) return;
    running = true; score = 0; wrong = 0; left = 60;
    $('qScore').textContent = 0; $('qWrong').textContent = 0;
    $('qStart').disabled = true;
    next();
    timer = setInterval(() => {
      left--;
      $('qLeft').textContent = left;
      if (left <= 0) {
        clearInterval(timer);
        running = false;
        $('qStart').disabled = false;
        addMinutes(1);
        st.quiz.total = (st.quiz.total || 0) + score;
        const k = bestKey();
        if (score > (st.quiz[k] || 0)) { st.quiz[k] = score; toast(`🏆 Новый рекорд: ${score}!`); } else toast(`Результат: ${score}. Рекорд: ${st.quiz[k]}`);
        save();
        updBest();
        $('qText').textContent = `Время! ${score} верных, ${wrong} ошибок. Ещё раз?`;
      }
    }, 1000);
  };
  return () => clearInterval(timer);
}

// ---------- Аккорды ----------
function chords(body) {
  let sel = 'Em', anim = null;
  const groups = [
    ['Открытые — начните с них', CHORDS.filter((c) => c.level === 1 && !c.power && !c.alias)],
    ['Пауэр-аккорды (для овердрайва)', CHORDS.filter((c) => c.power)],
    ['Посложнее и баррэ', CHORDS.filter((c) => c.level >= 2 && !c.power && !c.alias)],
  ];
  body.innerHTML = `
    <div class="card grid">
      <div class="stage-top">
        <div class="chord-now" id="cName">Em</div>
        <div class="stage-meta"><div class="muted" id="cNotes"></div>
          <div class="row"><button class="btn small primary" id="cPlay">▶ Звук</button><button class="btn small" id="cArp">Перебор по струнам</button></div></div>
        <div class="chord-diag" id="cDiag"></div>
      </div>
      <div class="fb-wrap" id="cFb"></div>
      <p class="muted small">Цифры в кружках — какими пальцами ставить: 1 указательный, 2 средний, 3 безымянный, 4 мизинец. × — струну не играем.</p>
    </div>
    ${groups.map(([t, list]) => `<div class="card grid"><h3>${t}</h3><div class="chord-grid">${list.map((c) => `<div class="card chord-card" data-c="${esc(c.name)}"><div class="nm">${esc(c.name)}</div>${chordDiagramSVG(c, { size: 1 })}</div>`).join('')}</div></div>`).join('')}`;
  const $ = (id) => body.querySelector('#' + id);
  function show(name, sequence = false) {
    sel = name;
    const c = findChord(name);
    $('cName').textContent = name;
    $('cDiag').innerHTML = chordDiagramSVG(c, { size: 0.9 });
    const midis = chordMidis(c);
    $('cNotes').textContent = 'Ноты: ' + [...new Set(midis.map(noteName))].join(' · ');
    body.querySelectorAll('.chord-card').forEach((el) => el.classList.toggle('on', el.dataset.c === name));
    const marks = c.frets.map((f, i) => (f < 0 ? { s: i + 1, f: 0, mute: true } : { s: i + 1, f, color: '#ffb547', r: 13, label: f === 0 ? noteName(TUNINGS.guitar.strings[i]) : c.fingers?.[i] || '' }));
    $('cFb').innerHTML = fretboardSVG({ frets: 12, marks });
  }
  function arp() {
    clearTimeout(anim);
    const c = findChord(sel);
    const order = c.frets.map((f, i) => ({ f, s: i + 1 })).filter((x) => x.f >= 0).reverse();
    let k = 0;
    const step = () => {
      if (k >= order.length) return show(sel);
      const cur = order[k];
      const marks = c.frets.map((f, i) => (f < 0 ? { s: i + 1, f: 0, mute: true } : { s: i + 1, f, color: '#ffb547', r: i + 1 === cur.s ? 15 : 11, opacity: i + 1 === cur.s ? 1 : 0.3, label: i + 1 === cur.s ? noteName(TUNINGS.guitar.strings[i] + f) : '' }));
      $('cFb').innerHTML = fretboardSVG({ frets: 12, marks, activeStrings: [cur.s] });
      pluck(TUNINGS.guitar.strings[cur.s - 1] + cur.f, 0, { dur: 1.2 });
      k++;
      anim = setTimeout(step, 380);
    };
    step();
  }
  body.addEventListener('click', (e) => {
    const card = e.target.closest('.chord-card');
    if (card) { show(card.dataset.c); strum(chordMidis(findChord(card.dataset.c))); }
  });
  $('cPlay').onclick = () => strum(chordMidis(findChord(sel)));
  $('cArp').onclick = arp;
  show(sel);
  return () => clearTimeout(anim);
}

// ---------- Минута смены аккордов ----------
function changes(body) {
  const st = getState();
  const pairs = [['Em', 'C'], ['C', 'G'], ['G', 'D'], ['Am', 'G'], ['G', 'Dm'], ['F', 'C'], ['Am', 'E'], ['Em', 'D/F#']];
  let pair = pairs[0], left = 60, count = 0, timer = null, metro = null, running = false;
  body.innerHTML = `
    <div class="card grid">
      <h2>«Минута смены»</h2>
      <p class="muted">Классическое упражнение: 60 секунд переставляете два аккорда туда-обратно, считаете смены. Каждый день записывайте рекорд — через неделю переходы станут чистыми. Все пары взяты из ваших песен.</p>
      <div class="chips" id="pairs">${pairs.map((p, i) => `<button class="chip ${i === 0 ? 'on' : ''}" data-i="${i}">${p[0]} ↔ ${p[1]} <span class="muted small">${st.changes[p.join('-')] ? '★' + st.changes[p.join('-')] : ''}</span></button>`).join('')}</div>
      <div class="row" style="justify-content:center;gap:30px" id="pairDiag"></div>
      <div class="big-timer" id="chTime">60</div>
      <div class="big-count"><span id="chCount">0</span> <span class="muted" style="font-size:16px">смен</span></div>
      <div class="row" style="justify-content:center">
        <button class="btn primary" id="chStart">Старт</button>
        <button class="btn" id="chTap" style="min-width:160px;min-height:60px;font-size:18px" disabled>＋1 смена (пробел)</button>
      </div>
    </div>`;
  const $ = (id) => body.querySelector('#' + id);
  const drawPair = () => ($('pairDiag').innerHTML = pair.map((n) => `<div style="text-align:center"><div class="nm" style="font-weight:800;font-size:22px">${n}</div>${chordDiagramSVG(findChord(n), { size: 1.2 })}</div>`).join(''));
  drawPair();
  $('pairs').onclick = (e) => {
    const c = e.target.closest('.chip');
    if (!c || running) return;
    pair = pairs[+c.dataset.i];
    $('pairs').querySelectorAll('.chip').forEach((x) => x.classList.toggle('on', x === c));
    drawPair();
  };
  const inc = () => { if (running) { count++; $('chCount').textContent = count; } };
  $('chTap').onclick = inc;
  const onKey = (e) => { if (e.code === 'Space' && running) { e.preventDefault(); inc(); } };
  document.addEventListener('keydown', onKey);
  $('chStart').onclick = () => {
    if (running) return;
    running = true; left = 60; count = 0;
    $('chCount').textContent = 0;
    $('chTap').disabled = false; $('chStart').disabled = true;
    timer = setInterval(() => {
      left--;
      $('chTime').textContent = left;
      if (left <= 0) {
        clearInterval(timer);
        running = false;
        $('chTap').disabled = true; $('chStart').disabled = false;
        const k = pair.join('-');
        addMinutes(1);
        if (count > (st.changes[k] || 0)) { st.changes[k] = count; toast(`🏆 Рекорд для ${pair.join(' ↔ ')}: ${count}`); } else toast(`${count} смен. Рекорд: ${st.changes[k]}`);
        save();
        $('chTime').textContent = '60';
      }
    }, 1000);
  };
  return () => { clearInterval(timer); clearInterval(metro); document.removeEventListener('keydown', onKey); };
}

// ---------- Бас ----------
function bass(body) {
  let chord = 'Em', pattern = 'r58', anim = null;
  const PAT = {
    r58: { name: 'Тоника – квинта – октава', steps: [0, 7, 12, 7] },
    r5: { name: 'Тоника – квинта', steps: [0, 7, 0, 7] },
    arp: { name: 'Арпеджио (1-3-5-8)', steps: [0, 'third', 7, 12] },
    walk: { name: 'Подход к следующему аккорду', steps: [0, 7, 12, 'approach'] },
  };
  const names = ['Em', 'C', 'G', 'D', 'Am', 'Dm', 'F', 'E'];
  body.innerHTML = `
    <div class="card grid">
      <div class="row">
        <div class="chips">${names.map((n) => `<button class="chip ${n === chord ? 'on' : ''}" data-c="${n}">${n}</button>`).join('')}</div>
      </div>
      <div class="row">
        <select id="bPat" style="width:auto">${Object.entries(PAT).map(([k, p]) => `<option value="${k}">${p.name}</option>`).join('')}</select>
        <button class="btn primary small" id="bPlay">▶ Сыграть</button>
      </div>
      <div class="fb-wrap" id="bFb"></div>
      <p class="muted small" id="bHint"></p>
    </div>
    <div class="card grid"><h3>Почему это важно</h3><p class="muted small">В рок-песнях бас чаще всего играет тонику аккорда восьмыми (как в демо Zombie и «Спокойной ночи»). Как только это уверенно — добавляйте квинту и октаву, а в конце такта «подход» к следующему аккорду: так партия начинает «ходить» и звучит живее.</p></div>`;
  const $ = (id) => body.querySelector('#' + id);
  const t = TUNINGS.bass.strings; // G D A E
  function positions() {
    const pc = nameToPc(chord);
    const minor = /m(?!aj)/.test(chord.slice(1));
    // тоника на E или A струне
    let s = 4, f = (pc - (t[3] % 12) + 12) % 12;
    if (f > 7) { s = 3; f = (pc - (t[2] % 12) + 12) % 12; }
    const root = t[s - 1] + f;
    const toPos = (midi) => {
      for (let ss = s; ss >= 1; ss--) { const ff = midi - t[ss - 1]; if (ff >= Math.max(0, f - 1) && ff <= f + 4) return { s: ss, f: ff, midi }; }
      for (let ss = 4; ss >= 1; ss--) { const ff = midi - t[ss - 1]; if (ff >= 0 && ff <= 12) return { s: ss, f: ff, midi }; }
      return null;
    };
    return PAT[pattern].steps.map((x) => {
      if (x === 'third') return toPos(root + (minor ? 3 : 4));
      if (x === 'approach') return toPos(root + 11) || toPos(root - 1);
      return toPos(root + x);
    }).filter(Boolean);
  }
  function draw(activeK = -1) {
    const pos = positions();
    const marks = pos.map((p, k) => ({ s: p.s, f: p.f, color: k === 0 ? '#c8742b' : '#46d1c0', r: k === activeK ? 15 : 12, opacity: activeK < 0 || k === activeK ? 1 : 0.35, label: activeK === k ? noteName(p.midi) : String(k + 1) }));
    $('bFb').innerHTML = fretboardSVG({ tuning: t, frets: 12, marks, activeStrings: activeK >= 0 ? [pos[activeK].s] : [], activeColor: '#46d1c0' });
    $('bHint').textContent = `${chord}: ${pos.map((p) => noteName(p.midi)).join(' → ')} (цифры — порядок)`;
  }
  function play() {
    clearTimeout(anim);
    const pos = positions();
    let k = 0;
    const step = () => {
      if (k >= pos.length * 2) return draw();
      const i = k % pos.length;
      draw(i);
      pluck(pos[i].midi, 0, { dur: 0.5, gain: 0.35, type: 'sine' });
      k++;
      anim = setTimeout(step, 400);
    };
    step();
  }
  body.querySelector('.chips').onclick = (e) => {
    const c = e.target.closest('.chip');
    if (!c) return;
    chord = c.dataset.c;
    body.querySelectorAll('.chips .chip').forEach((x) => x.classList.toggle('on', x === c));
    draw();
  };
  $('bPat').onchange = (e) => { pattern = e.target.value; draw(); };
  $('bPlay').onclick = play;
  draw();
  return () => clearTimeout(anim);
}
