// Музыкальная теория, рисование грифа/аккордов, простой синтезатор.

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const NOTE_RU = { C: 'До', 'C#': 'До#', D: 'Ре', 'D#': 'Ре#', E: 'Ми', F: 'Фа', 'F#': 'Фа#', G: 'Соль', 'G#': 'Соль#', A: 'Ля', 'A#': 'Ля#', B: 'Си' };
export const noteName = (midi) => NOTE_NAMES[((midi % 12) + 12) % 12];
// Цвет ноты по названию (как в обучающих приложениях): одна и та же нота везде одного цвета; диез — цвет своей ноты
export const NOTE_COLORS = { C: '#b38cff', D: '#ff6fc0', E: '#ff5d5d', F: '#ff9b40', G: '#ffd23f', A: '#3fd17a', B: '#45b8ff' };
export const noteColor = (midi) => NOTE_COLORS[noteName(midi)[0]];
// бенд: величина в четвертях тона (4 = тон) → «½ тона», «1 тон»
export const bendAmount = (q) => ({ 1: '¼ тона', 2: '½ тона', 3: '¾ тона', 4: '1 тон', 5: '1¼ тона', 6: '1½ тона', 8: '2 тона' })[Math.round(q)] || `${Math.round(q) / 4} тона`;
export function bendLabel(b) {
  const v = b.pts.map((p) => p.value), peak = Math.max(...v), a = bendAmount(peak);
  return { 2: `подтяжка ${a}`, 3: 'опустить', 4: `подтяжка ${a} и назад`, 5: `держать ${a}`, 6: `заранее ${a}`,
    7: `заранее ${bendAmount(v[0])} → ${a}`, 8: `заранее ${a}, опустить` }[b.type] || `подтяжка ${a}`;
}
export const noteNameOct = (midi) => noteName(midi) + (Math.floor(midi / 12) - 1);
export const nameToPc = (n) => {
  const m = /^([A-G])(#|b)?/.exec(n);
  if (!m) return -1;
  let pc = NOTE_NAMES.indexOf(m[1]);
  if (m[2] === '#') pc += 1;
  if (m[2] === 'b') pc -= 1;
  return (pc + 12) % 12;
};

// MIDI-строй: от тонкой струны к толстой (как в alphaTab)
export const TUNINGS = {
  guitar: { name: 'Гитара', strings: [64, 59, 55, 50, 45, 40] },
  bass: { name: 'Бас (4)', strings: [43, 38, 33, 28] },
};

export const SCALES = {
  minorPent: { name: 'Минорная пентатоника', steps: [0, 3, 5, 7, 10] },
  majorPent: { name: 'Мажорная пентатоника', steps: [0, 2, 4, 7, 9] },
  blues: { name: 'Блюзовый лад', steps: [0, 3, 5, 6, 7, 10] },
  minor: { name: 'Натуральный минор', steps: [0, 2, 3, 5, 7, 8, 10] },
  major: { name: 'Мажор', steps: [0, 2, 4, 5, 7, 9, 11] },
};

// Библиотека аккордов. frets: от тонкой (1) к толстой (6), -1 = глушим. fingers — номера пальцев.
export const CHORDS = [
  { name: 'Em', frets: [0, 0, 0, 2, 2, 0], fingers: [0, 0, 0, 3, 2, 0], level: 1 },
  { name: 'E', frets: [0, 0, 1, 2, 2, 0], fingers: [0, 0, 1, 3, 2, 0], level: 1 },
  { name: 'Am', frets: [0, 1, 2, 2, 0, -1], fingers: [0, 1, 3, 2, 0, 0], level: 1 },
  { name: 'A', frets: [0, 2, 2, 2, 0, -1], fingers: [0, 3, 2, 1, 0, 0], level: 1 },
  { name: 'Dm', frets: [1, 3, 2, 0, -1, -1], fingers: [1, 3, 2, 0, 0, 0], level: 1 },
  { name: 'D', frets: [2, 3, 2, 0, -1, -1], fingers: [2, 3, 1, 0, 0, 0], level: 1 },
  { name: 'C', frets: [0, 1, 0, 2, 3, -1], fingers: [0, 1, 0, 2, 3, 0], level: 1 },
  { name: 'G', frets: [3, 0, 0, 0, 2, 3], fingers: [4, 0, 0, 0, 1, 2], level: 1 },
  { name: 'D/F#', frets: [2, 3, 2, 0, -1, 2], fingers: [2, 3, 1, 0, 0, 1], level: 2 },
  { name: 'Am7', frets: [0, 1, 0, 2, 0, -1], fingers: [0, 1, 0, 2, 0, 0], level: 1 },
  { name: 'E7', frets: [0, 0, 1, 0, 2, 0], fingers: [0, 0, 1, 0, 2, 0], level: 1 },
  { name: 'Dm7', frets: [1, 1, 2, 0, -1, -1], fingers: [1, 1, 2, 0, 0, 0], level: 2 },
  { name: 'Cadd9', frets: [3, 3, 0, 2, 3, -1], fingers: [4, 3, 0, 1, 2, 0], level: 2 },
  { name: 'Gadd9', frets: [3, 0, 2, 0, 2, 3], fingers: [4, 0, 2, 0, 1, 3], level: 2 },
  { name: 'Cmaj7', frets: [0, 0, 0, 2, 3, -1], fingers: [0, 0, 0, 2, 3, 0], level: 1 },
  { name: 'G6', frets: [0, 0, 0, 0, 2, 3], fingers: [0, 0, 0, 0, 1, 2], level: 1 },
  { name: 'Asus2', frets: [0, 0, 2, 2, 0, -1], fingers: [0, 0, 2, 1, 0, 0], level: 1 },
  { name: 'Dsus4', frets: [3, 3, 2, 0, -1, -1], fingers: [4, 3, 1, 0, 0, 0], level: 2 },
  { name: 'F', frets: [1, 1, 2, 3, 3, 1], fingers: [1, 1, 2, 4, 3, 1], barre: 1, level: 3 },
  { name: 'Bm', frets: [2, 3, 4, 4, 2, -1], fingers: [1, 2, 4, 3, 1, 0], barre: 2, level: 3 },
  { name: 'Hm', frets: [2, 3, 4, 4, 2, -1], fingers: [1, 2, 4, 3, 1, 0], barre: 2, level: 3, alias: 'Bm' },
  { name: 'B7', frets: [2, 0, 2, 1, 2, -1], fingers: [4, 0, 3, 1, 2, 0], level: 2 },
  { name: 'Fm', frets: [1, 1, 1, 3, 3, 1], fingers: [1, 1, 1, 4, 3, 1], barre: 1, level: 3 },
  { name: 'Gm', frets: [3, 3, 3, 5, 5, 3], fingers: [1, 1, 1, 4, 3, 1], barre: 3, level: 3 },
  { name: 'E5', frets: [-1, -1, -1, -1, 2, 0], fingers: [0, 0, 0, 0, 1, 0], level: 1, power: true },
  { name: 'A5', frets: [-1, -1, -1, 2, 0, -1], fingers: [0, 0, 0, 1, 0, 0], level: 1, power: true },
  { name: 'G5', frets: [-1, -1, -1, 5, 5, 3], fingers: [0, 0, 0, 4, 3, 1], level: 2, power: true },
  { name: 'C5', frets: [-1, -1, -1, 5, 3, -1], fingers: [0, 0, 0, 3, 1, 0], level: 2, power: true },
  { name: 'D5', frets: [-1, -1, -1, 7, 5, -1], fingers: [0, 0, 0, 3, 1, 0], level: 2, power: true },
  { name: 'F5', frets: [-1, -1, -1, 3, 3, 1], fingers: [0, 0, 0, 4, 3, 1], level: 2, power: true },
];
export const findChord = (name) => {
  if (!name) return null;
  const n = name.trim().replace(/^H/, 'B');
  return CHORDS.find((c) => c.name === name) || CHORDS.find((c) => c.name === n) || null;
};

// Распознавание аккорда по набору нот (если в табе нет подписей)
const CHORD_TYPES = [
  ['', [0, 4, 7]], ['m', [0, 3, 7]], ['7', [0, 4, 7, 10]], ['m7', [0, 3, 7, 10]], ['maj7', [0, 4, 7, 11]],
  ['sus2', [0, 2, 7]], ['sus4', [0, 5, 7]], ['5', [0, 7]], ['dim', [0, 3, 6]], ['add9', [0, 2, 4, 7]], ['6', [0, 4, 7, 9]], ['m6', [0, 3, 7, 9]],
];
export function detectChord(midis) {
  if (!midis || midis.length < 2) return null;
  const pcs = [...new Set(midis.map((m) => ((m % 12) + 12) % 12))];
  if (pcs.length < 2) return null;
  const bass = ((Math.min(...midis) % 12) + 12) % 12;
  let best = null;
  for (const root of pcs) {
    const rel = pcs.map((p) => (p - root + 12) % 12).sort((a, b) => a - b);
    for (const [suffix, tpl] of CHORD_TYPES) {
      const covered = tpl.every((t) => rel.includes(t)) && rel.every((r) => tpl.includes(r));
      if (covered) {
        const score = tpl.length * 10 + (root === bass ? 5 : 0) - (suffix.length > 1 ? 1 : 0);
        if (!best || score > best.score) best = { score, name: NOTE_NAMES[root] + suffix + (root !== bass ? '/' + NOTE_NAMES[bass] : '') };
      }
    }
  }
  return best ? best.name : null;
}

// Аппликатура аккорда -> MIDI ноты
export function chordMidis(chord, tuning = TUNINGS.guitar.strings) {
  return chord.frets.map((f, i) => (f < 0 ? null : tuning[i] + f)).filter((x) => x != null);
}

// ---------- SVG: гриф ----------
// opts: tuning (тонкая->толстая), frets, marks: [{s (1..n, 1=тонкая), f, color, label, ring, opacity, r}]
// sounding: [{ s, f, color, secs }] — звучащая часть струны (от пальца к корпусу), гаснет за время ноты (secs; 0 — без анимации)
// hiFrets: номера ладов, которые подсветить; метки: pulse — круги от текущей ноты, bend: { pts, type, secs } — подтяжка струны
export function fretboardSVG({ tuning = TUNINGS.guitar.strings, frets = 15, marks = [], showOpenNames = true, startFret = 0, leftHanded = false, onClickData = false, activeStrings = [], activeColor = '#ffb547', sounding = [], hiFrets = [] } = {}) {
  const n = tuning.length;
  const W = 100 + (frets - startFret) * 58;
  const pad = 22;
  const sp = 26;
  const H = pad * 2 + sp * (n - 1) + 18;
  const x0 = 54;
  const fw = (W - x0 - 16) / (frets - startFret + 0.5);
  const fx = (f) => x0 + (f - startFret) * fw; // правый край лада f
  const noteX = (f) => (f === 0 ? x0 - 18 : fx(f) - fw / 2);
  const sy = (s) => pad + (s - 1) * sp; // s=1 тонкая сверху
  let o = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" ${leftHanded ? 'style="transform:scaleX(-1)"' : ''}>`;
  o += `<rect x="${x0}" y="${pad - 10}" width="${fx(frets) - x0}" height="${sp * (n - 1) + 20}" rx="6" fill="#2b2119"/>`;
  // инкрустация
  const inl = [3, 5, 7, 9, 15, 17, 19, 21];
  for (let f = Math.max(1, startFret + 1); f <= frets; f++) {
    const cx = fx(f) - fw / 2;
    const mid = pad + (sp * (n - 1)) / 2;
    if (inl.includes(f)) o += `<circle cx="${cx}" cy="${mid}" r="5" fill="#4a3a2c"/>`;
    if (f === 12 || f === 24) o += `<circle cx="${cx}" cy="${mid - sp}" r="5" fill="#4a3a2c"/><circle cx="${cx}" cy="${mid + sp}" r="5" fill="#4a3a2c"/>`;
  }
  // лады
  for (let f = startFret; f <= frets; f++) {
    const x = f === startFret ? x0 : fx(f);
    o += `<line x1="${x}" y1="${pad - 10}" x2="${x}" y2="${pad + sp * (n - 1) + 10}" stroke="${f === 0 ? '#e8dccb' : '#7d6a58'}" stroke-width="${f === 0 ? 6 : 2}"/>`;
    if (f > 0 && hiFrets.includes(f)) o += `<text x="${fx(f) - fw / 2}" y="${H - 1}" fill="#fff" font-size="13" font-weight="800" text-anchor="middle" font-family="sans-serif">${f}</text>`;
    else if (f > 0 && (inl.includes(f) || f === 12 || f === 1)) o += `<text x="${fx(f) - fw / 2}" y="${H - 2}" fill="#7d6a58" font-size="11" text-anchor="middle" font-family="sans-serif">${f}</text>`;
  }
  // струны
  for (let s = 1; s <= n; s++) {
    const w = 1 + (s - 1) * (n > 4 ? 0.45 : 0.7);
    const act = activeStrings.includes(s);
    if (act) o += `<line x1="${x0 - 6}" y1="${sy(s)}" x2="${fx(frets)}" y2="${sy(s)}" stroke="${activeColor}" stroke-width="${w + 7}" opacity="0.28" stroke-linecap="round"/>`;
    o += `<line x1="${x0 - 6}" y1="${sy(s)}" x2="${fx(frets)}" y2="${sy(s)}" stroke="${act ? activeColor : '#cdbba5'}" stroke-width="${act ? w + 1.5 : w}"/>`;
    if (showOpenNames) o += `<text x="12" y="${sy(s) + 4}" fill="${act ? activeColor : noteColor(tuning[s - 1])}" font-size="12" font-weight="700" font-family="sans-serif">${noteName(tuning[s - 1])}</text>`;
  }
  // звучащая часть струны: от прижатого лада к корпусу (у открытой — вся), гаснет, пока нота звучит
  for (const z of sounding) {
    if (z.f > 0 && (z.f < startFret || z.f > frets)) continue;
    const w = 1 + (z.s - 1) * (n > 4 ? 0.45 : 0.7);
    const x1 = z.f > 0 ? noteX(z.f) : x0 - 6;
    const fade = z.secs > 0 ? `<animate attributeName="opacity" from="0.95" to="0.18" dur="${z.secs.toFixed(2)}s" fill="freeze"/>` : '';
    o += `<g opacity="${z.secs > 0 ? 0.95 : 0.7}">${fade}<line x1="${x1}" y1="${sy(z.s)}" x2="${fx(frets)}" y2="${sy(z.s)}" stroke="${z.color}" stroke-width="${w + 8}" opacity="0.3" stroke-linecap="round"/>`
      + `<line x1="${x1}" y1="${sy(z.s)}" x2="${fx(frets)}" y2="${sy(z.s)}" stroke="${z.color}" stroke-width="${w + 1.5}"/></g>`;
  }
  // кликабельные зоны
  if (onClickData) {
    for (let s = 1; s <= n; s++) for (let f = startFret; f <= frets; f++) {
      const cx = noteX(f);
      o += `<rect class="fb-note" data-s="${s}" data-f="${f}" x="${cx - fw / 2}" y="${sy(s) - sp / 2}" width="${f === 0 ? 30 : fw}" height="${sp}" fill="transparent"/>`;
    }
  }
  // метки
  for (const m of marks) {
    if (m.f < startFret || m.f > frets) continue;
    if (m.mute) {
      o += `<text x="${x0 - 18}" y="${sy(m.s) + 5}" fill="#ff6b5b" font-size="15" font-weight="800" text-anchor="middle" font-family="sans-serif">×</text>`;
      continue;
    }
    const cx = noteX(m.f);
    const r = m.r || 11;
    const op = m.opacity ?? 1;
    if (m.bend) { o += bendSVG(m, { cx, y: sy(m.s), x0, xEnd: fx(frets), n, sp, w: 1 + (m.s - 1) * (n > 4 ? 0.45 : 0.7), leftHanded }); continue; }
    if (m.pulse) o += `<circle cx="${cx}" cy="${sy(m.s)}" r="${r}" fill="none" stroke="${m.color}" stroke-width="2.5" pointer-events="none"><animate attributeName="r" values="${r};${r + 14}" dur="0.9s" repeatCount="indefinite"/><animate attributeName="opacity" values="0.8;0" dur="0.9s" repeatCount="indefinite"/></circle>`;
    if (m.f === 0 && !m.ring) {
      // открытая струна — пустое кольцо над порожком (не зажимать), подпись цветом кольца
      o += `<circle cx="${cx}" cy="${sy(m.s)}" r="${r}" fill="#14110f" stroke="${m.color || '#ffb547'}" stroke-width="3" opacity="${op}" pointer-events="none"/>`;
      if (m.label != null && m.label !== '') o += `<text x="${cx}" y="${sy(m.s) + 4}" fill="${m.color || '#ffb547'}" font-size="${String(m.label).length > 2 ? 9 : 11}" font-weight="800" text-anchor="middle" font-family="sans-serif" opacity="${op}" pointer-events="none">${m.label}</text>`;
      continue;
    }
    if (m.ring) {
      o += `<circle cx="${cx}" cy="${sy(m.s)}" r="${r}" fill="none" stroke="${m.color || '#ffb547'}" stroke-width="2.5" stroke-dasharray="${m.dash ? '4 3' : ''}" opacity="${op}" pointer-events="none"/>`;
    } else {
      o += `<circle cx="${cx}" cy="${sy(m.s)}" r="${r}" fill="${m.color || '#ffb547'}" opacity="${op}" pointer-events="none"/>`;
    }
    if (m.label != null && m.label !== '') {
      o += `<text x="${cx}" y="${sy(m.s) + 4}" fill="${m.ring ? m.color || '#ffb547' : m.ink || '#1a1208'}" font-size="${String(m.label).length > 2 ? 9 : 11}" font-weight="800" text-anchor="middle" font-family="sans-serif" opacity="${op}" pointer-events="none" ${leftHanded ? `transform="translate(${cx * 2} 0) scale(-1 1)"` : ''}>${m.label}</text>`;
    }
  }
  return o + '</svg>';
}

// Подтяжка (бенд): струна уводится вбок от своей линии на величину бенда, как пальцем.
// Тонкие струны (верхние) тянутся к толстым, толстые — к тонким. Во время игры движение идёт по точкам бенда из таба.
function bendSVG(m, { cx, y, x0, xEnd, n, sp, w, leftHanded }) {
  const { pts, secs } = m.bend;
  const dir = m.s <= n / 2 ? 1 : -1;
  const K = sp * 0.24; // смещение на четверть тона
  let list = pts.map((p) => [Math.min(1, Math.max(0, p.offset / 60)), p.value]);
  if (!list.length) list = [[0, 0]];
  if (list[0][0] > 0) list.unshift([0, list[0][1]]);
  if (list[list.length - 1][0] < 1) list.push([1, list[list.length - 1][1]]);
  for (let i = 1; i < list.length; i++) if (list[i][0] <= list[i - 1][0]) list[i][0] = Math.min(1, list[i - 1][0] + 0.001);
  list[list.length - 1][0] = 1;
  const peak = Math.max(...list.map((p) => p[1]));
  const dy = (v) => dir * Math.min(v, 7) * K;
  const path = (v) => `M ${x0 - 6} ${y} L ${cx} ${y + dy(v)} L ${xEnd} ${y}`;
  const still = list.every((p) => p[1] === list[0][1]);
  const anim = (attr, f) => (secs > 0 && !still ? `<animate attributeName="${attr}" values="${list.map((p) => f(p[1])).join(';')}" keyTimes="${list.map((p) => p[0].toFixed(3)).join(';')}" dur="${secs.toFixed(2)}s" fill="freeze"/>` : '');
  const v0 = secs > 0 && !still ? list[0][1] : peak;
  const c = m.color || '#ffb547';
  let o = `<circle cx="${cx}" cy="${y}" r="${(m.r || 14) - 3}" fill="none" stroke="${c}" stroke-width="1.5" stroke-dasharray="3 3" opacity="0.7"/>`;
  o += `<path d="${path(v0)}" fill="none" stroke="${c}" stroke-width="${w + 8}" opacity="0.28" stroke-linejoin="round">${anim('d', path)}</path>`;
  o += `<path d="${path(v0)}" fill="none" stroke="${c}" stroke-width="${w + 1.5}" stroke-linejoin="round">${anim('d', path)}</path>`;
  o += `<circle cx="${cx}" cy="${y + dy(v0)}" r="${m.r || 14}" fill="${c}">${anim('cy', (v) => y + dy(v))}</circle>`;
  const flip = leftHanded ? `transform="translate(${cx * 2} 0) scale(-1 1)"` : '';
  o += `<text x="${cx}" y="${y + dy(v0) + 4}" fill="${m.ink || '#1a1208'}" font-size="11" font-weight="800" text-anchor="middle" font-family="sans-serif" ${flip}>${anim('y', (v) => y + dy(v) + 4)}${m.label ?? ''}</text>`;
  // подпись: что делать — с той стороны, куда тянем
  const ly = y + dir * (Math.min(peak, 7) * K + (m.r || 14) + 12) + 4;
  o += `<text x="${cx}" y="${ly}" fill="#fff" stroke="#14110f" stroke-width="3" paint-order="stroke" font-size="12" font-weight="800" text-anchor="middle" font-family="sans-serif" ${flip}>${m.bendText || ''}</text>`;
  return o;
}

// ---------- SVG: аккордовая диаграмма (вертикальная) ----------
export function chordDiagramSVG(chord, { size = 1, color = '#ffb547' } = {}) {
  const frets = chord.frets; // тонкая -> толстая
  const played = frets.filter((f) => f > 0);
  const minF = played.length ? Math.min(...played) : 1;
  const maxF = played.length ? Math.max(...played) : 1;
  const base = maxF > 4 ? minF : 1;
  const rows = 4;
  const W = 100, H = 118, x0 = 18, y0 = 24, gw = 64, gh = 80;
  const n = frets.length;
  const sx = (i) => x0 + ((n - 1 - i) * gw) / (n - 1); // толстая слева
  const ry = (r) => y0 + (r * gh) / rows;
  let o = `<svg viewBox="0 0 ${W} ${H}" width="${W * size}" height="${H * size}" xmlns="http://www.w3.org/2000/svg">`;
  o += `<line x1="${x0}" y1="${y0}" x2="${x0 + gw}" y2="${y0}" stroke="#e8dccb" stroke-width="${base === 1 ? 4 : 1}"/>`;
  for (let r = 1; r <= rows; r++) o += `<line x1="${x0}" y1="${ry(r)}" x2="${x0 + gw}" y2="${ry(r)}" stroke="#7d6a58" stroke-width="1"/>`;
  for (let i = 0; i < n; i++) o += `<line x1="${sx(i)}" y1="${y0}" x2="${sx(i)}" y2="${y0 + gh}" stroke="#cdbba5" stroke-width="1"/>`;
  if (base > 1) o += `<text x="${x0 + gw + 6}" y="${ry(0.5) + 4}" fill="#a89a8b" font-size="10" font-family="sans-serif">${base}</text>`;
  if (chord.barre) {
    const idx = frets.map((f, i) => (f === chord.barre ? i : -1)).filter((i) => i >= 0);
    if (idx.length > 1) {
      const r = chord.barre - base + 0.5;
      o += `<rect x="${sx(Math.max(...idx)) - 6}" y="${ry(r) - 6}" width="${sx(Math.min(...idx)) - sx(Math.max(...idx)) + 12}" height="12" rx="6" fill="${color}"/>`;
    }
  }
  frets.forEach((f, i) => {
    if (f < 0) o += `<text x="${sx(i)}" y="${y0 - 8}" fill="#ff6b5b" font-size="12" font-weight="700" text-anchor="middle" font-family="sans-serif">×</text>`;
    else if (f === 0) o += `<circle cx="${sx(i)}" cy="${y0 - 12}" r="4" fill="none" stroke="#e8dccb" stroke-width="1.5"/>`;
    else {
      const r = f - base + 0.5;
      o += `<circle cx="${sx(i)}" cy="${ry(r)}" r="6.5" fill="${color}"/>`;
      const fg = chord.fingers?.[i];
      if (fg) o += `<text x="${sx(i)}" y="${ry(r) + 3.5}" fill="#1a1208" font-size="9" font-weight="800" text-anchor="middle" font-family="sans-serif">${fg}</text>`;
    }
  });
  return o + '</svg>';
}

// ---------- SVG: клавиатура ----------
export function pianoSVG({ from = 48, to = 84, on = new Map(), next = new Set() } = {}) {
  const whites = [];
  for (let m = from; m <= to; m++) if (![1, 3, 6, 8, 10].includes(m % 12)) whites.push(m);
  const ww = 22, W = whites.length * ww, H = 100;
  let o = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">`;
  whites.forEach((m, i) => {
    const c = on.get(m);
    o += `<rect x="${i * ww}" y="0" width="${ww - 1}" height="${H}" rx="3" fill="${c || '#f1e9df'}" stroke="${next.has(m) ? '#6fa8ff' : '#14110f'}" stroke-width="${next.has(m) ? 3 : 1}"/>`;
    if (m % 12 === 0) o += `<text x="${i * ww + ww / 2}" y="${H - 6}" font-size="9" text-anchor="middle" fill="#6f6458" font-family="sans-serif">C${Math.floor(m / 12) - 1}</text>`;
  });
  whites.forEach((m, i) => {
    const b = m + 1;
    if (b <= to && [1, 3, 6, 8, 10].includes(b % 12)) {
      const c = on.get(b);
      o += `<rect x="${i * ww + ww * 0.65}" y="0" width="${ww * 0.7}" height="${H * 0.6}" rx="2" fill="${c || '#1c1815'}" stroke="${next.has(b) ? '#6fa8ff' : '#14110f'}" stroke-width="${next.has(b) ? 3 : 1}"/>`;
    }
  });
  return o + '</svg>';
}

// ---------- Барабаны (GM) ----------
export const DRUM_PADS = [
  { id: 'crash', name: 'Крэш', midis: [49, 57, 52, 55] },
  { id: 'ride', name: 'Райд', midis: [51, 59, 53] },
  { id: 'hho', name: 'Хэт откр.', midis: [46] },
  { id: 'hh', name: 'Хай-хэт', midis: [42, 44] },
  { id: 'tom1', name: 'Том 1', midis: [48, 50] },
  { id: 'tom2', name: 'Том 2', midis: [45, 47] },
  { id: 'floor', name: 'Напольный', midis: [41, 43] },
  { id: 'snare', name: 'Малый', midis: [38, 40, 37, 39] },
  { id: 'kick', name: 'Бочка', midis: [35, 36] },
];
export const drumPadFor = (midi) => DRUM_PADS.find((p) => p.midis.includes(midi))?.id || null;

// ---------- Синтезатор (WebAudio) ----------
let ctx = null;
export function audio() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
export function pluck(midi, when = 0, { dur = 1.6, gain = 0.25, type = 'triangle' } = {}) {
  const a = audio();
  const t = a.currentTime + when;
  const o = a.createOscillator();
  const o2 = a.createOscillator();
  const g = a.createGain();
  const f = a.createBiquadFilter();
  o.type = type; o2.type = 'sawtooth';
  o.frequency.value = mtof(midi); o2.frequency.value = mtof(midi) * 1.002;
  const g2 = a.createGain(); g2.gain.value = 0.25;
  f.type = 'lowpass'; f.frequency.setValueAtTime(4000, t); f.frequency.exponentialRampToValueAtTime(600, t + dur * 0.6);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(f); o2.connect(g2); g2.connect(f); f.connect(g); g.connect(a.destination);
  o.start(t); o2.start(t); o.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
}
export function strum(midis, { down = true, spread = 0.03 } = {}) {
  const list = down ? [...midis].sort((a, b) => a - b) : [...midis].sort((a, b) => b - a);
  list.forEach((m, i) => pluck(m, i * spread, { gain: 0.18 }));
}
export function click(when = 0, accent = false, vol = 0.5) {
  const a = audio();
  const t = a.currentTime + when;
  const o = a.createOscillator();
  const g = a.createGain();
  o.frequency.value = accent ? 1600 : 1000;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
  o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + 0.06);
}
let noiseBuf = null;
function noise(a) {
  if (!noiseBuf) {
    noiseBuf = a.createBuffer(1, a.sampleRate, a.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const s = a.createBufferSource(); s.buffer = noiseBuf; return s;
}
export function drum(id, atTime, vel = 1) {
  const a = audio();
  const t = atTime ?? a.currentTime;
  const out = a.createGain(); out.gain.value = vel; out.connect(a.destination);
  if (id === 'kick') {
    const o = a.createOscillator(); const g = a.createGain();
    o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    g.gain.setValueAtTime(1, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.4);
  } else if (id === 'snare') {
    const n = noise(a); const f = a.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 1200;
    const g = a.createGain(); g.gain.setValueAtTime(0.7, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    n.connect(f); f.connect(g); g.connect(out); n.start(t); n.stop(t + 0.2);
    const o = a.createOscillator(); const g2 = a.createGain(); o.frequency.value = 190;
    g2.gain.setValueAtTime(0.5, t); g2.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    o.connect(g2); g2.connect(out); o.start(t); o.stop(t + 0.1);
  } else if (id === 'hh' || id === 'hho' || id === 'ride' || id === 'crash') {
    const n = noise(a); const f = a.createBiquadFilter(); f.type = 'highpass';
    f.frequency.value = id === 'ride' ? 5000 : 7000;
    const len = { hh: 0.05, hho: 0.3, ride: 0.4, crash: 1.2 }[id];
    const g = a.createGain(); g.gain.setValueAtTime(id === 'crash' ? 0.5 : 0.35, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
    n.connect(f); f.connect(g); g.connect(out); n.start(t); n.stop(t + len + 0.02);
  } else {
    const base = { tom1: 200, tom2: 150, floor: 100 }[id] || 150;
    const o = a.createOscillator(); const g = a.createGain();
    o.frequency.setValueAtTime(base, t); o.frequency.exponentialRampToValueAtTime(base * 0.6, t + 0.2);
    g.gain.setValueAtTime(0.8, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.32);
  }
}

// ---------- SVG: вертикальный гриф (как в видео-уроках: толстая струна слева, лады идут вниз) ----------
export function fretboardVerticalSVG({ tuning = TUNINGS.guitar.strings, frets = 12, startFret = 0, marks = [], activeStrings = [], activeColor = '#ffb547', big = false } = {}) {
  const n = tuning.length;
  const sp = n > 4 ? 34 : 42;
  const x0 = 34, y0 = 46, fh = 46;
  const W = x0 * 2 + sp * (n - 1);
  const cnt = frets - startFret; // показываем лады startFret..frets (крупный режим — только нужное окно)
  const H = y0 + fh * cnt + 14;
  const sx = (s) => x0 + (n - s) * sp; // s=1 тонкая → справа
  const fy = (f) => y0 + (f - startFret) * fh;
  const noteY = (f) => (f === 0 || f < startFret ? y0 - 20 : fy(f) - fh / 2);
  let o = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">`;
  o += `<rect x="${x0 - 14}" y="${y0}" width="${sp * (n - 1) + 28}" height="${fh * cnt}" rx="6" fill="#2b2119"/>`;
  const inl = [3, 5, 7, 9, 15, 17, 19, 21];
  const mid = x0 + (sp * (n - 1)) / 2;
  for (let f = Math.max(1, startFret + 1); f <= frets; f++) {
    if (inl.includes(f)) o += `<circle cx="${mid}" cy="${fy(f) - fh / 2}" r="5" fill="#4a3a2c"/>`;
    if (f === 12) o += `<circle cx="${mid - sp}" cy="${fy(f) - fh / 2}" r="5" fill="#4a3a2c"/><circle cx="${mid + sp}" cy="${fy(f) - fh / 2}" r="5" fill="#4a3a2c"/>`;
  }
  for (let f = startFret; f <= frets; f++) {
    o += `<line x1="${x0 - 14}" y1="${fy(f)}" x2="${x0 + sp * (n - 1) + 14}" y2="${fy(f)}" stroke="${f === 0 ? '#e8dccb' : '#7d6a58'}" stroke-width="${f === 0 ? 6 : 2}"/>`;
    if (f > startFret) o += `<text x="8" y="${fy(f) - fh / 2 + 4}" fill="${big ? '#a89a8b' : '#6f6458'}" font-size="${big ? 15 : 11}" font-weight="${big ? 700 : 400}" font-family="sans-serif">${f}</text>`;
  }
  for (let s = 1; s <= n; s++) {
    const act = activeStrings.includes(s);
    const w = 1 + (s - 1) * (n > 4 ? 0.45 : 0.7);
    if (act) o += `<line x1="${sx(s)}" y1="${y0 - 34}" x2="${sx(s)}" y2="${fy(frets)}" stroke="${activeColor}" stroke-width="${w + 9}" opacity="0.25" stroke-linecap="round"/>`;
    o += `<line x1="${sx(s)}" y1="${y0 - 6}" x2="${sx(s)}" y2="${fy(frets)}" stroke="${act ? activeColor : '#cdbba5'}" stroke-width="${act ? w + 1.5 : w}"/>`;
    o += `<text x="${sx(s)}" y="12" fill="${act ? activeColor : '#a89a8b'}" font-size="12" font-weight="800" text-anchor="middle" font-family="sans-serif">${noteName(tuning[s - 1])}</text>`;
  }
  for (const m of marks) {
    if (m.f > frets || m.mute || (m.f !== 0 && m.f < startFret)) continue;
    const cx = sx(m.s), cy = noteY(m.f), r = m.r || 13, op = m.opacity ?? 1;
    if (m.f === 0 && !m.ring) {
      // открытая струна — пустое кольцо над порожком
      if (m.glow) o += `<circle cx="${cx}" cy="${cy}" r="${r + 7}" fill="${m.color}" opacity="0.18"/>`;
      o += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#14110f" stroke="${m.color}" stroke-width="3" opacity="${op}"/>`;
      if (m.label) o += `<text x="${cx}" y="${cy + 4}" fill="${m.color}" font-size="${String(m.label).length > 2 ? 10 : 12}" font-weight="800" text-anchor="middle" font-family="sans-serif" opacity="${op}">${m.label}</text>`;
      continue;
    }
    if (m.ring) o += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${m.color}" stroke-width="2.5" stroke-dasharray="${m.dash ? '4 3' : ''}" opacity="${op}"/>`;
    else {
      if (m.glow) o += `<circle cx="${cx}" cy="${cy}" r="${r + 9}" fill="${m.color}" opacity="0.22"/>`;
      o += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${m.color}" opacity="${op}"/>`;
    }
    if (m.label) o += `<text x="${cx}" y="${cy + 4}" fill="${m.ring ? m.color : '#1a1208'}" font-size="${String(m.label).length > 2 ? 10 : 12}" font-weight="800" text-anchor="middle" font-family="sans-serif" opacity="${op}">${m.label}</text>`;
  }
  return o + '</svg>';
}

// iPhone: режим «плеер» (звук и в беззвучном режиме) не даёт включить микрофон.
// На время тюнера/записи переключаемся в «запись и воспроизведение», потом обратно.
export function micMode(on) {
  window.kbMicActive = on;
  try { if (navigator.audioSession) navigator.audioSession.type = on ? 'play-and-record' : 'playback'; } catch {}
  try { if (on) window.kbSilentAudio?.pause(); else window.kbSilentAudio?.play().catch(() => {}); } catch {}
}
// Понятная причина, почему микрофон не включился
export function micErrorText(err) {
  if (!navigator.mediaDevices?.getUserMedia) return 'Этот браузер не даёт доступ к микрофону (например, встроенный браузер Telegram). Откройте приложение в Safari или Chrome.';
  const n = err?.name || '';
  if (n === 'NotAllowedError' || n === 'SecurityError') return 'Доступ к микрофону запрещён. iPhone: Настройки → Safari → Микрофон → «Разрешить» (или «аА» в адресной строке → Настройки сайта). Android: значок замка → Разрешения.';
  if (n === 'NotFoundError') return 'Микрофон не найден.';
  if (n === 'NotReadableError') return 'Микрофон занят другим приложением (звонок, диктофон). Закройте его и попробуйте снова.';
  return 'Не получилось включить микрофон: ' + (err?.message || n || 'неизвестная ошибка');
}

// ---------- Нарисованная барабанная установка (вид с места барабанщика) ----------
// Части: data-p = id пэда (crash, ride, hh, tom1, tom2, floor, snare, kick) + hhp — педаль хай-хэта.
export const KIT_NAMES = { kick: 'Бочка', snare: 'Малый', hh: 'Хай-хэт', hhp: 'Педаль хэта', crash: 'Крэш', ride: 'Райд', tom1: 'Том 1', tom2: 'Том 2', floor: 'Напольный' };
// палочка в руке барабанщика (он сидит внизу, за установкой): от кисти к точке удара, конусом.
// Левая рука — малый барабан, правая — хай-хэт (накрест), тарелки и томы.
const HANDS = { L: [-10, 300], R: [275, 340] };
const kitStick = (x, y, hand = 'R') => {
  const [hx, hy] = HANDS[hand];
  const len = Math.hypot(x - hx, y - hy) || 1;
  const dx = (x - hx) / len, dy = (y - hy) / len; // направление от руки к цели
  const L = 82, bx = x - dx * L, by = y - dy * L; // конец палочки в руке
  const nx = -dy, ny = dx; // поперёк палочки
  const pt = (px, py, w) => `${(px + nx * w).toFixed(1)},${(py + ny * w).toFixed(1)} ${(px - nx * w).toFixed(1)},${(py - ny * w).toFixed(1)}`;
  const [b1, b2] = pt(bx, by, 4.5).split(' '), [t1, t2] = pt(x, y, 2).split(' ');
  return `<g class="kp-stick" style="--bx:${(-dx * 14).toFixed(1)}px;--by:${(-dy * 14).toFixed(1)}px">
    <polygon points="${b1} ${t1} ${t2} ${b2}"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.5"/></g>`;
};
// стрелка «нажми ногой» над педалью
const kitFoot = (x, y) => `<g class="kp-stick kp-foot"><path d="M${x - 9},${y - 22} L${x + 9},${y - 22} L${x},${y - 6} Z"/></g>`;
export function drumKitSVG() {
  // барабан: корпус + пластик сверху; тарелка: тонкий эллипс с «куполом»
  const drum = (p, cx, cy, rx, ry, h, label, ly = cy + h + ry + 16) => `
    <g class="kp kp-drum" data-p="${p}">
      <path class="kp-shell" d="M${cx - rx},${cy} L${cx - rx},${cy + h} A${rx},${ry} 0 0 0 ${cx + rx},${cy + h} L${cx + rx},${cy} Z"/>
      <ellipse class="kp-head" cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}"/>
      <text x="${cx}" y="${ly}">${label}</text>
      ${p === 'kick' ? '' : kitStick(cx, cy, p === 'snare' ? 'L' : 'R')}
    </g>`;
  const cym = (p, cx, cy, rx, tilt, label, stand, ly = cy - 16) => `
    <g class="kp kp-cym" data-p="${p}">
      <line class="kp-stand" x1="${cx}" y1="${cy}" x2="${cx}" y2="${stand}"/>
      <g transform="rotate(${tilt} ${cx} ${cy})">
        <ellipse class="kp-plate" cx="${cx}" cy="${cy}" rx="${rx}" ry="${rx * 0.16}"/>
        <ellipse class="kp-bell" cx="${cx}" cy="${cy - 2}" rx="${rx * 0.2}" ry="${rx * 0.08}"/>
      </g>
      <text x="${cx}" y="${ly}">${label}</text>
      ${kitStick(cx + rx * 0.45, cy + (tilt > 0 ? 1 : -1) * rx * 0.08)}
    </g>`;
  return `<svg class="kit-svg" viewBox="0 0 420 300" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Барабанная установка">
    ${cym('crash', 120, 46, 58, -10, 'Крэш', 150)}
    ${cym('ride', 330, 62, 64, 9, 'Райд', 170)}
    <g class="kp kp-cym" data-p="hh">
      <line class="kp-stand" x1="44" y1="128" x2="44" y2="268"/>
      <ellipse class="kp-plate" cx="44" cy="134" rx="38" ry="6"/>
      <ellipse class="kp-plate kp-hh-top" cx="44" cy="130" rx="38" ry="6"/>
      <text x="44" y="108">Хай-хэт</text><text class="kp-open" x="44" y="94">откр.</text><text class="kp-half" x="44" y="94">полуоткр.</text>
      ${kitStick(56, 122)}
    </g>
    <g class="kp kp-pedal" data-p="hhp"><rect x="30" y="262" width="30" height="14" rx="4"/><text x="45" y="294">педаль</text>${kitFoot(45, 262)}</g>
    ${drum('kick', 210, 168, 70, 22, 70, 'Бочка', 290)}
    <g class="kp kp-pedal" data-p="kick" aria-hidden="true"><rect x="196" y="262" width="30" height="14" rx="4"/>${kitFoot(211, 262)}</g>
    ${drum('tom1', 165, 116, 30, 11, 28, 'Том 1', 104 - 8)}
    ${drum('tom2', 256, 116, 32, 12, 30, 'Том 2', 104 - 8)}
    ${drum('snare', 105, 190, 40, 13, 24, 'Малый')}
    ${drum('floor', 330, 196, 44, 15, 50, 'Напольный', 284)}
  </svg>`;
}
