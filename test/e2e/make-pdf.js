/**
 * Fabrique un petit PDF. pages : [[{ text, x, y, size }]], y depuis le bas ; outline : [{ title, page, top }].
 * catalog : entrées ajoutées au catalogue (pour y glisser du JavaScript, par exemple).
 */
export function makePdf({ pages, outline = [], title = '', catalog = '' }) {
  const objects = [];
  const add = (body) => objects.push(body);
  const text = (s) => `(${s.replace(/[\\()]/g, '\\$&')})`;
  const pageId = (i) => 4 + i * 2;
  const outlineId = 4 + pages.length * 2;
  add(`<< /Type /Catalog /Pages 2 0 R ${outline.length ? `/Outlines ${outlineId} 0 R` : ''} ${catalog} >>`);
  add(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${pageId(i)} 0 R`).join(' ')}] >>`);
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  pages.forEach((lines, i) => {
    const content = lines.map((l) => `BT /F1 ${l.size ?? 12} Tf ${l.x ?? 60} ${l.y} Td ${text(l.text)} Tj ET`).join('\n');
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageId(i) + 1} 0 R >>`);
    add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });
  if (outline.length) {
    const id = (i) => outlineId + 1 + i;
    add(`<< /First ${id(0)} 0 R /Last ${id(outline.length - 1)} 0 R /Count ${outline.length} >>`);
    outline.forEach((entry, i) => add(`<< /Title ${text(entry.title)} /Parent ${outlineId} 0 R ${i ? `/Prev ${id(i - 1)} 0 R` : ''} ${
      i < outline.length - 1 ? `/Next ${id(i + 1)} 0 R` : ''} /Dest [${pageId(entry.page)} 0 R /XYZ 0 ${entry.top} 0] >>`));
  }
  add(`<< /Title ${text(title)} >>`);
  let file = '%PDF-1.7\n';
  const offsets = objects.map((body, i) => {
    const offset = file.length;
    file += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${objects.length} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return { name: 'livre.pdf', mimeType: 'application/pdf', buffer: Buffer.from(file, 'latin1') };
}

/** Deux chapitres avec sommaire, titre courant et numéros de page. */
export const novel = (options = {}) => makePdf({
  title: 'Roman d\u0027été',
  pages: [
    [{ text: 'Le départ', y: 650, size: 18 }, { text: 'Il était une fois un voya-', y: 600 }, { text: 'geur pressé.', y: 585 }],
    [{ text: 'Le retour', y: 650, size: 18 }, { text: 'Il revint.', y: 600 }],
    [{ text: 'Et ce fut tout.', y: 650 }],
  ].map((lines, i) => [{ text: 'Mon roman', y: 780 }, ...lines, { text: String(i + 1), x: 300, y: 20 }]),
  outline: [{ title: 'Le départ', page: 0, top: 670 }, { title: 'Le retour', page: 1, top: 670 }],
  ...options,
});
