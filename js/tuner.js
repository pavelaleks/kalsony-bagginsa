// Тюнер для гитары и баса: микрофон → определение высоты (автокорреляция) → нота и отклонение в центах.
import { audio, pluck, noteName, NOTE_RU, micMode, micErrorText } from './music.js';
import { esc } from './store.js';

// строй: от толстой струны к тонкой (как струны видны на гитаре сверху вниз в руках)
const PRESETS = {
  guitar: { name: 'Гитара — стандарт (E A D G B E)', strings: [40, 45, 50, 55, 59, 64] },
  dropd: { name: 'Гитара — Drop D (D A D G B E)', strings: [38, 45, 50, 55, 59, 64] },
  half: { name: 'Гитара — на полтона ниже (Eb)', strings: [39, 44, 49, 54, 58, 63] },
  dstd: { name: 'Гитара — на тон ниже (D)', strings: [38, 43, 48, 53, 57, 62] },
  bass: { name: 'Бас — стандарт (E A D G)', strings: [28, 33, 38, 43] },
  bass5: { name: 'Бас 5 струн (B E A D G)', strings: [23, 28, 33, 38, 43] },
  bassd: { name: 'Бас — Drop D (D A D G)', strings: [26, 33, 38, 43] },
};
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const ftom = (f) => 69 + 12 * Math.log2(f / 440);

// Автокорреляция с параболической интерполяцией — устойчиво для низких струн баса (от ~30 Гц)
function detectPitch(buf, sr) {
  const n = buf.length;
  let rms = 0;
  for (let i = 0; i < n; i++) rms += buf[i] * buf[i];
  rms = Math.sqrt(rms / n);
  if (rms < 0.008) return { f: 0, rms };
  const minLag = Math.floor(sr / 1400), maxLag = Math.min(Math.floor(sr / 28), n >> 1);
  let best = -1, bestC = 0;
  const c = new Float32Array(maxLag + 2);
  for (let lag = minLag; lag <= maxLag + 1; lag++) {
    let s = 0;
    for (let i = 0; i < n - lag; i++) s += buf[i] * buf[i + lag];
    c[lag] = s / (n - lag);
  }
  // первый уверенный пик (чтобы не прыгать на октаву ниже)
  let max = 0;
  for (let lag = minLag; lag <= maxLag; lag++) max = Math.max(max, c[lag]);
  for (let lag = minLag + 1; lag <= maxLag; lag++) {
    if (c[lag] > c[lag - 1] && c[lag] >= c[lag + 1] && c[lag] > 0.85 * max) { best = lag; bestC = c[lag]; break; }
  }
  if (best < 0 || bestC <= 0) return { f: 0, rms };
  const a = c[best - 1], b = c[best], d = c[best + 1];
  const shift = (a - d) / (2 * (a - 2 * b + d)) || 0;
  return { f: sr / (best + shift), rms };
}

