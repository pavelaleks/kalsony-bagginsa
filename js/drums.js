// Барабаны: редактор грувов (16 шагов), метроном с «пропусками», счёт вслух, разгон темпа.
import { getState, save, addMinutes, toast } from './store.js';
import { audio, drum } from './music.js';

const ROWS = [
  { id: 'crash', name: 'Крэш', short: 'Крэш' },
  { id: 'ride', name: 'Райд', short: 'Райд' },
  { id: 'hho', name: 'Хэт откр.', short: 'Хэт о' },
  { id: 'hh', name: 'Хай-хэт', short: 'Хэт' },
  { id: 'tom1', name: 'Том', short: 'Том' },
  { id: 'floor', name: 'Напольный', short: 'Напол' },
  { id: 'snare', name: 'Малый', short: 'Малый' },
  { id: 'kick', name: 'Бочка', short: 'Бочка' },
];
const g = (o) => Object.fromEntries(ROWS.map((r) => [r.id, (o[r.id] || '................').split('').map((c) => (c === 'x' ? 1 : c === 'X' ? 2 : 0))]));
const GROOVES = [
  { name: 'Рок 8-ми (база)', tempo: 90, p: g({ hh: 'x.x.x.x.x.x.x.x.', snare: '....x.......x...', kick: 'x.......x.x.....' }) },
  { name: 'Zombie-грув', tempo: 84, p: g({ hh: 'x.x.x.x.x.x.x.x.', snare: '....X.......X...', kick: 'x.....x.x.x.....' }) },
  { name: 'Пост-панк (Кино)', tempo: 100, p: g({ hh: 'x.x.x.x.x.x.x.x.', snare: '....x.......x...', kick: 'x...x...x...x...' }) },
  { name: 'Халф-тайм', tempo: 80, p: g({ hh: 'x.x.x.x.x.x.x.x.', snare: '........X.......', kick: 'x.....x.....x...' }) },
  { name: 'Диско', tempo: 110, p: g({ hh: 'x.x.x.x.x.x.x.x.', hho: '..x...x...x...x.', snare: '....x.......x...', kick: 'x...x...x...x...' }) },
  { name: 'Сбивка 16-ми', tempo: 80, p: g({ crash: '', snare: 'xxxx....xx..x...', tom1: '....xxxx........', floor: '..........xx.xxx', kick: 'x...............' }) },
  { name: 'Пустой', tempo: 90, p: g({}) },
];
const COUNT = ['1', 'е', 'и', 'а', '2', 'е', 'и', 'а', '3', 'е', 'и', 'а', '4', 'е', 'и', 'а'];

