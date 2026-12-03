// Теория для учёбы: разбор названий аккордов, аппликатуры по всему грифу, круг квинт, позиции пентатоники.
import { NOTE_NAMES, TUNINGS, nameToPc } from './music.js';

// Ступени аккордов (полутона от тоники). opt — ступени, которые можно пропустить в аппликатуре.
export const QUALITIES = {
  '': { name: 'мажор', iv: [0, 4, 7] },
  m: { name: 'минор', iv: [0, 3, 7] },
  '7': { name: 'доминантсептаккорд', iv: [0, 4, 7, 10], opt: [7] },
  m7: { name: 'минорный септаккорд', iv: [0, 3, 7, 10], opt: [7] },
  maj7: { name: 'большой мажорный септ', iv: [0, 4, 7, 11], opt: [7] },
  '6': { name: 'секстаккорд', iv: [0, 4, 7, 9], opt: [7] },
  m6: { name: 'минорный секст', iv: [0, 3, 7, 9], opt: [7] },
  sus2: { name: 'с секундой', iv: [0, 2, 7] },
  sus4: { name: 'с квартой', iv: [0, 5, 7] },
  add9: { name: 'с ноной', iv: [0, 4, 7, 2] },
  '9': { name: 'нонаккорд', iv: [0, 4, 7, 10, 2], opt: [7, 0] },
  m7b5: { name: 'полууменьшённый', iv: [0, 3, 6, 10] },
  dim: { name: 'уменьшённый', iv: [0, 3, 6] },
  '5': { name: 'пауэр-аккорд', iv: [0, 7] },
};
export const QUALITY_ORDER = ['', 'm', '7', 'm7', 'maj7', '6', 'm6', 'sus2', 'sus4', 'add9', '9', 'm7b5', 'dim', '5'];

export function parseChord(name) {
  const m = /^([A-H])(#|b)?(.*?)(?:\/([A-H][#b]?))?$/.exec(String(name).trim().replace(/^H/, 'B'));
  if (!m) return null;
  const root = nameToPc(m[1] + (m[2] || ''));
  let q = m[3].replace('min', 'm').replace('Maj', 'maj').replace('M7', 'maj7');
  if (!(q in QUALITIES)) q = q.startsWith('m') ? 'm' : '';
  const bass = m[4] ? nameToPc(m[4]) : null;
  return { root, q, bass, iv: QUALITIES[q].iv, opt: QUALITIES[q].opt || [] };
}
export const chordName = (root, q) => NOTE_NAMES[root] + q;

// ---------- Правописание нот: диезы/бемоли по тональности ----------
const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];
// имя ноты с нужной буквой: pc 1 + буква C → C#, буква D → Db
export function spell(pc, letterIdx) {
  const L = ((letterIdx % 7) + 7) % 7;
  let d = (((pc - LETTER_PC[L]) % 12) + 12) % 12;
  if (d > 6) d -= 12;
  const acc = d === 0 ? '' : d === 1 ? '#' : d === 2 ? '##' : d === -1 ? 'b' : d === -2 ? 'bb' : null;
  return acc == null ? NOTE_NAMES[pc] : LETTERS[L] + acc;
}
const letterOf = (name) => LETTERS.indexOf(String(name)[0].toUpperCase().replace('H', 'B'));
// буквенный шаг для интервала (в полутонах) внутри аккорда: терция — через одну букву и т.д.
const IV_LETTER = { 0: 0, 1: 1, 2: 1, 3: 2, 4: 2, 5: 3, 6: 4, 7: 4, 8: 5, 9: 5, 10: 6, 11: 6 };
// ноты аккорда, правильно названные от его тоники (Cm → C Eb G, C7 → C E G Bb)
export function chordToneNames(rootName, ivs) {
  const rootPc = nameToPc(rootName), L = letterOf(rootName);
  return ivs.map((i) => spell((rootPc + i) % 12, L + IV_LETTER[((i % 12) + 12) % 12]));
}
// имя ноты по её высоте внутри аккорда (для подписей на грифе)
export function chordToneNameMap(rootName, ivs) {
  const rootPc = nameToPc(rootName);
  const m = new Map();
  chordToneNames(rootName, ivs).forEach((n, k) => m.set((rootPc + ivs[k]) % 12, n));
  return m;
}

