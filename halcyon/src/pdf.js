// Minimal PDF 1.4 writer: one full-bleed JPEG per page (US Letter), no dependencies.
import { PW, PH, renderPage } from './paper.js';

async function jpegBytes(canvas, q = 0.92) {
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', q));
  return new Uint8Array(await blob.arrayBuffer());
}

export async function exportPDF(doc, { scale = 2, title = 'Halcyon No. 5' } = {}) {
  const enc = new TextEncoder();
  const chunks = [];
  let offset = 0;
  const offsets = [];
  const push = (data) => { const b = typeof data === 'string' ? enc.encode(data) : data; chunks.push(b); offset += b.length; };
  const obj = (n, body) => { offsets[n] = offset; push(`${n} 0 obj\n`); body(); push('\nendobj\n'); };

  const pages = doc.pages.filter((p, i) => p.g.length || p.s.length || i === doc.cur);
  const W = 612, H = 792; // points
  const cv = document.createElement('canvas');
  cv.width = PW * scale; cv.height = PH * scale;
  const ctx = cv.getContext('2d');
  const images = [];
  for (const p of pages) {
    renderPage(ctx, p, scale);
    images.push(await jpegBytes(cv));
    await new Promise((r) => setTimeout(r, 0));
  }
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const n = pages.length;
  // 1 catalog, 2 pages, 3 info, then per page: page, content, image
  const kids = [];
  for (let i = 0; i < n; i++) kids.push(`${4 + i * 3} 0 R`);
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => push(`<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${n} >>`));
  const date = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  obj(3, () => push(`<< /Title (${title}) /Producer (Halcyon No. 5) /CreationDate (D:${date}) >>`));
  for (let i = 0; i < n; i++) {
    const pn = 4 + i * 3, cn = pn + 1, im = pn + 2;
    obj(pn, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im${i} ${im} 0 R >> >> /Contents ${cn} 0 R >>`));
    const content = `q ${W} 0 0 ${H} 0 0 cm /Im${i} Do Q`;
    obj(cn, () => push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
    const img = images[i];
    obj(im, () => { push(`<< /Type /XObject /Subtype /Image /Width ${cv.width} /Height ${cv.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.length} >>\nstream\n`); push(img); push('\nendstream'); });
  }
  const total = 4 + n * 3;
  const xref = offset;
  let x = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let i = 1; i < total; i++) x += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  push(x);
  push(`trailer\n<< /Size ${total} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks, { type: 'application/pdf' });
}

export function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