export function renderTuner(view) {
  let preset = localStorage.getItem('kb-tuner') || 'guitar';
  let stream = null, src = null, an = null, raf = 0, wake = null, refString = -1;
  const hist = [];
  view.innerHTML = `
    <div class="page-head">
      <div><h1>Тюнер</h1><p class="muted">Поднесите телефон к гитаре или комбику и дёргайте по одной струне.</p></div>
    </div>
    <div class="card grid tuner">
      <select id="tPreset">${Object.entries(PRESETS).map(([k, p]) => `<option value="${k}" ${k === preset ? 'selected' : ''}>${p.name}</option>`).join('')}</select>
      <div class="tuner-note"><b id="tNote">—</b><span id="tOct" class="muted"></span></div>
      <div class="tuner-meter" id="tMeter">
        <div class="tuner-scale">${[-50, -25, 0, 25, 50].map((c) => `<span style="left:${50 + c}%">${c > 0 ? '+' + c : c}</span>`).join('')}</div>
        <div class="tuner-zone"></div>
        <div class="tuner-needle" id="tNeedle"></div>
      </div>
      <div class="tuner-hint" id="tHint">Нажмите «Включить микрофон»</div>
      <div class="tuner-level" title="Громкость с микрофона"><i id="tLevel"></i></div>
      <div class="tuner-strings" id="tStrings"></div>
      <div class="row" style="justify-content:center">
        <button class="btn primary" id="tStart" style="min-width:220px;min-height:52px">🎤 Включить микрофон</button>
      </div>
      <p class="muted small">Кнопки струн играют эталонный звук — можно строиться на слух. Зелёный — строй точный (±5 центов).</p>
    </div>`;
  const $ = (id) => view.querySelector('#' + id);

  function drawStrings(active = -1) {
    const s = PRESETS[preset].strings;
    $('tStrings').innerHTML = s.map((m, i) => `<button class="btn tuner-string ${i === active ? 'on' : ''}" data-i="${i}"><b>${noteName(m)}</b><small>${s.length - i}-я</small></button>`).join('');
  }
  drawStrings();
  $('tStrings').onclick = (e) => {
    const b = e.target.closest('[data-i]');
    if (!b) return;
    const m = PRESETS[preset].strings[+b.dataset.i];
    refString = +b.dataset.i;
    pluck(m, 0, { dur: 2.5, gain: 0.35, type: 'triangle' });
    drawStrings(refString);
  };
  $('tPreset').onchange = (e) => {
    preset = e.target.value;
    localStorage.setItem('kb-tuner', preset);
    drawStrings();
  };

  async function start() {
    // звук запускаем прямо в нажатии (iPhone иначе не даст), режим — «запись»
    const a = audio();
    micMode(true);
    $('tHint').textContent = 'Запрашиваю доступ к микрофону…';
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new TypeError('no mediaDevices');
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch (err) {
      micMode(false);
      $('tHint').textContent = micErrorText(err);
      return;
    }
    try { await a.resume(); } catch {}
    src = a.createMediaStreamSource(stream);
    an = a.createAnalyser();
    an.fftSize = 8192; // хватает для низкой «си» на 5-струнном басе
    src.connect(an);
    $('tStart').textContent = '■ Выключить';
    $('tHint').textContent = 'Слушаю… дёрните струну';
    try { wake = await navigator.wakeLock?.request('screen'); } catch {}
    loop();
  }
  function stop() {
    cancelAnimationFrame(raf);
    stream?.getTracks().forEach((t) => t.stop());
    try { src?.disconnect(); } catch {}
    stream = src = an = null;
    micMode(false);
    try { wake?.release(); } catch {}
    wake = null;
    $('tStart').textContent = '🎤 Включить микрофон';
  }
  const buf = new Float32Array(8192);
  let lastShown = 0;
  function loop() {
    raf = requestAnimationFrame(loop);
    if (!an) return;
    an.getFloatTimeDomainData(buf);
    const { f, rms } = detectPitch(buf, audio().sampleRate);
    $('tLevel').style.width = `${Math.min(100, Math.round((rms || 0) * 600))}%`; // видно, что микрофон слышит
    const now = performance.now();
    if (!f) {
      if (now - lastShown > 1500) { $('tNeedle').style.opacity = 0.3; $('tHint').textContent = 'Слушаю… дёрните струну'; }
      return;
    }
    // сглаживание: медиана последних 5 значений
    hist.push(f);
    if (hist.length > 5) hist.shift();
    const fm = [...hist].sort((x, y) => x - y)[hist.length >> 1];
    const midiF = ftom(fm);
    const strings = PRESETS[preset].strings;
    // ближайшая струна текущего строя
    let si = 0;
    strings.forEach((m, i) => { if (Math.abs(m - midiF) < Math.abs(strings[si] - midiF)) si = i; });
    const near = Math.abs(strings[si] - midiF) < 2.5;
    const target = near ? strings[si] : Math.round(midiF);
    const cents = Math.max(-50, Math.min(50, Math.round((midiF - target) * 100)));
    lastShown = now;
    const nn = noteName(target);
    $('tNote').textContent = nn;
    $('tOct').textContent = `${NOTE_RU[nn]} · ${fm.toFixed(1)} Гц`;
    const needle = $('tNeedle');
    needle.style.opacity = 1;
    needle.style.left = `${50 + cents}%`;
    const ok = Math.abs(cents) <= 5;
    view.querySelector('.tuner').classList.toggle('in-tune', ok);
    $('tHint').innerHTML = ok ? '✓ Точно' : cents < 0 ? `Ниже на ${-cents} ¢ — подтяните ↑` : `Выше на ${cents} ¢ — ослабьте ↓`;
    if (near) drawStringsLight(si);
  }
  let lastActive = -2;
  function drawStringsLight(i) {
    if (i === lastActive) return;
    lastActive = i;
    view.querySelectorAll('.tuner-string').forEach((b, k) => b.classList.toggle('on', k === i));
  }
  $('tStart').onclick = () => (stream ? stop() : start());
  return () => stop();
}
export const tunerPresets = PRESETS;
export { esc as _esc, mtof };
