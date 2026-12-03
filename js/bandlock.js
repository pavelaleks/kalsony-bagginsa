// Расшифровка табов группы ключом (AES-GCM, ключ из пароля через PBKDF2) — прямо в браузере.
// Медленный PBKDF2 считается один раз: готовый ключ запоминается на устройстве, следующие запуски мгновенные.
const PASS_KEY = 'kb-band-pass';
const RAW_KEY = 'kb-band-k';
const PENDING_KEY = 'kb-band-pending';
let meta = null;
let key = null;
let unlocking = null; // одна проверка за раз, даже если её одновременно просят список песен и плеер
export let lastError = ''; // 'offline' | 'wrong' | 'nodata' — чтобы показать понятную причину

async function getMeta(fresh = false) {
  if (!meta || fresh) {
    // fresh: в обход всех кэшей — если ключ группы недавно сменили, а у телефона старые данные
    const r = await fetch('songs/band/meta.json', { cache: fresh ? 'reload' : 'no-cache' });
    if (!r.ok) throw new Error('nodata');
    meta = await r.json();
  }
  return meta;
}
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const toB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));

async function derive(pass) {
  const m = meta || (await getMeta());
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(m.salt), iterations: m.iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, true, ['decrypt']);
}
async function open(k, bytes) {
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12) }, k, bytes.subarray(12));
}
async function remember(k, pass) {
  key = k;
  if (pass) localStorage.setItem(PASS_KEY, pass);
  localStorage.removeItem(PENDING_KEY);
  try {
    localStorage.setItem(RAW_KEY, JSON.stringify({ salt: meta.salt, check: meta.check, k: toB64(await crypto.subtle.exportKey('raw', k)) }));
  } catch {}
}
// Быстрый путь: готовый ключ, сохранённый при прошлом входе
async function tryRawKey() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(RAW_KEY) || 'null'); } catch {}
  if (!saved) return false;
  // проверяем без интернета — по сохранённой контрольной метке
  const k = await crypto.subtle.importKey('raw', b64(saved.k), { name: 'AES-GCM' }, true, ['decrypt']);
  await open(k, b64(saved.check || (await getMeta()).check));
  key = k;
  return true;
}

// Проверяет ключ/ссылку и запоминает на этом устройстве
export async function unlock(pass) {
  // принимаем и сам ключ, и целую ссылку-приглашение (…/#/join/<ключ>) — удобно вставить из Telegram
  pass = String(pass || '').trim();
  const m = /#\/join\/([^\s?#]+)/.exec(pass);
  if (m) pass = decodeURIComponent(m[1]);
  if (!pass) { lastError = 'wrong'; return false; }
  lastError = '';
  for (const fresh of [false, true]) {
    try {
      await getMeta(fresh);
    } catch {
      lastError = navigator.onLine ? 'nodata' : 'offline';
      continue;
    }
    try {
      const k = await derive(pass);
      await open(k, b64(meta.check));
      await remember(k, pass);
      lastError = '';
      return true;
    } catch {
      lastError = 'wrong'; // первая попытка могла взять устаревшие данные ключа — повторяем со свежими
    }
  }
  return false;
}
export function rememberInvite(pass) {
  if (pass) localStorage.setItem(PENDING_KEY, pass);
}
export const bandPass = () => localStorage.getItem(PASS_KEY) || '';
export const pendingInvite = () => localStorage.getItem(PENDING_KEY) || '';
export function isUnlocked() {
  if (key) return Promise.resolve(true);
  if (!unlocking) {
    unlocking = (async () => {
      try {
        if (await tryRawKey()) return true;
      } catch {}
      const saved = localStorage.getItem(PASS_KEY) || localStorage.getItem(PENDING_KEY);
      if (!saved) return false;
      try {
        return await unlock(saved);
      } catch {
        return false;
      }
    })().finally(() => { unlocking = null; });
  }
  return unlocking;
}
export function lock() {
  key = null;
  localStorage.removeItem(PASS_KEY);
  localStorage.removeItem(RAW_KEY);
}
export async function decryptFile(url) {
  if (!(await isUnlocked())) throw new Error('Нужен ключ группы — откройте ссылку-приглашение');
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Файл не найден (${r.status})`);
  const bytes = new Uint8Array(await r.arrayBuffer());
  try {
    return await open(key, bytes);
  } catch {}
  // в памяти телефона могла остаться старая копия файла — берём свежую из сети
  const fresh = new Uint8Array(await (await fetch(url, { cache: 'reload' })).arrayBuffer());
  try {
    const out = await open(key, fresh);
    caches.open('kb-songs').then((c) => c.put(url, new Response(fresh))).catch(() => {});
    return out;
  } catch {}
  // ключ группы перевыпустили: забываем готовый ключ и проверяем заново по сохранённой ссылке
  key = null;
  localStorage.removeItem(RAW_KEY);
  meta = null;
  await getMeta(true).catch(() => {});
  if (!(await isUnlocked())) throw new Error('Ключ группы сменился — откройте новую ссылку-приглашение');
  return open(key, fresh);
}

// Режим руководителя: зашифровать файл песни ключом группы (тем же, что открывает табы)
export async function encryptForBand(bytes) {
  if (!(await isUnlocked())) throw new Error('Сначала откройте табы группы ссылкой-приглашением');
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(RAW_KEY) || 'null'); } catch {}
  if (!saved?.k) throw new Error('Нет ключа группы на этом устройстве — откройте ссылку-приглашение ещё раз');
  const k = await crypto.subtle.importKey('raw', b64(saved.k), { name: 'AES-GCM' }, false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, bytes));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv); out.set(ct, 12);
  return out;
}
