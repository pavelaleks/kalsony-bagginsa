// Учёба, продвинутые разделы: аккорды по всему грифу, круг квинт, пентатоники, джем (блюз/джаз/рок), риффы.
import { esc, toast, loadCatalog } from './store.js';
import { isUnlocked } from './bandlock.js';
import { TUNINGS, NOTE_NAMES, noteName, fretboardSVG, chordDiagramSVG, strum, pluck, click, audio } from './music.js';
import { voicings, parseChord, QUALITIES, QUALITY_ORDER, CIRCLE, keyName, diatonic, PROGRESSIONS, pentaPositions, PATTERNS, chordToneNames, chordToneNameMap } from './theory.js';
import { createJam, blues12, twoFiveOne } from './jam.js';

const KEYS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const keyChips = (id, sel) => `<div class="chips key-grid" id="${id}">${KEYS.map((k) => `<button class="chip ${k === sel ? 'on' : ''}" data-k="${k}">${k}</button>`).join('')}</div>`;
const onChips = (el, attr, fn) => el.addEventListener('click', (e) => {
  const b = e.target.closest(`[data-${attr}]`);
  if (!b) return;
  el.querySelectorAll(`[data-${attr}]`).forEach((x) => x.classList.toggle('on', x === b));
  fn(b.dataset[attr]);
});
const midiOf = (frets, tuning = TUNINGS.guitar.strings) => frets.map((f, i) => (f < 0 ? null : tuning[i] + f)).filter((x) => x != null);
// метки всех нот аккорда/гаммы по всему грифу
function toneMarks(pcs, rootPc, tuning, frets = 15, hi = new Set(), color = '#ffb547', names = null) {
  const marks = [];
  tuning.forEach((open, i) => {
    for (let f = 0; f <= frets; f++) {
      const pc = (open + f) % 12;
      if (!pcs.has(pc)) continue;
      const isRoot = pc === rootPc;
      marks.push({ s: i + 1, f, r: 10, color: isRoot ? '#e8590c' : hi.has(pc) ? color : '#6f6458', label: names?.get(pc) || NOTE_NAMES[pc], ink: '#1a1208' });
    }
  });
  return marks;
}

// ---------- Аккорды по всему грифу ----------
export function voicingsTab(body) {
  let root = 'E', q = 'm', slash = '';
  const fromSongs = ['Em', 'Em/B', 'Cmaj7', 'G6', 'Dadd9/F#', 'Dsus2', 'Am', 'Asus2', 'G', 'Dm', 'C', 'F', 'D', 'A', 'Cadd9', 'E5', 'A5'];
  body.innerHTML = `
    <div class="card grid">
      <div class="muted small">Тоника</div>${keyChips('vRoot', root)}
      <div class="muted small">Тип аккорда</div>
      <div class="chips qual-grid" id="vQual">${QUALITY_ORDER.map((k) => `<button class="chip ${k === q ? 'on' : ''}" data-q="${k}">${k || 'мажор'}</button>`).join('')}</div>
      <div class="row small muted">Из ваших песен: <span class="chips" id="vSongs">${fromSongs.map((n) => `<button class="chip" data-n="${n}">${n}</button>`).join('')}</span></div>
    </div>
    <div class="card grid">
      <div class="row"><h2 id="vName"></h2><span class="muted" id="vNotes"></span></div>
      <div class="fb-wrap wide-fb" id="vMap"></div>
      <p class="muted small">Все ноты аккорда на грифе: оранжевые — тоника. Ниже — удобные аппликатуры от открытой позиции до 15-го лада. Нажмите на любую — прозвучит и подсветится на грифе.</p>
      <div class="chord-grid" id="vList"></div>
    </div>`;
  const $ = (id) => body.querySelector('#' + id);
  function draw(sel = 0) {
    const name = root + q + (slash ? '/' + slash : '');
    const c = parseChord(name);
    const pcs = new Set(c.iv.map((i) => (c.root + i) % 12));
    const vs = voicings(name);
    const names = chordToneNameMap(root, c.iv);
    $('vName').textContent = name;
    $('vNotes').textContent = `${QUALITIES[q].name}${slash ? `, в басу ${slash}` : ''} · ноты: ${chordToneNames(root, c.iv).join(' ')}`;
    const v = vs[sel];
    const marks = toneMarks(pcs, c.root, TUNINGS.guitar.strings, 15, new Set(), '#ffb547', names).map((m) => ({ ...m, opacity: v ? 0.35 : 1 }));
    if (v) v.frets.forEach((f, i) => f >= 0 && marks.push({ s: i + 1, f, r: 13, color: '#ffb547', label: names.get((TUNINGS.guitar.strings[i] + f) % 12) || noteName(TUNINGS.guitar.strings[i] + f) }));
    $('vMap').innerHTML = fretboardSVG({ frets: 15, marks });
    $('vList').innerHTML = vs.length
      ? vs.map((x, i) => `<div class="card chord-card ${i === sel ? 'on' : ''}" data-i="${i}"><div class="nm">${x.pos ? x.pos + ' лад' : 'открытый'}</div>${chordDiagramSVG(x)}</div>`).join('')
      : '<p class="muted">Удобных аппликатур не нашлось</p>';
  }
  onChips($('vRoot'), 'k', (k) => { root = k; slash = ''; draw(); });
  onChips($('vQual'), 'q', (k) => { q = k; slash = ''; draw(); });
  $('vSongs').onclick = (e) => {
    const b = e.target.closest('[data-n]');
    if (!b) return;
    const c = parseChord(b.dataset.n);
    root = KEYS[c.root]; q = c.q;
    slash = b.dataset.n.includes('/') ? b.dataset.n.split('/')[1] : '';
    body.querySelectorAll('#vRoot .chip').forEach((x) => x.classList.toggle('on', x.dataset.k === root));
    body.querySelectorAll('#vQual .chip').forEach((x) => x.classList.toggle('on', x.dataset.q === q));
    draw();
  };
  $('vList').onclick = (e) => {
    const card = e.target.closest('[data-i]');
    if (!card) return;
    const i = +card.dataset.i;
    draw(i);
    strum(midiOf(voicings(root + q + (slash ? '/' + slash : ''))[i].frets));
  };
  draw();
}