// Все удобные аппликатуры аккорда на грифе (6-струнная гитара, строй high→low).
// Перебор по «окнам» в 4 лада + открытые струны; без глушения в середине; бас — тоника (или нота после /).
export function voicings(name, { tuning = TUNINGS.guitar.strings, maxFret = 15, limit = 10 } = {}) {
  const c = parseChord(name);
  if (!c) return [];
  const pcs = new Set(c.iv.map((i) => (c.root + i) % 12));
  const need = c.iv.filter((i) => !c.opt.includes(i)).map((i) => (c.root + i) % 12);
  const bassPc = c.bass ?? c.root;
  const n = tuning.length;
  const minStrings = c.q === '5' ? 2 : 4;
  const found = new Map();
  for (let base = 0; base <= maxFret - 3; base++) {
    // варианты для каждой струны: -1 (не играть) или лад с нотой аккорда в окне [base, base+3] или 0
    const opts = tuning.map((open) => {
      const o = [-1];
      for (let f = base === 0 ? 0 : base; f <= base + 3; f++) if (pcs.has((open + f) % 12)) o.push(f);
      if (base > 0 && base <= 4 && pcs.has(open % 12)) o.push(0); // открытые струны — только в первых позициях
      return o;
    });
    const cur = new Array(n).fill(-1);
    const dfs = (si, started) => {
      // идём от толстой струны (индекс n-1) к тонкой (0)
      if (si < 0) return check();
      for (const f of opts[si]) {
        if (f === -1 && started) continue; // не глушим струны в середине аккорда
        cur[si] = f;
        dfs(si - 1, started || f >= 0);
      }
      cur[si] = -1;
    };
    const check = () => {
      const played = cur.map((f, i) => (f >= 0 ? { i, f, pc: (tuning[i] + f) % 12 } : null)).filter(Boolean);
      if (played.length < minStrings) return;
      const lowest = played[played.length - 1]; // самая толстая звучащая струна
      if (lowest.pc !== bassPc) return;
      const have = new Set(played.map((p) => p.pc));
      if (!need.every((p) => have.has(p))) return;
      const fretted = played.filter((p) => p.f > 0).map((p) => p.f);
      if (fretted.length) {
        const lo = Math.min(...fretted), hi = Math.max(...fretted);
        if (hi - lo > 3) return;
        const atLo = fretted.filter((f) => f === lo).length;
        const fingers = atLo >= 2 ? fretted.length - atLo + 1 : fretted.length;
        if (fingers > 4) return;
      }
      const key = cur.join(',');
      if (found.has(key)) return;
      const pos = fretted.length ? Math.min(...fretted) : 0;
      const span = fretted.length ? Math.max(...fretted) - pos : 0;
      const opens = played.filter((p) => p.f === 0).length;
      const barreBonus = fretted.length && fretted.filter((f) => f === pos).length >= 2 && cur[lowest.i] === pos ? 1 : 0;
      const openBonus = pos <= 3 && fretted.length <= 3 ? opens * 1.5 : -opens * 2;
      const score = played.length * 3 - span * 2 + openBonus + barreBonus - (6 - played.length) * 0.5;
      found.set(key, { frets: [...cur], pos, score, strings: played.length });
    };
    dfs(n - 1, false);
  }
  // лучший вариант в каждой позиции, по возрастанию лада
  const byPos = new Map();
  for (const v of found.values()) {
    const k = Math.floor(v.pos / 2);
    if (!byPos.has(k) || byPos.get(k).score < v.score) byPos.set(k, v);
  }
  return [...byPos.values()]
    .sort((a, b) => a.pos - b.pos)
    .slice(0, limit)
    .map((v) => {
      const fretted = v.frets.filter((f) => f > 0);
      const lo = fretted.length ? Math.min(...fretted) : 0;
      const barre = fretted.filter((f) => f === lo).length >= 3 && lo > 0 ? lo : undefined;
      return { name, frets: v.frets, pos: v.pos, barre };
    });
}

