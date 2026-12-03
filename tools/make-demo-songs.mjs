// Генератор учебных демо-аранжировок в формате alphaTex.
// Это НЕ оригинальные табы песен: только аккордовая сетка (её можно свободно
// использовать) + простые учебные партии для каждого инструмента.
// Настоящие табы скачивайте с Songsterr (Guitar Pro файл) и импортируйте в приложение.
//
// Запуск: node tools/make-demo-songs.mjs  -> пишет songs/*.tex и songs/index.json
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// Аппликатуры: строка 1 = тонкая (high E) ... строка 6 = толстая (low E). -1 = не играть.
const GUITAR = {
  Em: [0, 0, 0, 2, 2, 0],
  C: [0, 1, 0, 2, 3, -1],
  G: [3, 0, 0, 0, 2, 3],
  D: [2, 3, 2, 0, -1, -1],
  'D/F#': [2, 3, 2, 0, -1, 2],
  Am: [0, 1, 2, 2, 0, -1],
  Dm: [1, 3, 2, 0, -1, -1],
  F: [1, 1, 2, 3, 3, 1],
  E: [0, 0, 1, 2, 2, 0],
};
// Бас: [лад, струна] (струна 1 = G, 4 = E)
const BASS_ROOT = {
  Em: [0, 4], C: [3, 3], G: [3, 4], D: [0, 2], 'D/F#': [2, 4], Am: [0, 3], Dm: [0, 2], F: [1, 4], E: [0, 4],
};
// Клавиши: аккорд в правой руке
const KEYS = {
  Em: ['E4', 'G4', 'B4'], C: ['E4', 'G4', 'C5'], G: ['D4', 'G4', 'B4'], D: ['D4', 'F#4', 'A4'], 'D/F#': ['D4', 'F#4', 'A4'],
  Am: ['E4', 'A4', 'C5'], Dm: ['D4', 'F4', 'A4'], F: ['F4', 'A4', 'C5'], E: ['E4', 'G#4', 'B4'],
};
const KEYS_BASS = { Em: 'E3', C: 'C3', G: 'G2', D: 'D3', 'D/F#': 'F#2', Am: 'A2', Dm: 'D3', F: 'F2', E: 'E3' };

const chordTex = (name) => `(${GUITAR[name].map((f, i) => (f < 0 ? null : `${f}.${i + 1}`)).filter(Boolean).join(' ')})`;

function rhythmBar(ch, style) {
  const c = chordTex(ch);
  if (style === 'soft') return `:2 ${c}{ch "${ch}" bd} :4 ${c}{bd} ${c}{bu} |`;
  // Д — Д В — В Д В
  return `:4 ${c}{ch "${ch}" bd} :8 ${c}{bd} ${c}{bu} r ${c}{bu} ${c}{bd} ${c}{bu} |`;
}
function leadBar(ch, mode) {
  if (mode === 'rest') return `:1 r |`;
  // арпеджио по нотам аккорда на струнах 4-3-2-1
  const s = GUITAR[ch];
  const pick = [4, 3, 2, 1, 2, 3, 2, 1].map((st) => (s[st - 1] < 0 ? `${s[2]}.3` : `${s[st - 1]}.${st}`));
  if (mode === 'long') return `:2 ${pick[0]}{ch "${ch}"} ${pick[3]} |`;
  return `:8 ${pick.map((p, i) => (i === 0 ? `${p}{ch "${ch}"}` : p)).join(' ')} |`;
}
function bassBar(ch, mode) {
  const [f, s] = BASS_ROOT[ch];
  if (mode === 'whole') return `:1 ${f}.${s}{ch "${ch}"} |`;
  if (mode === 'quarter') return `:4 ${f}.${s}{ch "${ch}"} ${f}.${s} ${f}.${s} ${f}.${s} |`;
  return `:8 ${Array(8).fill(`${f}.${s}`).map((n, i) => (i === 0 ? `${n}{ch "${ch}"}` : n)).join(' ')} |`;
}
function keysBar(ch, mode) {
  const notes = KEYS[ch].join(' ');
  if (mode === 'rest') return `:1 r |`;
  if (mode === 'pulse') return `:4 (${KEYS_BASS[ch]} ${notes}) (${notes}) (${notes}) (${notes}) |`;
  return `:1 (${KEYS_BASS[ch]} ${notes}) |`;
}
// Ударные (General MIDI): 36 бочка, 38 малый, 42 хэт закрытый, 46 открытый, 49 крэш, 51 райд, 45 том
function drumBar(mode, { first = false, fill = false } = {}) {
  if (mode === 'none') return `:1 r |`;
  if (mode === 'intro') return `:4 ${first ? '(49 36)' : '(42 36)'} 42 (42 38) 42 |`;
  if (fill) return `:8 (42 36) 42 (42 38) 42 :16 38 38 45 45 :8 (38 36) (45) |`;
  const ride = mode === 'chorus' ? 46 : 42;
  const one = first ? `(49 36)` : `(${ride} 36)`;
  return `:8 ${one} ${ride} (${ride} 38) ${ride} (${ride} 36) (${ride} 36) (${ride} 38) ${ride} |`;
}