// ---------- Круг квинт ----------
export function circleTab(body) {
  let key = 0, minor = false, jam = null;
  body.innerHTML = `
    <div class="card grid">
      <p class="muted small">Нажмите тональность. Подсвеченный «клин» — аккорды, которые в ней звучат вместе: снаружи мажорные (I, IV, V), внутри минорные (ii, iii, vi), пунктиром — уменьшённый. Во время проигрывания текущий аккорд горит зелёным. Соседние по кругу тональности отличаются одной нотой — поэтому соседи так хорошо сочетаются.</p>
      <div class="circle-wrap" id="cCircle"></div>
    </div>
    <div class="card grid">
      <h2 id="cTitle"></h2>
      <div class="chips" id="cDia"></div>
      <h3>Последовательности</h3>
      <div class="grid" id="cProg" style="gap:8px"></div>
      <div class="row"><span class="muted small">Темп</span><input type="range" id="cTempo" min="60" max="160" value="96" style="max-width:240px"/><b id="cTempoV">96</b></div>
    </div>`;
  const $ = (id) => body.querySelector('#' + id);
  // Подсветка «клина» тональности: 6 соседних аккордов лада + уменьшённый; playing — аккорд, который звучит сейчас
  function drawCircle(playing = null) {
    const R1 = 150, R2 = 98, cx = 170, cy = 170;
    const majPc = minor ? (key + 3) % 12 : key; // параллельный мажор задаёт место на круге
    const k = CIRCLE.indexOf(majPc);
    const at = (d) => (k + d + 12) % 12;
    const outerDeg = minor ? { [at(-1)]: 'VI', [at(0)]: 'III', [at(1)]: 'VII' } : { [at(-1)]: 'IV', [at(0)]: 'I', [at(1)]: 'V' };
    const innerDeg = minor ? { [at(-1)]: 'iv', [at(0)]: 'i', [at(1)]: 'v', [at(2)]: 'ii°' } : { [at(-1)]: 'ii', [at(0)]: 'vi', [at(1)]: 'iii', [at(2)]: 'vii°' };
    const play = playing ? parseChord(playing) : null;
    const playMinor = play && (play.q.startsWith('m') || play.q === 'dim');
    const ang = (i) => (i / 12) * Math.PI * 2 - Math.PI / 2;
    let o = `<svg viewBox="0 0 340 340" class="circle-svg">`;
    // сектор тональности
    const a0 = ang(k - 1.5), a1 = ang(k + 1.5), Ro = 172, Ri = 44;
    const pt = (r, a) => `${(cx + Math.cos(a) * r).toFixed(1)} ${(cy + Math.sin(a) * r).toFixed(1)}`;
    o += `<path d="M ${pt(Ri, a0)} L ${pt(Ro, a0)} A ${Ro} ${Ro} 0 0 1 ${pt(Ro, a1)} L ${pt(Ri, a1)} A ${Ri} ${Ri} 0 0 0 ${pt(Ri, a0)} Z" fill="rgba(255,181,71,0.10)" stroke="rgba(255,181,71,0.45)" stroke-width="1.5"/>`;
    CIRCLE.forEach((pc, i) => {
      const a = ang(i);
      const rel = (pc + 9) % 12;
      const x1 = cx + Math.cos(a) * R1 * 0.82, y1 = cy + Math.sin(a) * R1 * 0.82;
      const x2 = cx + Math.cos(a) * R2 * 0.7, y2 = cy + Math.sin(a) * R2 * 0.7;
      const oDeg = outerDeg[i], iDeg = innerDeg[i];
      const oTonic = !minor && i === k, iTonic = minor && i === k;
      const oPlay = play && !playMinor && play.root === pc, iPlay = play && playMinor && play.root === rel;
      const oFill = oPlay ? '#7bd88f' : oTonic ? '#ffb547' : oDeg ? '#4a3a26' : '#2c2621';
      const iFill = iPlay ? '#7bd88f' : iTonic ? '#46d1c0' : iDeg ? '#2f3a37' : '#231e1a';
      const oInk = oPlay || oTonic ? '#1a1208' : oDeg ? '#fff3df' : '#8a7c6c';
      const iInk = iPlay || iTonic ? '#062421' : iDeg ? '#e6fffb' : '#6f6458';
      const iName = keyName(rel, true) + (iDeg && iDeg.includes('°') ? 'dim' : 'm');
      o += `<g class="c-key" data-pc="${pc}" data-m="0"><circle cx="${x1}" cy="${y1}" r="26" fill="${oFill}" stroke="${oDeg ? '#ffb547' : '#3a322b'}" stroke-width="${oDeg ? 2 : 1}"/>
        <text x="${x1}" y="${y1 + (oDeg ? 3 : 6)}" text-anchor="middle" font-size="17" font-weight="800" fill="${oInk}">${keyName(pc)}</text>
        ${oDeg ? `<text x="${x1}" y="${y1 + 17}" text-anchor="middle" font-size="10" font-weight="800" fill="${oInk}" opacity="0.8">${oDeg}</text>` : ''}</g>`;
      o += `<g class="c-key" data-pc="${rel}" data-m="1"><circle cx="${x2}" cy="${y2}" r="20" fill="${iFill}" stroke="${iDeg ? '#46d1c0' : '#3a322b'}" stroke-width="${iDeg ? 2 : 1}" ${iDeg && iDeg.includes('°') ? 'stroke-dasharray="3 3"' : ''}/>
        <text x="${x2}" y="${y2 + (iDeg ? 2 : 5)}" text-anchor="middle" font-size="${iName.length > 4 ? 10 : 12}" font-weight="700" fill="${iInk}">${iName}</text>
        ${iDeg ? `<text x="${x2}" y="${y2 + 13}" text-anchor="middle" font-size="9" font-weight="800" fill="${iInk}" opacity="0.8">${iDeg}</text>` : ''}</g>`;
    });
    $('cCircle').innerHTML = o + '</svg>';
  }
  function drawKey() {
    const d = diatonic(key, minor);
    $('cTitle').textContent = `${keyName(key, minor)}${minor ? ' минор' : ' мажор'}: аккорды лада`;
    $('cDia').innerHTML = d.map((x) => `<button class="chip dia" data-n="${x.name}"><small>${x.roman}</small> ${x.name}</button>`).join('');
    const progs = PROGRESSIONS.filter((p) => !!p.minor === minor);
    $('cProg').innerHTML = progs.map((p, i) => {
      const chords = p.degs.map((g) => (p.majorV && g === 4 ? d[4].name.replace(/m$/, '') : d[g].name));
      return `<div class="row prog-row"><button class="btn small" data-p="${i}">▶</button><b>${p.name}</b><span class="muted">${chords.join(' – ')}</span></div>`;
    }).join('');
  }
  $('cCircle').onclick = (e) => {
    const g = e.target.closest('.c-key');
    if (!g) return;
    key = +g.dataset.pc; minor = g.dataset.m === '1';
    stopJam(); drawCircle(); drawKey();
  };
  $('cDia').onclick = (e) => {
    const b = e.target.closest('[data-n]');
    if (!b) return;
    const v = voicings(b.dataset.n)[0];
    if (v) strum(midiOf(v.frets));
    drawCircle(b.dataset.n);
  };
  function stopJam() { jam?.stop(); jam = null; body.querySelectorAll('[data-p]').forEach((x) => (x.textContent = '▶')); if ($('cCircle')) drawCircle(); }
  $('cProg').onclick = (e) => {
    const b = e.target.closest('[data-p]');
    if (!b) return;
    if (jam) { const same = b.textContent === '■'; stopJam(); if (same) return; }
    const d = diatonic(key, minor);
    const p = PROGRESSIONS.filter((x) => !!x.minor === minor)[+b.dataset.p];
    const chords = p.degs.map((g) => (p.majorV && g === 4 ? d[4].name.replace(/m$/, '') : d[g].name).replace('dim', 'm7b5'));
    jam = createJam({ tempo: +$('cTempo').value, style: 'rock', prog: chords.map((chord) => ({ chord, bars: 1 })),
      onBar: (i) => {
        body.querySelectorAll('.prog-row')[+b.dataset.p]?.querySelectorAll('.muted').forEach((m) => (m.innerHTML = chords.map((c, k) => (k === i ? `<b style="color:var(--accent)">${c}</b>` : c)).join(' – ')));
        drawCircle(chords[i]);
      } });
    jam.start();
    b.textContent = '■';
  };
  $('cTempo').oninput = (e) => { $('cTempoV').textContent = e.target.value; jam?.setTempo(+e.target.value); };
  drawCircle(); drawKey();
  return () => stopJam();
}

