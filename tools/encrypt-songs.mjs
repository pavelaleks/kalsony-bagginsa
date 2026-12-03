// Шифрует табы группы паролем, чтобы их можно было держать в публичном репозитории.
// Берёт songs/private/index.json + файлы, пишет songs/band/*.enc и songs/band/index.json.
//
//   BAND_PASSWORD='пароль группы' node tools/encrypt-songs.mjs
//
// Пароль нигде не сохраняется. Участники получают ссылку-приглашение .../#/join/<пароль> (или вводят пароль один раз).
// Сменить пароль: удалить songs/band/meta.json и запустить скрипт с новым паролем.
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, unlinkSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pass = (process.env.BAND_PASSWORD || '').trim();
if (!pass || pass.length < 6) {
  console.error('Укажите пароль группы (минимум 6 символов): BAND_PASSWORD=... node tools/encrypt-songs.mjs');
  process.exit(1);
}
const { subtle } = globalThis.crypto;
// Ключ группы — 25 случайных символов (~128 бит): подобрать нельзя при любом числе итераций,
// а 600 тыс. итераций на старых телефонах и во встроенных браузерах считаются 20+ секунд.
const ITER = 20000;
const outDir = join(root, 'songs', 'band');
mkdirSync(outDir, { recursive: true });

// соль постоянная для группы: тогда один и тот же пароль открывает все песни
const metaPath = join(outDir, 'meta.json');
let meta = existsSync(metaPath) ? JSON.parse(readFileSync(metaPath, 'utf8')) : null;
const salt = meta ? Buffer.from(meta.salt, 'base64') : crypto.getRandomValues(new Uint8Array(16));
const baseKey = await subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
const key = await subtle.deriveKey({ name: 'PBKDF2', salt, iterations: meta?.iter ?? ITER, hash: 'SHA-256' }, baseKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
const enc = async (bytes) => {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv); out.set(ct, 12);
  return out;
};
if (meta) {
  // проверяем, что пароль тот же, что у уже зашифрованных песен
  const chk = Buffer.from(meta.check, 'base64');
  try {
    await subtle.decrypt({ name: 'AES-GCM', iv: chk.subarray(0, 12) }, key, chk.subarray(12));
  } catch {
    console.error('Пароль не совпадает с паролем уже зашифрованных песен (songs/band/meta.json).');
    process.exit(1);
  }
} else {
  meta = { v: 1, kdf: 'PBKDF2-SHA256', iter: ITER, salt: Buffer.from(salt).toString('base64'), check: Buffer.from(await enc(new TextEncoder().encode('kalsony-ok'))).toString('base64') };
  writeFileSync(metaPath, JSON.stringify(meta, null, 2) + '\n');
}

const list = JSON.parse(readFileSync(join(root, 'songs', 'private', 'index.json'), 'utf8'));
// песни, добавленные руководителем с телефона (их нет в songs/private) — сохраняем как есть
const prevPath = join(outDir, 'index.json');
const prev = existsSync(prevPath) ? JSON.parse(readFileSync(prevPath, 'utf8')) : [];
const privateIds = new Set(list.map((s) => s.id));
const fromPhone = prev.filter((e) => !privateIds.has(e.id) && existsSync(join(root, e.file)));
const index = [];
const keep = new Set(fromPhone.map((e) => e.file.split('/').pop())); // удаляем только устаревшие *.enc; json и песни с телефона не трогаем
for (const s of list) {
  const bytes = readFileSync(join(root, s.file));
  const name = `${s.id}.enc`;
  writeFileSync(join(outDir, name), await enc(bytes));
  keep.add(name);
  const { file, format, ...rest } = s;
  index.push({ ...rest, file: `songs/band/${name}`, format: 'binary', encrypted: true });
  console.log('зашифровано:', s.title, `(${bytes.length} байт)`);
}
for (const f of readdirSync(outDir)) if (f.endsWith('.enc') && !keep.has(f)) unlinkSync(join(outDir, f));
index.push(...fromPhone);
if (fromPhone.length) console.log('песни с телефона руководителя сохранены:', fromPhone.length);
writeFileSync(join(outDir, 'index.json'), JSON.stringify(index, null, 2) + '\n');
console.log('готово:', index.length, 'песен → songs/band/');
