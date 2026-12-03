// Расшифровка табов группы паролем (AES-GCM, ключ из пароля через PBKDF2) — прямо в браузере.
const PASS_KEY = 'kb-band-pass';
let meta = null;
let key = null;

async function getMeta(fresh = false) {
  if (!meta || fresh) {
    // fresh: в обход всех кэшей — если ключ группы недавно сменили, а у телефона старые данные
    const r = await fetch('songs/band/meta.json', { cache: fresh ? 'reload' : 'no-cache' });
    if (!r.ok) throw new Error('нет songs/band/meta.json');
    meta = await r.json();
  }
  return meta;
}
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(pass) {
  const m = meta || (await getMeta());
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(m.salt), iterations: m.iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
}
async function open(k, bytes) {
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12) }, k, bytes.subarray(12));
}

// Проверяет пароль и запоминает его на этом устройстве
export async function unlock(pass) {
  // принимаем и сам ключ, и целую ссылку-приглашение (…/#/join/<ключ>) — удобно вставить из Telegram
  pass = String(pass || '').trim();
  const m = /#\/join\/([^\s?#]+)/.exec(pass);
  if (m) pass = decodeURIComponent(m[1]);
  if (!pass) return false;
  for (const fresh of [false, true]) {
    try {
      if (fresh) await getMeta(true);
      else await getMeta();
      const k = await derive(pass);
      await open(k, b64(meta.check));
      key = k;
      localStorage.setItem(PASS_KEY, pass);
      localStorage.removeItem(PENDING_KEY);
      return true;
    } catch {
      // первая попытка могла взять устаревшие данные ключа — повторяем со свежими
    }
  }
  return false;
}
// Ключ из ссылки-приглашения запоминаем сразу (даже если сейчас нет интернета) и проверяем позже
const PENDING_KEY = 'kb-band-pending';
export function rememberInvite(pass) {
  if (pass) localStorage.setItem(PENDING_KEY, pass);
}
export const pendingInvite = () => localStorage.getItem(PENDING_KEY) || '';
export async function isUnlocked() {
  if (key) return true;
  const saved = localStorage.getItem(PASS_KEY) || localStorage.getItem(PENDING_KEY);
  if (!saved) return false;
  try {
    return await unlock(saved);
  } catch {
    return false;
  }
}
export function lock() {
  key = null;
  localStorage.removeItem(PASS_KEY);
}
export async function decryptFile(url) {
  if (!(await isUnlocked())) throw new Error('Нужен пароль группы');
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Файл не найден (${r.status})`);
  return open(key, new Uint8Array(await r.arrayBuffer()));
}
