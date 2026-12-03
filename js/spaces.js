// Личные пространства: песни «только для меня» и для отдельных людей вне группы (например, дочери).
// У каждого пространства свой случайный ключ AES-GCM. Ссылка-приглашение: #/join/s.<id>.<ключ>.
// В репозитории лежат только зашифрованные файлы: songs/s/<id>/index.enc (список песен) и songs/s/<id>/<песня>.enc.
// Сейф руководителя songs/s/vault.enc (зашифрован его личным ключом) хранит всех людей и их ссылки —
// открыв свою мастер-ссылку на новом телефоне, руководитель восстанавливает все приглашения.
const KEYS = 'kb-keys';
const ME = 'kb-me-space';
export const VAULT = 'songs/s/vault.enc';

export const getKeys = () => { try { return JSON.parse(localStorage.getItem(KEYS) || '{}'); } catch { return {}; } };
const setKeys = (k) => localStorage.setItem(KEYS, JSON.stringify(k));
export const hasSpaces = () => Object.keys(getKeys()).length > 0;
export const mySpace = () => localStorage.getItem(ME) || '';
export function addKey(space, key) { const k = getKeys(); k[space] = key; setKeys(k); }
export function dropKey(space) { const k = getKeys(); delete k[space]; setKeys(k); }
export const setMySpace = (s) => localStorage.setItem(ME, s);

const b64u = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
export const newId = () => [...crypto.getRandomValues(new Uint8Array(5))].map((b) => b.toString(16).padStart(2, '0')).join('');
export const newKey = () => b64u(crypto.getRandomValues(new Uint8Array(32)));
export const inviteCode = (space, key) => `s.${space}.${key}`;
export const inviteLink = (space, key) => `${location.origin}${location.pathname}#/join/${inviteCode(space, key)}`;

// «s.<id>.<ключ>» или целая ссылка с ним → { space, key }
export function parseInvite(text) {
  const t = String(text || '').trim();
  const m = /(?:^|#\/join\/)s\.([0-9a-f]{6,16})\.([A-Za-z0-9_-]{40,})/.exec(t);
  return m ? { space: m[1], key: m[2] } : null;
}

const cryptoKey = (key, use) => crypto.subtle.importKey('raw', unb64u(key), { name: 'AES-GCM' }, false, [use]);
export async function encryptWith(key, bytes) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await cryptoKey(key, 'encrypt'), bytes));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv); out.set(ct, 12);
  return out;
}
export async function decryptWith(key, bytes) {
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12) }, await cryptoKey(key, 'decrypt'), bytes.subarray(12));
}
export const encJson = (key, obj) => encryptWith(key, new TextEncoder().encode(JSON.stringify(obj)));
export const decJson = async (key, bytes) => JSON.parse(new TextDecoder().decode(await decryptWith(key, bytes)));

async function fetchBytes(url, fresh) {
  const r = await fetch(url, { cache: fresh ? 'reload' : 'no-cache' });
  if (!r.ok) throw Object.assign(new Error('nofile'), { status: r.status });
  return new Uint8Array(await r.arrayBuffer());
}

// Сейф руководителя: подтягиваем ключи людей, добавленных с другого устройства
let vaultSynced = false;
async function syncVault() {
  const me = mySpace();
  if (!me || vaultSynced) return;
  try {
    const v = await decJson(getKeys()[me], await fetchBytes(VAULT));
    (v.people || []).forEach((p) => addKey(p.space, p.key));
    vaultSynced = true;
  } catch {}
}

// Песни всех пространств, ключи которых есть на этом устройстве
export async function loadSpaceSongs() {
  await syncVault();
  const keys = getKeys();
  const me = mySpace();
  const lists = await Promise.all(Object.entries(keys).map(async ([space, key]) => {
    try {
      let idx;
      try { idx = await decJson(key, await fetchBytes(`songs/s/${space}/index.enc`)); }
      catch (e) { if (e.status) throw e; idx = await decJson(key, await fetchBytes(`songs/s/${space}/index.enc`, true)); }
      const spaceName = space === me ? 'Только я' : idx.name || 'Личные';
      return (idx.songs || []).map((s) => ({ ...s, id: `p-${space}-${s.id}`, sid: s.id, space, spaceName, personal: true, format: 'binary' }));
    } catch { return []; }
  }));
  return lists.flat();
}

export async function decryptSpaceFile(space, url) {
  const key = getKeys()[space];
  if (!key) throw new Error('Нет ключа — откройте свою ссылку-приглашение');
  try { return await decryptWith(key, await fetchBytes(url)); }
  catch { return decryptWith(key, await fetchBytes(url, true)); }
}

// Принять личную ссылку: запомнить ключ, проверить его, узнать — не мастер-ссылка ли это руководителя
export async function joinSpace(inv) {
  addKey(inv.space, inv.key);
  let ok = null;
  try { await decJson(inv.key, await fetchBytes(`songs/s/${inv.space}/index.enc`, true)); ok = true; }
  catch (e) { ok = e.status ? false : null; } // null — нет сети, проверим позже
  try {
    const v = await decJson(inv.key, await fetchBytes(VAULT, true));
    if (v.me === inv.space) {
      setMySpace(inv.space);
      (v.people || []).forEach((p) => addKey(p.space, p.key));
      vaultSynced = true;
      return { ok: true, master: true, people: (v.people || []).length };
    }
  } catch {}
  if (ok === false) dropKey(inv.space);
  return { ok, master: false };
}