// ---------- Пентатоника: 5 позиций и упражнения ----------
export function pentaTab(body) {
  let key = 'A', minor = true, posN = 1, pattern = 'updown', tempo = 80, inst = 'guitar', timer = null, idx = 0, seq = [];
  body.innerHTML = `
    <div class="card grid">
      <div class="muted small">Тональность</div>${keyChips('pKey', key)}
      <div class="row">
        <div class="tabs" id="pMode"><button data-m="minor" class="on">Минорная</button><button data-m="major">Мажорная</button></div>
        <select id="pInst" style="width:auto"><option value="guitar">Гитара</option><option value="bass">Бас</option></select>
      </div>
      <div class="chips" id="pPos">${[1, 2, 3, 4, 5].map((n) => `<button class="chip ${n === 1 ? 'on' : ''}" data-n="${n}">Позиция ${n}</button>`).join('')}<button class="chip" data-n="0">Все</button></div>
    </div>
    <div class="card grid">
      <div class="row"><h2 id="pTitle"></h2></div>
      <div class="fb-wrap" id="pFb"></div>
      <label class="field">Упражнение
        <select id="pPat">${Object.entries(PATTERNS).map(([k, p]) => `<option value="${k}">${p.name}</option>`).join('')}</select></label>
      <div class="row jam-tempo">
        <span class="muted small">Темп</span>
        <button class="btn small" id="pMinus">−</button><b id="pTempo" class="tnum">80</b><button class="btn small" id="pPlus">+</button><span class="muted small">BPM</span>
        <span class="spacer"></span>
        <button class="btn primary" id="pPlay" style="min-width:120px;min-height:48px">▶ Играть</button>
      </div>
      <p class="muted small" id="pHint">Оранжевые — тоника. Включите упражнение: приложение играет ноты позиции по очереди под щелчок метронома, а вы повторяете. Когда чисто — добавьте 5 BPM.</p>
    </div>
    <div class="card grid">
      <h3>План на 10 минут</h3>
      <ol class="muted small" style="margin:0;padding-left:18px;line-height:1.6">
        <li>Позиция 1 вверх-вниз на 70 BPM восьмыми — 2 минуты.</li>
        <li>То же «тройками» и «четвёрками» — по 2 минуты.</li>
        <li>Позиция 2, затем соедините 1 и 2: играйте вверх в 1-й, вниз во 2-й.</li>
        <li>Джем: «Джем → Блюз» в той же тональности, импровизируйте только нотами позиции.</li>
      </ol>
    </div>`;
  const $ = (id) => body.querySelector('#' + id);
  const tuning = () => (inst === 'bass' ? TUNINGS.bass.strings : TUNINGS.guitar.strings);
  function positions() { return pentaPositions(KEYS.indexOf(key), { minor, tuning: tuning() }); }
  function draw(active = -1) {
    const ps = positions();
    const marks = [];
    ps.forEach((p) => {
      const on = posN === 0 || p.n === posN;
      p.notes.forEach((n, k) => {
        if (!on && posN !== 0) return marks.push({ s: n.s, f: n.f, r: 8, color: '#3a322b' });
        const isActive = active >= 0 && seq[active] === n;
        marks.push({ s: n.s, f: n.f, r: isActive ? 15 : 11, color: isActive ? '#7bd88f' : n.root ? '#e8590c' : '#ffb547', label: isActive ? noteName(n.midi) : posN === 0 ? '' : noteName(n.midi) });
      });
    });
    // серые ноты других позиций — снизу, выбранная позиция — поверх (иначе подписи закрываются)
    marks.sort((a, b) => (a.color === '#3a322b' ? 0 : 1) - (b.color === '#3a322b' ? 0 : 1));
    const maxF = Math.min(17, Math.max(...ps.flatMap((p) => p.notes.map((n) => n.f))) + 1);
    const act = active >= 0 ? [seq[active].s] : [];
    const p = ps.find((x) => x.n === posN);
    // выбранная позиция — крупным планом (только её лады), «Все» — весь гриф с прокруткой
    $('pFb').classList.toggle('wide-fb', !p);
    $('pFb').innerHTML = p
      ? fretboardSVG({ tuning: tuning(), startFret: Math.max(0, p.from - 1), frets: p.to + 1, marks, activeStrings: act, activeColor: '#7bd88f' })
      : fretboardSVG({ tuning: tuning(), frets: Math.max(12, maxF), marks, activeStrings: act, activeColor: '#7bd88f' });
    $('pTitle').textContent = `${key} ${minor ? 'минорная' : 'мажорная'} пентатоника${p ? ` · позиция ${p.n} (лады ${p.from}–${p.to})` : ' · все позиции'}`;
  }
  function stop() { clearInterval(timer); timer = null; $('pPlay').textContent = '▶ Играть'; draw(); }
  function play() {
    if (timer) return stop();
    const ps = positions();
    const p = ps.find((x) => x.n === (posN || 1));
    seq = PATTERNS[pattern].make(p.notes);
    idx = 0;
    audio();
    const stepMs = () => 60000 / tempo / 2; // восьмые
    const step = () => {
      const n = seq[idx % seq.length];
      if (idx % 2 === 0) click(0, idx % 8 === 0, 0.25);
      pluck(n.midi, 0, { dur: 0.5, gain: 0.25, type: inst === 'bass' ? 'sine' : 'triangle' });
      draw(idx % seq.length);
      idx++;
    };
    step();
    timer = setInterval(step, stepMs());
    $('pPlay').textContent = '■ Стоп';
  }
  onChips($('pKey'), 'k', (k) => { key = k; stop(); });
  $('pMode').onclick = (e) => { if (!e.target.dataset.m) return; minor = e.target.dataset.m === 'minor'; $('pMode').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === e.target)); stop(); };
  onChips($('pPos'), 'n', (n) => { posN = +n; stop(); });
  $('pInst').onchange = (e) => { inst = e.target.value; stop(); };
  $('pPat').onchange = (e) => { pattern = e.target.value; if (timer) { stop(); play(); } };
  const setT = (v) => { tempo = Math.max(40, Math.min(200, v)); $('pTempo').textContent = tempo; if (timer) { stop(); play(); } };
  $('pMinus').onclick = () => setT(tempo - 5);
  $('pPlus').onclick = () => setT(tempo + 5);
  $('pPlay').onclick = play;
  draw();
  return () => clearInterval(timer);
}

