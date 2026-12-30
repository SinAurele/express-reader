// Reconstruit un texte à lire depuis un PDF, qui ne contient que des morceaux de texte placés sur des pages.
// Fonctions pures, sans pdf.js ni DOM, testées dans test/unit/pdf-text.test.js.
//
// Une page est { width, height, items: [{ text, x, y, width, size }] } : y est la ligne de base, mesurée depuis le haut.
import { isHeading } from './text.js';

const MARGIN_ZONE = 0.12; // haut et bas de page où l'on cherche les en-têtes et pieds
const PAGES_PER_GROUP = 20;
const PAGE_NUMBER = /^[-–—\s]*(page\s*)?(\d{1,4}|[ivxlc]{1,7})(\s*(\/|sur|of)\s*\d{1,4})?[-–—\s]*$/i;
const LETTER = /[\p{L}\p{N}]/u;
const ENDS_SENTENCE = /[.!?…:]["'»”’)\]\s]*$/u;
// « dit-/il », « peut-/être » : ce trait d'union appartient au mot, ce n'est pas une césure.
const KEEP_HYPHEN = /^(t-|il|elle|on|je|tu|nous|vous|ils|elles|ce|moi|toi|lui|là|ci|même|mêmes|être)(?!\p{L})/iu;

const median = (values) => [...values].sort((a, b) => a - b)[values.length >> 1];

const join = (a, b) => (!a || !b || /\s$/.test(a) || /^\s/.test(b) ? a + b : `${a} ${b}`);

/** Retire les appels de note : un petit nombre surélevé, collé à un mot. */
function dropNoteCalls(items) {
  const kept = items.map((item) => ({ ...item }));
  return kept.filter((item) => {
    if (!/^\s*[\d*†]{1,3}\s*$/.test(item.text)) return true;
    const word = kept.find((other) => other.size * 0.9 > item.size
      && other.y - item.y > 0.15 * other.size && other.y - item.y < 0.8 * other.size
      && Math.abs(item.x - (other.x + other.width)) < 0.4 * other.size && /[^\d\s]\s*$/.test(other.text));
    if (word) word.width = Math.max(word.width, item.x + item.width - word.x);
    return !word;
  });
}

/** Rassemble les morceaux voisins en segments. Un grand blanc (gouttière, tableau) les sépare. */
export function toSegments(items) {
  const rows = [];
  for (const item of dropNoteCalls(items.filter(({ text, size }) => text.trim() && size > 0)).sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows.findLast((r) => Math.abs(r.y - item.y) < 0.45 * Math.max(r.size, item.size)
      && r.items.every((other) => item.x + item.width / 2 < other.x || item.x + item.width / 2 > other.x + other.width));
    if (row) {
      row.items.push(item);
      if (item.size > row.size) { row.size = item.size; row.y = item.y; }
    } else {
      rows.push({ y: item.y, size: item.size, items: [item] });
    }
  }
  const segments = [];
  for (const row of rows) {
    let current = null;
    for (const item of row.items.sort((a, b) => a.x - b.x)) {
      const gap = current ? item.x - current.right : 0;
      if (!current || gap > 1.1 * row.size) {
        current = { text: item.text, x: item.x, right: item.x + item.width, y: row.y, size: item.size };
        segments.push(current);
      } else {
        current.text = gap > 0.15 * row.size ? join(current.text, item.text) : current.text + item.text;
        current.right = Math.max(current.right, item.x + item.width);
        current.size = Math.max(current.size, item.size);
      }
    }
  }
  return segments.map((segment) => ({ ...segment, text: segment.text.replace(/\s+/gu, ' ').trim() }));
}

/** Repère les textes répétés en marge (titre courant, pied de page) et les numéros de page. */
export function removeMargins(pages) {
  const inMargin = (page, { y }) => y < page.height * MARGIN_ZONE || y > page.height * (1 - MARGIN_ZONE);
  // Les chiffres sont neutralisés (« Tome 1 – 12 »), sauf dans un titre : « Chapitre 1 » et « Chapitre 2 » diffèrent.
  const key = ({ text }) => (isHeading(text) ? text : text.replace(/\d+/g, '#')).toLowerCase();
  const seen = new Map();
  for (const page of pages) {
    const keys = new Set(page.segments.filter((segment) => inMargin(page, segment)).map(key));
    for (const k of keys) seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  return pages.map((page) => ({
    ...page,
    segments: page.segments.filter((segment) => !inMargin(page, segment)
      || !(seen.get(key(segment)) >= 3 || (pages.length > 1 && PAGE_NUMBER.test(segment.text)))),
  }));
}

/** Cherche une gouttière verticale entre deux colonnes de texte ; renvoie son abscisse, ou null. */
function findGutter(segments, left, right) {
  const width = right - left;
  let best = null;
  for (let x = left + width * 0.25; x <= left + width * 0.75; x += width / 200) {
    const before = segments.filter((s) => s.right <= x);
    const after = segments.filter((s) => s.x >= x);
    const crossing = segments.length - before.length - after.length;
    if (before.length < 5 || after.length < 5 || crossing > segments.length * 0.25) continue;
    if (best && crossing >= best.crossing) continue;
    // Deux vraies colonnes : du texte large des deux côtés, à la même hauteur (sinon, tableau ou sommaire).
    if (median(before.map((s) => s.right - s.x)) < width * 0.18 || median(after.map((s) => s.right - s.x)) < width * 0.18) continue;
    const range = (list) => [Math.min(...list.map((s) => s.y)), Math.max(...list.map((s) => s.y))];
    const [top1, bottom1] = range(before);
    const [top2, bottom2] = range(after);
    const overlap = Math.min(bottom1, bottom2) - Math.max(top1, top2);
    if (overlap < 0.5 * Math.min(bottom1 - top1, bottom2 - top2)) continue;
    best = { x, crossing };
  }
  return best?.x ?? null;
}

/** Segments -> blocs de lignes dans l'ordre de lecture : une colonne après l'autre. */
export function toBlocks(segments) {
  if (!segments.length) return [];
  const left = Math.min(...segments.map((s) => s.x));
  const right = Math.max(...segments.map((s) => s.right));
  const gutter = findGutter(segments, left, right);
  if (gutter === null) {
    const lines = [];
    for (const segment of [...segments].sort((a, b) => a.y - b.y || a.x - b.x)) {
      const last = lines.at(-1);
      if (last && Math.abs(last.y - segment.y) < 0.1) {
        last.text = join(last.text, segment.text);
        last.right = Math.max(last.right, segment.right);
        last.size = Math.max(last.size, segment.size);
      } else {
        lines.push({ ...segment });
      }
    }
    return [{ left, right, lines }];
  }
  // Un titre qui traverse la gouttière sépare ce qui est au-dessus de ce qui est au-dessous.
  const blocks = [];
  let before = [];
  let after = [];
  let across = [];
  const flushColumns = () => { blocks.push(...toBlocks(before), ...toBlocks(after)); before = []; after = []; };
  const flushAcross = () => { if (across.length) blocks.push({ left, right, lines: across }); across = []; };
  for (const segment of [...segments].sort((a, b) => a.y - b.y || a.x - b.x)) {
    if (segment.right <= gutter) { flushAcross(); before.push(segment); }
    else if (segment.x >= gutter) { flushAcross(); after.push(segment); }
    else { flushColumns(); across.push({ ...segment }); }
  }
  flushColumns();
  flushAcross();
  return blocks;
}

/** Recolle deux lignes. knownWords : mots composés vus ailleurs dans le livre (« arc-en-ciel »). */
export function joinLines(before, after, knownWords = new Set()) {
  if (/\u00ad$/.test(before)) return before.slice(0, -1) + after;
  if (!/\p{L}[-‐]$/u.test(before) || !/^\p{L}/u.test(after)) return join(before, after);
  if (!/^\p{Ll}/u.test(after)) return before + after; // « Saint-/Malo »
  const start = before.match(/[\p{L}\p{M}'’-]+[-‐]$/u)[0].toLowerCase();
  const end = after.match(/^[\p{L}\p{M}-]+/u)[0].toLowerCase();
  if (KEEP_HYPHEN.test(after) || knownWords.has(start + end)) return before + after;
  return before.slice(0, -1) + after;
}

/** Blocs de toutes les pages -> paragraphes { text, page, y }, « page » étant l'indice de la première ligne. */
export function toParagraphs(pages) {
  const all = pages.flatMap((page) => page.blocks.flatMap((block) => block.lines));
  if (!all.length) return [];
  const knownWords = new Set(all.flatMap(({ text }) => text.toLowerCase().match(/[\p{L}\p{M}'’]+(-[\p{L}\p{M}'’]+)+/gu) ?? []));
  const gaps = pages.flatMap((page) => page.blocks.flatMap(({ lines }) => lines.slice(1)
    .map((line, i) => (line.y - lines[i].y) / line.size).filter((gap) => gap > 0.5 && gap < 3)));
  const leading = gaps.length ? median(gaps) : 1.2;

  const widest = pages.reduce((max, page) => page.blocks.reduce((m, block) => Math.max(m, block.right), max), 0);

  const paragraphs = [];
  let previous = null;
  pages.forEach((page, pageIndex) => {
    for (const { left, right, lines } of page.blocks) {
      // Bord gauche habituel : une ligne en retrait commence un paragraphe.
      const edge = lines.length > 2 ? median(lines.map((line) => line.x)) : left;
      lines.forEach((line, i) => {
        const last = i ? lines[i - 1] : previous?.line;
        const full = previous && previous.line.right > previous.right - 0.12 * (previous.right - previous.left);
        const indented = line.x > edge + 0.7 * line.size && !(i && Math.abs(last.x - line.x) < 0.3 * line.size);
        const starts = !last
          || isHeading(line.text) || isHeading(last.text)
          || Math.abs(line.size - last.size) > 0.15 * Math.max(line.size, last.size)
          || (i > 0 && line.y - last.y > 1.4 * leading * line.size)
          || (indented && !/[-‐\u00ad]$/.test(last.text))
          || (!full && ENDS_SENTENCE.test(last.text))
          || (/^[—–]\s?\p{L}/u.test(line.text) && ENDS_SENTENCE.test(last.text));
        if (starts) paragraphs.push({ text: line.text, page: pageIndex, y: line.y });
        else paragraphs.at(-1).text = joinLines(paragraphs.at(-1).text, line.text, knownWords);
        // Sur une ou deux lignes, le bord droit du bloc ne dit rien : on prend celui du livre.
        previous = { line, left, right: lines.length > 2 ? right : widest };
      });
    }
  });
  return paragraphs.filter(({ text }) => LETTER.test(text));
}

const plain = (text) => text.normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();

/** outline : [{ title, page, y }] (y peut manquer). Renvoie null s'il ne donne pas au moins deux chapitres. */
function chaptersFromOutline(paragraphs, outline) {
  const chapters = [];
  let from = 0;
  for (const { title, page, y } of outline) {
    const onPage = (p) => p.page === page;
    const wanted = plain(title);
    // Le titre retrouvé dans la page est plus sûr que la position indiquée, souvent approximative.
    let index = wanted ? paragraphs.findIndex((p, i) => i >= from && onPage(p) && plain(p.text).startsWith(wanted)) : -1;
    if (index < 0) index = paragraphs.findIndex((p, i) => i >= from && (p.page > page || (onPage(p) && (y === undefined || p.y >= y))));
    if (index < 0) continue;
    // Deux entrées au même endroit (« Partie I », puis « Chapitre 1 ») : la plus précise reste.
    if (chapters.length && chapters.at(-1).index === index) chapters.pop();
    chapters.push({ title, index });
    from = index;
  }
  if (chapters.length < 2) return null;
  if (chapters[0].index > 0) chapters.unshift({ title: 'Début', index: 0 });
  return chapters;
}

function chaptersFromHeadings(paragraphs) {
  const chapters = paragraphs.flatMap(({ text }, index) => (isHeading(text) ? [{ title: text, index }] : []))
    // Dans une table des matières, les titres se suivent sans texte entre eux.
    .filter(({ index }, i, list) => list[i + 1]?.index !== index + 1);
  if (chapters.length < 2) return null;
  if (chapters[0].index > 0) chapters.unshift({ title: 'Début', index: 0 });
  return chapters;
}

function chaptersFromPages(paragraphs, pageCount) {
  if (pageCount <= PAGES_PER_GROUP) return [{ title: 'Texte entier', index: 0 }];
  const chapters = [];
  for (let page = 0; page < pageCount; page += PAGES_PER_GROUP) {
    const end = Math.min(page + PAGES_PER_GROUP, pageCount);
    const index = paragraphs.findIndex((p) => p.page >= page && p.page < end);
    if (index >= 0) chapters.push({ title: end - page > 1 ? `Pages ${page + 1} à ${end}` : `Page ${end}`, index });
  }
  return chapters;
}

/** Pages extraites d'un PDF -> chapitres [{ title, paragraphs }]. */
export function buildChapters(pages, outline = []) {
  const cleaned = removeMargins(pages.map((page) => ({ height: page.height, segments: toSegments(page.items) })));
  const paragraphs = toParagraphs(cleaned.map(({ segments }) => ({ blocks: toBlocks(segments) })));
  if (!paragraphs.length) return [];
  const chapters = chaptersFromOutline(paragraphs, outline) ?? chaptersFromHeadings(paragraphs)
    ?? chaptersFromPages(paragraphs, pages.length);
  return chapters.map(({ title, index }, i) => ({
    title,
    paragraphs: paragraphs.slice(index, chapters[i + 1]?.index).map(({ text }) => text),
  }));
}
