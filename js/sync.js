// Общий прогресс группы через Supabase (бесплатный тариф). Без настройки модуль молчит.
import { getState, save, streak, today } from './store.js';

const cfg = () => getState().sync || {};
export const syncReady = () => {
  const c = cfg();
  return !!(c.url && c.key && c.band && c.member);
};
const headers = () => ({
  apikey: cfg().key,
  Authorization: `Bearer ${cfg().key}`,
  'Content-Type': 'application/json',
});
const base = () => cfg().url.replace(/\/+$/, '') + '/rest/v1/members';

function mySummary() {
  const s = getState();
  const days = {};
  for (let i = 0; i < 14; i++) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const k = today(d);
    if (s.days[k]) days[k] = Math.round(s.days[k] * 10) / 10;
  }
  const songs = {};
  for (const [id, ss] of Object.entries(s.songs)) {
    songs[id] = { readiness: ss.readiness || {}, bestSpeed: ss.bestSpeed || {}, minutes: Object.fromEntries(Object.entries(ss.minutes || {}).map(([k, v]) => [k, Math.round(v)])) };
  }
  return { role: s.profile.role, streak: streak(), days, songs, quiz: s.quiz, changes: s.changes, badges: Object.keys(s.badges || {}) };
}

export async function push() {
  if (!syncReady()) return false;
  const c = cfg();
  const body = [{ band: c.band, member: c.member, role: getState().profile.role, data: mySummary(), updated_at: new Date().toISOString() }];
  const r = await fetch(base(), { method: 'POST', headers: { ...headers(), Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${await r.text()}`);
  return true;
}

export async function pull() {
  if (!syncReady()) return null;
  const r = await fetch(`${base()}?band=eq.${encodeURIComponent(cfg().band)}&select=member,role,data,updated_at`, { headers: headers() });
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${await r.text()}`);
  const rows = await r.json();
  getState().bandCache = { at: Date.now(), rows };
  save();
  return rows;
}

// Готовность группы по песне: для каждой роли берём статус участника с этой ролью
export function bandReadiness(songId) {
  const rows = getState().bandCache?.rows || [];
  const out = {};
  for (const r of rows) {
    const lvl = r.data?.songs?.[songId]?.readiness?.[r.role];
    if (lvl != null) out[r.role] = Math.max(out[r.role] ?? 0, lvl);
  }
  return out;
}

export const weekMinutes = (days = {}) => {
  let n = 0;
  for (let i = 0; i < 7; i++) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    n += days[today(d)] || 0;
  }
  return n;
};

// автоматическая отправка после практики (не чаще раза в 20 секунд)
let t = null;
window.addEventListener('kb:progress', () => {
  if (!syncReady()) return;
  clearTimeout(t);
  t = setTimeout(() => push().catch(() => {}), 20000);
});
