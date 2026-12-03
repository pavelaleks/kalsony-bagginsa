import { hasSpaces, loadSpaceSongs } from './spaces.js';
// Хранение: импортированные файлы — IndexedDB, настройки и прогресс — localStorage.

const DB_NAME = 'kb-band';
let dbp = null;
function db() {
  if (!dbp) {
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open(DB_NAME, 2);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('files')) d.createObjectStore('files', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('recs')) d.createObjectStore('recs', { keyPath: 'id' });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  return dbp;
}
async function tx(mode, fn, store = 'files') {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode);
    const st = t.objectStore(store);
    const out = fn(st);
    t.oncomplete = () => res(out && 'result' in out ? out.result : undefined);
    t.onerror = () => rej(t.error);
  });
}
export const files = {
  put: (rec) => tx('readwrite', (s) => s.put(rec)),
  get: (id) => tx('readonly', (s) => s.get(id)),
  all: () => tx('readonly', (s) => s.getAll()),
  del: (id) => tx('readwrite', (s) => s.delete(id)),
};
// Записи (дубли) поверх минуса
export const recs = {
  put: (rec) => tx('readwrite', (s) => s.put(rec), 'recs'),
  all: () => tx('readonly', (s) => s.getAll(), 'recs'),
  del: (id) => tx('readwrite', (s) => s.delete(id), 'recs'),
};

// ---------- localStorage state ----------
const KEY = 'kb-state-v1';
const defaults = () => ({
  profile: { name: '', role: 'rhythm', dailyGoal: 20 },
  songs: {}, // songId -> { roles: {trackIndex: role}, readiness: {role: 0..4}, bestSpeed: {role: pct}, minutes: {role: n}, songsterr: '', notes: '' }
  days: {}, // 'YYYY-MM-DD' -> minutes (float)
  quiz: { best: 0, bestBass: 0, total: 0 },
  changes: {}, // 'Am-C' -> best per minute
  drums: { minutes: 0, bestTempo: {} },
  badges: {},
  setlist: [],
});
let state = null;
// старые сохранения могут не содержать новых вложенных полей — дополняем их значениями по умолчанию
function mergeDefaults(saved) {
  const d = defaults();
  const out = Object.assign(d, saved);
  for (const k of ['profile', 'quiz', 'drums']) out[k] = Object.assign(defaults()[k], saved?.[k] || {});
  out.drums.bestTempo ||= {};
  return out;
}
export function getState() {
  if (!state) {
    try {
      state = mergeDefaults(JSON.parse(localStorage.getItem(KEY) || '{}'));
    } catch {
      state = defaults();
    }
  }
  return state;
}
let saveT = null;
export function save() {
  clearTimeout(saveT);
  saveT = setTimeout(() => localStorage.setItem(KEY, JSON.stringify(state)), 200);
}
export function songState(id) {
  const s = getState();
  s.songs[id] ||= { roles: {}, readiness: {}, bestSpeed: {}, minutes: {}, songsterr: '', notes: '' };
  return s.songs[id];
}
export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function addMinutes(min, songId, role) {
  const s = getState();
  const k = today();
  s.days[k] = (s.days[k] || 0) + min;
  if (songId) {
    const ss = songState(songId);
    ss.minutes[role] = (ss.minutes[role] || 0) + min;
  }
  save();
  window.dispatchEvent(new CustomEvent('kb:progress'));
}
export function streak() {
  const s = getState();
  let n = 0;
  const d = new Date();
  // сегодня ещё может быть 0 — тогда считаем со вчера
  if (!(s.days[today(d)] >= 1)) d.setDate(d.getDate() - 1);
  while (s.days[today(d)] >= 1) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}
export function exportState() {
  return JSON.stringify(getState(), null, 2);
}
export function importState(json) {
  const incoming = JSON.parse(json);
  state = mergeDefaults(incoming);
  localStorage.setItem(KEY, JSON.stringify(state));
}

export const ROLES = [
  { id: 'rhythm', name: 'Ритм-гитара', short: 'Ритм' },
  { id: 'lead', name: 'Соло-гитара', short: 'Соло' },
  { id: 'bass', name: 'Бас', short: 'Бас' },
  { id: 'drums', name: 'Барабаны', short: 'Барабаны' },
  { id: 'keys', name: 'Клавиши', short: 'Клавиши' },
  { id: 'vocals', name: 'Вокал', short: 'Вокал' },
];

// Состав группы и распределение партий по песням
let lineupP = null;
export function setLineupCache(obj) {
  lineupP = Promise.resolve(obj);
}
export function loadLineup() {
  lineupP ||= fetch('songs/band/lineup.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : { members: [], songs: {} })).catch(() => ({ members: [], songs: {} }));
  return lineupP;
}

// Каталог песен: личный (songs/private, вне git) + табы группы (songs/band, зашифрованы) + открытые (songs/index.json)
export async function loadCatalog() {
  const get = async (u) => {
    try {
      const r = await fetch(u, { cache: 'no-cache' });
      return r.ok ? await r.json() : [];
    } catch {
      return [];
    }
  };
  const [pub, band, priv, mine] = await Promise.all([get('songs/index.json'), get('songs/band/index.json'), get('songs/private/index.json'), hasSpaces() ? loadSpaceSongs() : []]);
  // одна и та же песня может быть и в личной папке (без шифрования), и в общей зашифрованной — берём первую
  const seen = new Set();
  return [...priv, ...band, ...pub, ...mine].filter((s) => !seen.has(s.id) && seen.add(s.id));
}
export const roleName = (id) => ROLES.find((r) => r.id === id)?.name || id;
export const READINESS = ['не начинал', 'разбираю', 'медленно', 'в темпе', 'на сцене'];

export function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), 2200);
}
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
