// Настоящий PDF-файл из нот, нарисованных alphaTab на холстах (движок html5), — без системной печати.
// На iPhone системная печать из значка «Домой» часто не работает, а файл можно сохранить через «Поделиться».

// Холсты alphaTab (куски строк нот) раскладываем по листам A4 и рисуем каждый лист в JPEG
export function pagesFromSurface(surface, { scale = 2, ratio = 297 / 210 } = {}) {
  // offset* — раскладка без учёта transform (лист на телефоне показан уменьшенным)
  const pos = (el) => { let x = 0, y = 0; for (let e = el; e && e !== surface; e = e.offsetParent) { x += e.offsetLeft; y += e.offsetTop; } return { x, y }; };
  const parts = [...surface.querySelectorAll('canvas')].map((c) => ({ c, ...pos(c), w: c.offsetWidth, h: c.offsetHeight })).filter((p) => p.w > 0 && p.h > 0).sort((a, b) => a.y - b.y || a.x - b.x);
  if (!parts.length) return [];
  const W = Math.max(...parts.map((p) => p.x + p.w));
  const H = W * ratio;
  // строки нот (куски с одинаковым верхом) не разрываем между листами
  const rows = [];
  for (const p of parts) {
    const row = rows.find((r) => Math.abs(r.y - p.y) < 2);
    if (row) { row.parts.push(p); row.b = Math.max(row.b, p.y + p.h); } else rows.push({ y: p.y, b: p.y + p.h, parts: [p] });
  }
  const pages = [];
  let page = null;
  for (const row of rows) {
    if (!page || row.b - page.top > H) page = (pages.push({ top: row.y, rows: [] }), pages[pages.length - 1]);
    page.rows.push(row);
  }
  return pages.map((pg) => {
    const cv = document.createElement('canvas');
    cv.width = Math.round(W * scale); cv.height = Math.round(H * scale);
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
    for (const row of pg.rows) for (const p of row.parts) ctx.drawImage(p.c, p.x * scale, (p.y - pg.top) * scale, p.w * scale, p.h * scale);
    return cv;
  });
}

const dataUrlBytes = (u) => Uint8Array.from(atob(u.split(',')[1]), (c) => c.charCodeAt(0));

// Простейший PDF: на каждой странице A4 — одна картинка JPEG с полями
export function canvasesToPdf(canvases, { margin = 28 } = {}) {
  const enc = new TextEncoder();
  const chunks = [];
  let len = 0;
  const offs = [];
  const put = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; chunks.push(b); len += b.length; };
  const obj = (n, body) => { offs[n] = len; put(`${n} 0 obj\n`); body(); put('\nendobj\n'); };
  const PW = 595.28, PH = 841.89;
  const n = canvases.length;
  // 1 — каталог, 2 — список страниц, далее на каждую страницу по 3 объекта: страница, содержимое, картинка
  put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1, () => put('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => put(`<< /Type /Pages /Count ${n} /Kids [${canvases.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`));
  canvases.forEach((cv, i) => {
    const p = 3 + i * 3, c = p + 1, im = p + 2;
    const jpg = dataUrlBytes(cv.toDataURL('image/jpeg', 0.88));
    const w = PW - margin * 2, h = Math.min(PH - margin * 2, (w * cv.height) / cv.width);
    const stream = `q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${margin} ${(PH - margin - h).toFixed(2)} cm /Im0 Do Q`;
    obj(p, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /XObject << /Im0 ${im} 0 R >> >> /Contents ${c} 0 R >>`));
    obj(c, () => put(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`));
    obj(im, () => {
      put(`<< /Type /XObject /Subtype /Image /Width ${cv.width} /Height ${cv.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`);
      put(jpg);
      put('\nendstream');
    });
  });
  const xref = len;
  const total = 3 + n * 3;
  let x = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let i = 1; i < total; i++) x += `${String(offs[i]).padStart(10, '0')} 00000 n \n`;
  put(x + `trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks, { type: 'application/pdf' });
}

// Отдать файл: на телефоне — через «Поделиться» (там «Сохранить в Файлы», AirDrop, мессенджеры), иначе — скачать
export async function saveFile(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ files: [file], title: name }); return 'shared'; }
    catch (e) { if (e.name === 'AbortError') return 'cancel'; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  return 'downloaded';
}