function buildSong(song) {
  const bars = [];
  for (const sec of song.sections) {
    for (let r = 0; r < sec.repeat; r++) {
      sec.chords.forEach((ch, i) => bars.push({ ch, sec, first: r === 0 && i === 0, last: r === sec.repeat - 1 && i === sec.chords.length - 1 }));
    }
  }
  const sectionMark = (b) => (b.first ? `\\section "${b.sec.name}" ` : '');
  const t = [];
  t.push(`\\title "${song.title}"`);
  t.push(`\\subtitle "${song.subtitle}"`);
  t.push(`\\artist "${song.artist}"`);
  t.push(`\\tempo ${song.tempo}`);
  t.push(`\\ts 4 4`);
  for (const [name, arr] of Object.entries(GUITAR)) if (song.used.includes(name)) {
    // объявления аккордов добавляем внутри каждого гитарного трека ниже
  }
  const chordDefs = song.used.map((n) => `\\chord "${n}" ${GUITAR[n].map((f) => (f < 0 ? 'x' : f)).join(' ')}`).join('\n');

  t.push(`\\track "Ритм-гитара" "Ритм"`);
  t.push(`\\staff {tabs}`);
  t.push(`\\instrument 25`);
  t.push(chordDefs);
  t.push(bars.map((b) => sectionMark(b) + rhythmBar(b.ch, b.sec.rhythm)).join('\n'));

  t.push(`\\track "Соло-гитара (овердрайв)" "Соло"`);
  t.push(`\\staff {tabs}`);
  t.push(`\\instrument 29`);
  t.push(chordDefs);
  t.push(bars.map((b) => leadBar(b.ch, b.sec.lead)).join('\n'));

  t.push(`\\track "Бас-гитара" "Бас"`);
  t.push(`\\staff {tabs}`);
  t.push(`\\instrument 33`);
  t.push(`\\tuning G2 D2 A1 E1`);
  t.push(bars.map((b) => bassBar(b.ch, b.sec.bass)).join('\n'));

  t.push(`\\track "Ударные" "Барабаны"`);
  t.push(`\\instrument percussion`);
  t.push(`\\staff {score}`);
  t.push(`\\articulation defaults`);
  t.push(bars.map((b) => drumBar(b.sec.drums, { first: b.first, fill: b.last && b.sec.drums !== 'none' && b.sec.drums !== 'intro' })).join('\n'));

  t.push(`\\track "Клавиши" "Клавиши"`);
  t.push(`\\staff {score}`);
  t.push(`\\instrument 0`);
  t.push(bars.map((b) => keysBar(b.ch, b.sec.keys)).join('\n'));
  return t.join('\n') + '\n';
}

const songs = [
  {
    id: 'zombie',
    file: 'zombie-demo.tex',
    songsterr: 'https://www.songsterr.com/a/wsa/cranberries-zombie-tab-s431',
    title: 'Zombie',
    artist: 'The Cranberries',
    subtitle: 'Учебная аранжировка по аккордам (не оригинальный таб)',
    tempo: 84,
    key: 'Em',
    used: ['Em', 'C', 'G', 'D/F#'],
    sections: [
      { name: 'Вступление', repeat: 1, chords: ['Em', 'C', 'G', 'D/F#'], rhythm: 'soft', lead: 'long', bass: 'whole', drums: 'intro', keys: 'rest' },
      { name: 'Куплет', repeat: 2, chords: ['Em', 'C', 'G', 'D/F#'], rhythm: 'soft', lead: 'rest', bass: 'quarter', drums: 'verse', keys: 'pad' },
      { name: 'Припев', repeat: 2, chords: ['Em', 'C', 'G', 'D/F#'], rhythm: 'drive', lead: 'arp', bass: 'eighth', drums: 'chorus', keys: 'pulse' },
      { name: 'Проигрыш', repeat: 1, chords: ['Em', 'C', 'G', 'D/F#'], rhythm: 'drive', lead: 'arp', bass: 'eighth', drums: 'chorus', keys: 'pad' },
    ],
  },
  {
    id: 'spokoynaya-noch',
    file: 'spokoynaya-noch-demo.tex',
    songsterr: 'https://www.songsterr.com/a/wsa/tab-s6711t2',
    title: 'Спокойная ночь',
    artist: 'Кино',
    subtitle: 'Учебная аранжировка по аккордам (упрощённо, сверьте с табом)',
    tempo: 100,
    key: 'Am',
    used: ['Am', 'G', 'Dm', 'F', 'C', 'E'],
    sections: [
      { name: 'Вступление', repeat: 1, chords: ['Am', 'G', 'Dm', 'Am'], rhythm: 'soft', lead: 'arp', bass: 'whole', drums: 'intro', keys: 'rest' },
      { name: 'Куплет', repeat: 2, chords: ['Am', 'G', 'Dm', 'Am'], rhythm: 'drive', lead: 'rest', bass: 'eighth', drums: 'verse', keys: 'pad' },
      { name: 'Припев', repeat: 2, chords: ['F', 'C', 'Am', 'E'], rhythm: 'drive', lead: 'arp', bass: 'eighth', drums: 'chorus', keys: 'pulse' },
      { name: 'Проигрыш', repeat: 1, chords: ['Am', 'G', 'Dm', 'Am'], rhythm: 'drive', lead: 'arp', bass: 'eighth', drums: 'chorus', keys: 'pad' },
    ],
  },
];

mkdirSync(join(root, 'songs'), { recursive: true });
const index = [];
for (const s of songs) {
  writeFileSync(join(root, 'songs', s.file), buildSong(s));
  index.push({ id: s.id, title: s.title, artist: s.artist, file: `songs/${s.file}`, format: 'tex', tempo: s.tempo, key: s.key, demo: true, note: s.subtitle, songsterr: s.songsterr });
}
writeFileSync(join(root, 'songs', 'demo-index.json'), JSON.stringify(index, null, 2) + '\n'); // демо в список не попадают
console.log('ok', index.map((i) => i.file));