// ---------- Круг квинт ----------
export const CIRCLE = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5]; // C G D A E B F# Db Ab Eb Bb F
const MAJOR_KEY = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const MINOR_KEY = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
export const keyName = (pc, minor = false) => (minor ? MINOR_KEY : MAJOR_KEY)[((pc % 12) + 12) % 12];
export function diatonic(root, minor = false) {
  const steps = minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
  const quals = minor ? ['m', 'dim', '', 'm', 'm', '', ''] : ['', 'm', 'm', '', '', 'm', 'dim'];
  const roman = minor ? ['i', 'ii°', 'III', 'iv', 'v', 'VI', 'VII'] : ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°'];
  const tonic = keyName(root, minor), L = letterOf(tonic);
  // каждая ступень — следующая буква (E мажор: E F# G# A B C# D#)
  return steps.map((s, i) => ({ name: spell((root + s) % 12, L + i) + quals[i], roman: roman[i], deg: i }));
}
export const PROGRESSIONS = [
  { name: 'Поп-рок: I – V – vi – IV', degs: [0, 4, 5, 3] },
  { name: 'Грустная: vi – IV – I – V', degs: [5, 3, 0, 4] },
  { name: '50-е: I – vi – IV – V', degs: [0, 5, 3, 4] },
  { name: 'Джаз: ii – V – I', degs: [1, 4, 0, 0] },
  { name: 'Рок: I – IV – V – IV', degs: [0, 3, 4, 3] },
  { name: 'Минорный рок: i – VI – III – VII', degs: [0, 5, 2, 6], minor: true },
  { name: 'Андалузская: i – VII – VI – V', degs: [0, 6, 5, 4], minor: true, majorV: true },
];

// ---------- Пентатоника: 5 позиций (по 2 ноты на струне) ----------
export function pentaPositions(rootPc, { minor = true, tuning = TUNINGS.guitar.strings } = {}) {
  const steps = minor ? [0, 3, 5, 7, 10] : [0, 2, 4, 7, 9];
  const n = tuning.length;
  const low = tuning[n - 1];
  // все ноты гаммы на толстой струне в пределах 0..14
  const lowNotes = [];
  for (let f = 0; f <= 14; f++) if (steps.includes((((low + f) % 12) - rootPc + 12) % 12)) lowNotes.push(f);
  const positions = [];
  // позиция 1 начинается с тоники на 6-й струне (для минорной) / с тоники для мажорной
  let startIdx = lowNotes.findIndex((f) => (low + f) % 12 === rootPc);
  if (startIdx < 0) startIdx = 0;
  for (let p = 0; p < 5; p++) {
    let i = startIdx + p;
    // берём вариант в пределах грифа: если ушли за 14 лад — опускаемся на октаву
    const f0 = lowNotes[i] ?? lowNotes[i - 5];
    const notes = [];
    // от толстой струны вверх: по две последовательные ноты гаммы на каждой струне
    let pitch = low + f0;
    const nextScale = (m) => { let x = m + 1; while (!steps.includes((((x % 12) - rootPc) + 12) % 12)) x++; return x; };
    for (let si = n - 1; si >= 0; si--) {
      for (let k = 0; k < 2; k++) {
        if (!(si === n - 1 && k === 0)) pitch = nextScale(pitch);
        notes.push({ s: si + 1, f: pitch - tuning[si], midi: pitch, root: ((pitch % 12) + 12) % 12 === rootPc });
      }
    }
    if (notes.some((x) => x.f < 0)) notes.forEach((x) => { x.f += 12; x.midi += 12; }); // не уходим за нулевой лад
    const frets = notes.map((x) => x.f);
    positions.push({ n: p + 1, from: Math.min(...frets), to: Math.max(...frets), notes });
  }
  return positions; // позиция 1 — от тоники на 6-й струне, дальше по порядку вверх по грифу
}

// Упражнения по позиции: последовательность нот
export const PATTERNS = {
  updown: { name: 'Вверх и вниз', make: (a) => [...a, ...a.slice(0, -1).reverse()] },
  threes: { name: 'Тройками', make: (a) => groups(a, 3) },
  fours: { name: 'Четвёрками', make: (a) => groups(a, 4) },
  skip: { name: 'Через ноту (терциями)', make: (a) => a.slice(0, -2).flatMap((x, i) => [x, a[i + 2]]) },
};
function groups(a, k) {
  const out = [];
  for (let i = 0; i + k <= a.length; i++) out.push(...a.slice(i, i + k));
  return out;
}
