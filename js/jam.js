// Аккомпанемент для импровизации: барабаны + бас + аккорды в разных стилях (WebAudio, без сэмплов).
import { audio, drum, pluck } from './music.js';
import { parseChord } from './theory.js';

const SUB = 12; // делений на долю: позволяет и восьмые (0, 6), и триоли/шаффл (0, 4, 8)

// Барабанные партии на такт 4/4: [деление (0..47), барабан, громкость]
const DRUMS = {
  shuffle: [[0, 'kick', 1], [24, 'kick', 0.8], [12, 'snare', 0.9], [36, 'snare', 0.9],
    ...[0, 8, 12, 20, 24, 32, 36, 44].map((t) => [t, 'hh', t % 12 === 0 ? 0.55 : 0.35])],
  swing: [[0, 'ride', 0.5], [12, 'ride', 0.45], [20, 'ride', 0.35], [24, 'ride', 0.5], [36, 'ride', 0.45], [44, 'ride', 0.35],
    [12, 'hh', 0.3], [36, 'hh', 0.3], [0, 'kick', 0.25]],
  rock: [[0, 'kick', 1], [18, 'kick', 0.7], [24, 'kick', 1], [12, 'snare', 1], [36, 'snare', 1],
    ...[0, 6, 12, 18, 24, 30, 36, 42].map((t) => [t, 'hh', t % 12 === 0 ? 0.5 : 0.3])],
  funk: [[0, 'kick', 1], [9, 'kick', 0.6], [30, 'kick', 0.8], [12, 'snare', 1], [36, 'snare', 1], [42, 'snare', 0.25],
    ...Array.from({ length: 16 }, (_, i) => [i * 3, 'hh', i % 2 ? 0.25 : 0.45])],
};

// Бас: функция (аккорд, следующий аккорд, номер такта внутри аккорда) → [деление, полутон от тоники или абсолютный midi, длительность в долях]
function bassLine(style, c, next) {
  const r = 36 + ((c.root - 4 + 12) % 12) + 4; // тоника в районе E1..D#2
  const third = c.iv.includes(3) ? 3 : 4;
  const seventh = c.iv.includes(10) ? 10 : c.iv.includes(11) ? 11 : 10;
  if (style === 'shuffle') {
    // буги: 1-3-5-6-b7-6-5-3 шаффлом
    const seq = [0, third === 3 ? 3 : 4, 7, 9, 10, 9, 7, third === 3 ? 3 : 4];
    return seq.map((st, i) => [Math.floor(i / 2) * SUB + (i % 2 ? 8 : 0), r + st, 0.5]);
  }
  if (style === 'swing') {
    // шагающий бас: 1 – 3 – 5 – подход к следующей тонике на полтона
    const nr = next ? 36 + ((next.root - 4 + 12) % 12) + 4 : r;
    const approach = nr + (nr > r + 6 ? -1 : 1);
    return [[0, r, 1], [12, r + third, 1], [24, r + 7, 1], [36, approach > r + 12 ? approach - 12 : approach, 1]];
  }
  if (style === 'funk') return [[0, r, 0.4], [9, r + 12, 0.25], [18, r, 0.3], [30, r + 7, 0.3], [42, r + seventh - 12 + 12, 0.25]];
  return [0, 6, 12, 18, 24, 30, 36, 42].map((t) => [t, r, 0.45]); // рок: восьмые тоникой
}
// Аккорды: [деление, длительность в долях]
const COMP = {
  shuffle: [[8, 0.3], [20, 0.3], [32, 0.3], [44, 0.3]],
  swing: [[0, 0.6], [18, 0.4]], // «чарльстон»
  rock: [[0, 1.8], [24, 1.8]],
  funk: [[3, 0.15], [15, 0.15], [27, 0.15], [33, 0.15]],
};
function voicing(c) {
  // компактное звучание в средней октаве: тоника + 3 + 7 (или 5) + 9/5
  const base = 48 + ((c.root - 0 + 12) % 12);
  const notes = c.iv.map((i) => base + i).filter((m, i, a) => a.indexOf(m) === i);
  return notes.map((m) => (m > 64 ? m - 12 : m));
}