export function renderDrums(view) {
  const st = getState();
  let pattern = structuredClone(GROOVES[0].p);
  let grooveName = GROOVES[0].name;
  let tempo = GROOVES[0].tempo;
  let playing = false, step = 0, nextTime = 0, timer = null, bar = 0;
  let gap = { on: false, play: 2, mute: 2 };
  let ladder = { on: false, every: 4, inc: 5, target: 140 };
  let clickOn = true, grooveOn = true;
  let startedAt = 0;

  view.innerHTML = `
    <div class="page-head learn-head">
      <a class="btn ghost small back" href="#/learn" aria-label="Назад к учёбе">←</a>
      <div style="min-width:0"><h1>Барабаны и метроном</h1><p class="muted">Грув-тренажёр: выберите или соберите ритм, включите «пропуски», чтобы проверить чувство темпа.</p></div>
    </div>
    <div class="card grid">
      <div class="chips scroll" id="grooves">${GROOVES.map((x, i) => `<button class="chip ${i === 0 ? 'on' : ''}" data-i="${i}">${x.name}</button>`).join('')}</div>
      <div class="seq" id="seq"></div>
      <p class="muted small">Тап по клетке — удар, ещё тап — акцент, ещё — убрать. Счёт: «раз-е-и-а, два-е-и-а…»</p>
    </div>
    <div class="card grid drum-bar">
      <div class="drum-bar-row">
        <button class="btn primary drum-play" id="play" aria-label="Старт / стоп">▶</button>
        <div class="drum-tempo">
          <button class="btn" id="tMinus" aria-label="Медленнее">−</button>
          <div class="drum-bpm"><b id="bpm">${tempo}</b><small>BPM</small></div>
          <button class="btn" id="tPlus" aria-label="Быстрее">+</button>
        </div>
        <button class="btn" id="tap">Тап</button>
      </div>
      <div class="beat-lights" id="lights">${[0, 1, 2, 3].map((i) => `<i class="${i === 0 ? 'first' : ''}"></i>`).join('')}</div>
      <div class="row drum-opts">
        <input type="range" id="tempo" min="40" max="220" value="${tempo}" aria-label="Темп"/>
        <button class="btn small on" id="clickBtn">Метроном</button>
        <button class="btn small on" id="grooveBtn">Грув</button>
      </div>
    </div>
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr))">
      <div class="card grid">
        <h3>Пропуски (gap click)</h3>
        <p class="muted small">Метроном играет N тактов, затем молчит M тактов. Вы продолжаете играть — когда клик вернётся, сразу слышно, ускорились вы или замедлились.</p>
        <div class="row">
          <button class="btn small" id="gapBtn">Выкл</button>
          играть <select id="gapPlay" style="width:auto"><option>1</option><option selected>2</option><option>4</option></select>
          молчать <select id="gapMute" style="width:auto"><option>1</option><option selected>2</option><option>4</option></select>
        </div>
      </div>
      <div class="card grid">
        <h3>Лестница темпа</h3>
        <p class="muted small">Каждые 4 такта темп растёт на 5 BPM до цели. Так вы находите свой предел и спокойно его сдвигаете.</p>
        <div class="row">
          <button class="btn small" id="ladBtn">Выкл</button>
          цель <input type="number" id="ladTarget" value="140" style="width:90px"/> BPM
        </div>
        <div class="muted small" id="best"></div>
      </div>
    </div>`;
  const $ = (id) => view.querySelector('#' + id);

  function drawSeq() {
    $('seq').innerHTML = `<div class="count-row"><span></span>${COUNT.map((c, i) => `<span data-c="${i}">${c}</span>`).join('')}</div>` +
      ROWS.map((r) => `<div class="seq-row"><span class="lbl"><span class="lbl-full">${r.name}</span><span class="lbl-short">${r.short}</span></span>${pattern[r.id].map((v, i) => `<button class="seq-cell ${i % 4 === 0 ? 'beat' : ''} ${v === 1 ? 'on' : v === 2 ? 'accent' : ''}" data-r="${r.id}" data-i="${i}" aria-label="${r.name} ${COUNT[i]}"></button>`).join('')}</div>`).join('');
  }
  drawSeq();
  const updBest = () => ($('best').textContent = `Ваш рекорд на «${grooveName}»: ${st.drums.bestTempo[grooveName] || '—'} BPM`);
  updBest();
  $('seq').onclick = (e) => {
    const c = e.target.closest('.seq-cell');
    if (!c) return;
    const arr = pattern[c.dataset.r];
    arr[c.dataset.i] = (arr[c.dataset.i] + 1) % 3;
    if (arr[c.dataset.i]) drum(c.dataset.r, undefined, arr[c.dataset.i] === 2 ? 1 : 0.7);
    drawSeq();
  };
  $('grooves').onclick = (e) => {
    const c = e.target.closest('.chip');
    if (!c) return;
    const gr = GROOVES[+c.dataset.i];
    pattern = structuredClone(gr.p);
    grooveName = gr.name;
    setTempo(gr.tempo);
    $('grooves').querySelectorAll('.chip').forEach((x) => x.classList.toggle('on', x === c));
    drawSeq();
    updBest();
  };
  function setTempo(t) {
    tempo = Math.max(40, Math.min(220, Math.round(t)));
    $('tempo').value = tempo;
    $('bpm').textContent = tempo;
  }
  $('tempo').oninput = (e) => setTempo(+e.target.value);
  $('tMinus').onclick = () => setTempo(tempo - 5);
  $('tPlus').onclick = () => setTempo(tempo + 5);
  let taps = [];
  $('tap').onclick = () => {
    const now = performance.now();
    // новая серия, если пауза между нажатиями больше 3 с; темп считаем по последним 6 нажатиям
    if (taps.length && now - taps[taps.length - 1] > 3000) taps = [];
    taps.push(now);
    taps = taps.slice(-6);
    if (taps.length >= 3) {
      const d = (taps[taps.length - 1] - taps[0]) / (taps.length - 1);
      setTempo(60000 / d);
    }
  };
  $('clickBtn').onclick = (e) => { clickOn = !clickOn; e.target.classList.toggle('on', clickOn); };
  $('grooveBtn').onclick = (e) => { grooveOn = !grooveOn; e.target.classList.toggle('on', grooveOn); };
  $('gapBtn').onclick = (e) => { gap.on = !gap.on; e.target.textContent = gap.on ? 'Вкл' : 'Выкл'; e.target.classList.toggle('on', gap.on); };
  $('gapPlay').onchange = (e) => (gap.play = +e.target.value);
  $('gapMute').onchange = (e) => (gap.mute = +e.target.value);
  $('ladBtn').onclick = (e) => { ladder.on = !ladder.on; e.target.textContent = ladder.on ? 'Вкл' : 'Выкл'; e.target.classList.toggle('on', ladder.on); };
  $('ladTarget').onchange = (e) => (ladder.target = +e.target.value);

  // планировщик (точный тайминг через WebAudio)
  const visQueue = [];
  function schedule() {
    const a = audio();
    while (nextTime < a.currentTime + 0.12) {
      const silent = gap.on && bar % (gap.play + gap.mute) >= gap.play;
      if (!silent) {
        if (clickOn && step % 4 === 0) {
          const o = a.createOscillator(), gg = a.createGain();
          o.frequency.value = step === 0 ? 1700 : 1100;
          gg.gain.setValueAtTime(0.35, nextTime); gg.gain.exponentialRampToValueAtTime(0.0001, nextTime + 0.04);
          o.connect(gg); gg.connect(a.destination); o.start(nextTime); o.stop(nextTime + 0.05);
        }
        if (grooveOn) for (const r of ROWS) if (pattern[r.id][step]) drum(r.id, nextTime, pattern[r.id][step] === 2 ? 1 : 0.65);
      }
      visQueue.push({ t: nextTime, step, silent });
      nextTime += 60 / tempo / 4;
      step = (step + 1) % 16;
      if (step === 0) {
        bar++;
        if (ladder.on && bar % ladder.every === 0 && tempo < ladder.target) {
          setTempo(tempo + ladder.inc);
          if (tempo > (st.drums.bestTempo[grooveName] || 0)) { st.drums.bestTempo[grooveName] = tempo; save(); updBest(); }
        }
      }
    }
  }
  let raf = 0;
  function vis() {
    const a = audio();
    while (visQueue.length && visQueue[0].t <= a.currentTime) {
      const v = visQueue.shift();
      view.querySelectorAll('.seq-cell.now, .count-row span.now').forEach((x) => x.classList.remove('now'));
      view.querySelectorAll(`.seq-cell[data-i="${v.step}"], .count-row span[data-c="${v.step}"]`).forEach((x) => x.classList.add('now'));
      if (v.step % 4 === 0) {
        const lights = $('lights');
        lights.classList.toggle('muted', v.silent);
        [...lights.children].forEach((x, i) => x.classList.toggle('on', i === v.step / 4));
      }
    }
    if (playing) raf = requestAnimationFrame(vis);
  }
  function start() {
    const a = audio();
    playing = true; step = 0; bar = 0;
    nextTime = a.currentTime + 0.1;
    startedAt = Date.now();
    timer = setInterval(schedule, 25);
    schedule();
    raf = requestAnimationFrame(vis);
    $('play').textContent = '■';
    $('play').classList.add('on');
  }
  function stop() {
    playing = false;
    clearInterval(timer);
    cancelAnimationFrame(raf);
    visQueue.length = 0;
    $('play').textContent = '▶';
    $('play').classList.remove('on');
    const min = (Date.now() - startedAt) / 60000;
    if (min > 0.2) {
      addMinutes(min);
      st.drums.minutes = (st.drums.minutes || 0) + min;
      save();
      toast(`+${Math.round(min * 10) / 10} мин практики`);
    }
  }
  $('play').onclick = () => (playing ? stop() : start());
  const onKey = (e) => {
    if (e.code === 'Space' && document.activeElement?.tagName !== 'INPUT') { e.preventDefault(); playing ? stop() : start(); }
  };
  document.addEventListener('keydown', onKey);
  return () => { if (playing) stop(); document.removeEventListener('keydown', onKey); };
}