// ---------- Джем: блюз, джаз, рок ----------
const JAMS = {
  blues: { name: 'Блюз — 12 тактов, шаффл', style: 'shuffle', tempo: 84, prog: (k) => blues12(k), scale: 'blues',
    tips: ['Сыграйте только тоники аккордов на сильную долю — почувствуйте форму 12 тактов.', 'Импровизируйте минорной пентатоникой (позиция 1): короткие фразы по 2 такта, потом 2 такта пауза — «вопрос-ответ».', 'Добавьте «блюзовую ноту» (♭5, голубая) как проходящую.', 'На смене аккорда попадайте в его терцию (зелёные ноты на грифе).'] },
  bluesq: { name: 'Блюз — быстрая смена (quick change)', style: 'shuffle', tempo: 96, prog: (k) => blues12(k, true), scale: 'blues',
    tips: ['Во 2-м такте уже IV ступень — следите за подсказкой «Дальше».', 'Цельтесь в b7 каждого аккорда — это и есть звучание блюза.'] },
  jazz: { name: 'Джаз — ii–V–I, свинг', style: 'swing', tempo: 120, prog: (k) => twoFiveOne(k), scale: 'chord',
    tips: ['Играйте арпеджио каждого аккорда (зелёные ноты) четвертями.', 'Направляющие тоны: только терции и септимы — они плавно ведут к следующему аккорду.', 'Свинг: вторая восьмая короче и чуть позже — «ду-ба, ду-ба».'] },
  jazzm: { name: 'Джаз — минорный ii–V–i', style: 'swing', tempo: 110, prog: (k) => twoFiveOne(k, true), scale: 'chord',
    tips: ['Полууменьшённый ii (m7b5) — ищите ♭5 на грифе.', 'На V7 в миноре хорошо звучит нота ♭9.'] },
  rock: { name: 'Рок-джем — I–IV–V–IV', style: 'rock', tempo: 110, prog: (k) => [k + '5', null, null, null].map((_, i) => ({ chord: [k + '5', tr(k, 5) + '5', tr(k, 7) + '5', tr(k, 5) + '5'][i], bars: 1 })), scale: 'minorPent',
    tips: ['Пауэр-аккорды с глушением ладонью (palm mute) восьмыми.', 'Соло — минорная пентатоника тоники, бенды на 3-й струне.'] },
  funk: { name: 'Фанк — один аккорд E9/Am7', style: 'funk', tempo: 100, prog: (k) => [{ chord: k + '9', bars: 2 }], scale: 'dorian',
    tips: ['Ритм-гитара: короткие «чопы» шестнадцатыми с приглушёнными ударами.', 'Соло — дорийский лад (зелёные/оранжевые ноты).'] },
};
function tr(k, st) { return KEYS[(KEYS.indexOf(k) + st) % 12]; }
const SCALE_STEPS = { blues: [0, 3, 5, 6, 7, 10], minorPent: [0, 3, 5, 7, 10], dorian: [0, 2, 3, 5, 7, 9, 10] };