// prog: [{ chord: 'A7', bars: 1 }, ...]
export function createJam({ tempo = 90, style = 'shuffle', prog = [], onBar, onBeat, volume = { drums: 1, bass: 1, comp: 0.8 } } = {}) {
  const a = audio();
  let playing = false, timer = null, nextTime = 0, sub = 0, barIdx = 0, bpm = tempo;
  const bars = prog.flatMap((p) => Array(p.bars || 1).fill(p.chord));
  const parsed = bars.map((n) => parseChord(n));
  const vis = [];
  function scheduleBar(t0, bi) {
    const spb = 60 / bpm;
    const c = parsed[bi], next = parsed[(bi + 1) % parsed.length];
    const at = (d) => t0 + (d / SUB) * spb;
    for (const [d, id, v] of DRUMS[style] || DRUMS.rock) if (volume.drums) drum(id, at(d), v * volume.drums);
    if (bi === 0) drum('crash', t0, 0.35 * volume.drums);
    for (const [d, m, len] of bassLine(style, c, next)) if (volume.bass) pluck(m, at(d) - a.currentTime, { dur: len * spb * 1.1, gain: 0.32 * volume.bass, type: 'sine' });
    const v = voicing(c);
    for (const [d, len] of COMP[style] || COMP.rock) if (volume.comp) v.forEach((m, k) => pluck(m, at(d) - a.currentTime + k * 0.008, { dur: Math.max(0.15, len * spb), gain: 0.1 * volume.comp, type: 'triangle' }));
    vis.push({ t: t0, bar: bi, beat: 0 });
    for (let b = 1; b < 4; b++) vis.push({ t: t0 + b * spb, bar: bi, beat: b });
  }
  function tick() {
    while (nextTime < a.currentTime + 0.25) {
      scheduleBar(nextTime, barIdx);
      nextTime += (60 / bpm) * 4;
      barIdx = (barIdx + 1) % bars.length;
    }
  }
  let raf = 0;
  function visLoop() {
    while (vis.length && vis[0].t <= a.currentTime) {
      const v = vis.shift();
      if (v.beat === 0) onBar?.(v.bar, bars[v.bar], bars[(v.bar + 1) % bars.length]);
      onBeat?.(v.beat, v.bar);
    }
    if (playing) raf = requestAnimationFrame(visLoop);
  }
  return {
    start() {
      if (playing || !bars.length) return;
      playing = true;
      barIdx = 0;
      nextTime = a.currentTime + 0.12;
      tick();
      timer = setInterval(tick, 40);
      raf = requestAnimationFrame(visLoop);
    },
    stop() {
      playing = false;
      clearInterval(timer);
      cancelAnimationFrame(raf);
      vis.length = 0;
    },
    setTempo(v) { bpm = v; },
    get playing() { return playing; },
    bars,
  };
}

// Готовые джем-последовательности
export function blues12(key, quick = false) {
  const I = key + '7', IV = transpose(key, 5) + '7', V = transpose(key, 7) + '7';
  const b = quick ? [I, IV, I, I, IV, IV, I, I, V, IV, I, V] : [I, I, I, I, IV, IV, I, I, V, IV, I, V];
  return b.map((chord) => ({ chord, bars: 1 }));
}
export function twoFiveOne(key, minor = false) {
  const ii = transpose(key, 2) + (minor ? 'm7b5' : 'm7'), V = transpose(key, 7) + '7', I = key + (minor ? 'm7' : 'maj7');
  return [{ chord: ii, bars: 1 }, { chord: V, bars: 1 }, { chord: I, bars: 2 }];
}
const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
export function transpose(key, st) {
  const c = parseChord(key);
  return NAMES[(c.root + st) % 12];
}
