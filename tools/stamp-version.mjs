// Ставит общую метку версии на все скрипты и стили в index.html (import map + ?v=…).
// Зачем: GitHub Pages кэширует каждый файл до 10 минут, и без метки браузер может взять
// новый app.js вместе со старым bandlock.js — приложение сломается. С меткой файлы
// обновляются одним комплектом. Запускать перед каждым коммитом:  node tools/stamp-version.mjs
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const js = readdirSync(join(root, 'js')).filter((f) => f.endsWith('.js')).sort();
const h = createHash('sha1');
for (const f of [...js.map((f) => 'js/' + f), 'css/app.css']) h.update(readFileSync(join(root, f)));
const v = h.digest('hex').slice(0, 10);

let html = readFileSync(join(root, 'index.html'), 'utf8');
const map = { imports: Object.fromEntries(js.map((f) => [`./js/${f}`, `./js/${f}?v=${v}`])) };
const block = `<script type="importmap">${JSON.stringify(map)}</script>`;
html = html.replace(/\s*<script type="importmap">[\s\S]*?<\/script>/, '');
html = html.replace(/<script type="module" src="js\/app\.js[^"]*"><\/script>/, `${block}\n  <script type="module" src="js/app.js?v=${v}"></script>`);
html = html.replace(/href="css\/app\.css[^"]*"/, `href="css/app.css?v=${v}"`);
writeFileSync(join(root, 'index.html'), html);
// офлайн-кэш: новое имя = браузер заново скачает весь комплект новой версии, старый удалит
const sw = readFileSync(join(root, 'sw.js'), 'utf8');
writeFileSync(join(root, 'sw.js'), sw.replace(/const CACHE = '[^']*';/, `const CACHE = 'kb-${v}';`));
console.log('версия', v);