export function jamTab(body) {
  let jamId = 'blues', key = 'A', tempo = JAMS.blues.tempo, inst = 'guitar', jam = null, curChord = null;
  body.innerHTML = `
    <div class="card jam-now">
      <div class="jam-head">
        <div class="jam-chord">
          <div class="chord-now" id="jChord">—</div>
          <div><div class="bar-of" id="jBar">Такт — из —</div><div class="chord-next">Дальше: <b id="jNext">—</b></div></div>
        </div>
        <button class="btn primary jam-play" id="jPlay">▶</button>
      </div>
      <div class="beat-circles" id="jBeats">${[1, 2, 3, 4].map((n) => `<i>${n}</i>`).join('')}</div>
      <div class="chord-strip" id="jStrip"></div>
    </div>
    <div class="card grid">
      <label class="field">Стиль
        <select id="jStyle">${Object.entries(JAMS).map(([k, j]) => `<option value="${k}" ${k === jamId ? 'selected' : ''}>${j.name}</option>`).join('')}</select>
      </label>
      <div class="muted small">Тональность</div>${keyChips('jKey', key)}
      <div class="row jam-tempo">
        <span class="muted small">Темп</span>
        <button class="btn small" id="jMinus">−</button><b class="tnum" id="jTempo">${tempo}</b><button class="btn small" id="jPlus">+</button>
        <span class="muted small">BPM</span>
      </div>
    </div>
    <div class="card grid">
      <div class="row"><h3>Что играть сейчас</h3><span class="spacer"></span>
        <select id="jInst" style="width:auto"><option value="guitar">Гитара</option><option value="bass">Бас</option></select></div>
      <div class="fb-wrap jam-fb" id="jFb"></div>
      <div class="jam-legend small"><span><i style="background:#e8590c"></i>тоника</span><span><i style="background:#7bd88f"></i>ноты аккорда</span><span><i style="background:#6f6458"></i>гамма</span><span id="jBlueLeg"><i style="background:#b48cff"></i>блюзовая нота</span></div>
    </div>
    <div class="card grid"><h3>Упражнения</h3><ol class="muted small" id="jTips" style="margin:0;padding-left:18px;line-height:1.6"></ol></div>`;
  const $ = (id) => body.querySelector('#' + id);
  const prog = () => JAMS[jamId].prog(key);
  function drawFb(chordName) {
    const t = inst === 'bass' ? TUNINGS.bass.strings : TUNINGS.guitar.strings;
    const kRoot = KEYS.indexOf(key);
    const j = JAMS[jamId];
    const c = chordName ? parseChord(chordName) : null;
    const chordPcs = new Set(c ? c.iv.map((i) => (c.root + i) % 12) : []);
    const pcs = j.scale === 'chord' ? chordPcs : new Set(SCALE_STEPS[j.scale].map((s) => (kRoot + s) % 12));
    const rootPc = j.scale === 'chord' && c ? c.root : kRoot;
    const names = j.scale === 'chord' && c ? chordToneNameMap(chordName.match(/^[A-G][#b]?/)[0], c.iv) : chordToneNameMap(key, SCALE_STEPS[j.scale]);
    const marks = toneMarks(pcs, rootPc, t, 15, chordPcs, '#7bd88f', names);
    // «блюзовая нота» — фиолетовая
    if (j.scale === 'blues') marks.forEach((m) => { const pc = (t[m.s - 1] + m.f) % 12; if (pc === (kRoot + 6) % 12) m.color = '#b48cff'; });
    $('jFb').innerHTML = fretboardSVG({ tuning: t, frets: 15, marks });
    $('jBlueLeg').hidden = j.scale !== 'blues';
  }
  function drawStrip(active = -1) {
    const bars = prog().flatMap((p) => Array(p.bars).fill(p.chord));
    $('jStrip').innerHTML = bars.map((b, i) => `<button class="${i === active ? 'on' : i < active ? 'past' : ''}">${b}</button>`).join('');
    $('jTips').innerHTML = JAMS[jamId].tips.map((t) => `<li>${esc(t)}</li>`).join('');
  }
  function reset() {
    stop();
    const p = prog();
    curChord = p[0].chord;
    $('jChord').textContent = curChord;
    $('jNext').textContent = p[1]?.chord || p[0].chord;
    $('jBar').innerHTML = `Такт — из ${p.reduce((a, x) => a + x.bars, 0)}`;
    drawFb(curChord);
    drawStrip();
  }
  function stop() { jam?.stop(); jam = null; $('jPlay').textContent = '▶'; $('jPlay').classList.remove('on'); }
  function start() {
    if (jam) return stop();
    jam = createJam({ tempo, style: JAMS[jamId].style, prog: prog(),
      onBar: (i, ch, next) => {
        $('jChord').textContent = ch;
        $('jNext').textContent = next;
        $('jBar').innerHTML = `Такт <b>${i + 1}</b> из ${jam?.bars.length || ''}`;
        if (ch !== curChord) { curChord = ch; drawFb(ch); }
        drawStrip(i);
      },
      onBeat: (b) => body.querySelectorAll('#jBeats i').forEach((x, k) => { x.classList.toggle('on', k === b); x.classList.toggle('past', k < b); }) });
    jam.start();
    $('jPlay').textContent = '■';
    $('jPlay').classList.add('on');
  }
  $('jStyle').onchange = (e) => { jamId = e.target.value; tempo = JAMS[jamId].tempo; $('jTempo').textContent = tempo; reset(); };
  onChips($('jKey'), 'k', (k) => { key = k; reset(); });
  const setT = (v) => { tempo = Math.max(50, Math.min(200, v)); $('jTempo').textContent = tempo; jam?.setTempo(tempo); };
  $('jMinus').onclick = () => setT(tempo - 5);
  $('jPlus').onclick = () => setT(tempo + 5);
  $('jInst').onchange = (e) => { inst = e.target.value; drawFb(curChord); };
  $('jPlay').onclick = start;
  reset();
  return () => stop();
}

// ---------- Соло ----------
// Как риффы, но про соло: открываем песню сразу на соло — нужная гитара, повтор по тактам соло, 60%.
export function solosTab(body) {
  body.innerHTML = `<div class="card"><p class="muted">Загружаю соло…</p></div>`;
  (async () => {
    const all = await loadCatalog();
    const solos = all.filter((s) => s.category === 'solo');
    const locked = solos.some((r) => r.encrypted) && !(await isUnlocked());
    if (!body.isConnected) return;
    if (!solos.length || locked) {
      body.innerHTML = `<div class="card grid"><h2>🔒 Соло закрыты ключом группы</h2><p class="muted">Откройте ссылку-приглашение из чата группы (раздел «Песни»), и здесь появятся соло с настоящими табами.</p><a class="btn primary" href="#/songs">К песням</a></div>`;
      return;
    }
    body.innerHTML = `
      <div class="card grid">
        <p class="muted small">Настоящие табы из Songsterr. «Учить соло» открывает песню сразу на соло: нужная гитара, повтор по тактам соло и 60% скорости.
        Длинное соло удобно разбить: в панели повтора — «4 такта» или «2 такта» и ◀ ▶. «Разгон» сам поднимет темп до 100%.</p>
      </div>
      <div class="song-list">${solos.map((r) => `
        <div class="card song-card">
          <div><div class="title">${esc(r.title)}</div><div class="muted">${esc(r.artist)}</div></div>
          <div class="muted small">${esc(r.riff?.note || '')} · такты ${r.riff?.from}–${r.riff?.to}</div>
          <div class="row"><a class="btn primary" href="#/song/${encodeURIComponent(r.id)}/riff">🌹 Учить соло</a><a class="btn small" href="#/song/${encodeURIComponent(r.id)}">Вся песня</a></div>
        </div>`).join('')}</div>`;
  })();
}

// ---------- Риффы ----------
export function riffsTab(body) {
  body.innerHTML = `<div class="card"><p class="muted">Загружаю риффы…</p></div>`;
  (async () => {
    const all = await loadCatalog();
    const riffs = all.filter((s) => s.category === 'riff');
    const locked = riffs.some((r) => r.encrypted) && !(await isUnlocked());
    if (!body.isConnected) return;
    if (!riffs.length || locked) {
      body.innerHTML = `<div class="card grid"><h2>🔒 Риффы закрыты ключом группы</h2><p class="muted">Откройте ссылку-приглашение из чата группы (раздел «Песни»), и здесь появятся знаменитые риффы с настоящими табами.</p><a class="btn primary" href="#/songs">К песням</a></div>`;
      return;
    }
    body.innerHTML = `
      <div class="card grid">
        <p class="muted small">Настоящие табы из Songsterr. «Учить рифф» открывает песню сразу на риффе: нужная гитара, петля по тактам риффа и 60% скорости. Дальше — «Учить медленно» или «Разгон» до 100%.</p>
      </div>
      <div class="song-list">${riffs.map((r) => `
        <div class="card song-card">
          <div><div class="title">${esc(r.title)}</div><div class="muted">${esc(r.artist)}</div></div>
          <div class="muted small">${esc(r.riff?.note || '')} · такты ${r.riff?.from}–${r.riff?.to}</div>
          <div class="row"><a class="btn primary" href="#/song/${encodeURIComponent(r.id)}/riff">🎸 Учить рифф</a><a class="btn small" href="#/song/${encodeURIComponent(r.id)}">Вся песня</a></div>
        </div>`).join('')}</div>`;
  })();
}
