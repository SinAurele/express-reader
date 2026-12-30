// Lecture d'un EPUB : un zip contenant un fichier OPF (métadonnées + ordre de lecture),
// une table des matières et des pages XHTML.

import { UserError } from './errors.js';

// Un EPUB vient de l'extérieur : on borne ce qu'il peut faire consommer (« bombe » zip).
const MAX_ENTRIES = 20000;
const MAX_TEXT_BYTES = 80 * 1024 * 1024;

const BLOCKS = new Set(('p div section article h1 h2 h3 h4 h5 h6 li ul ol dl dt dd blockquote pre table tr td th ' +
  'figure figcaption header footer aside main body hr').split(' '));
const SKIPPED = new Set(['script', 'style', 'svg', 'math', 'head', 'rt', 'rp', 'nav']);
const FONT_OBFUSCATION = /idpf\.org\/2008\/embedding|ns\.adobe\.com\/pdf\/enc#RC/;

const all = (node, name) => [...node.getElementsByTagNameNS('*', name)];
const clean = (text) => (text ?? '').replace(/\s+/gu, ' ').trim();

function parseXml(source) {
  const xml = source
    .replace(/^\ufeff/, '')
    .replace(/(<!DOCTYPE[^>[]*)\[[\s\S]*?\]\s*>/i, '$1>') // pas d'entités définies par le fichier
    .replace(/&nbsp;/g, '\u00a0');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  return all(doc, 'parsererror').length ? new DOMParser().parseFromString(xml, 'text/html') : doc;
}

/** « ../Text/ch1.xhtml#a » relatif à « OEBPS/toc/nav.xhtml » -> { path, fragment } */
function resolve(base, href) {
  const [file, fragment = ''] = href.split('#');
  const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
  if (!file) return { path: base, fragment: decode(fragment) };
  const parts = base.split('/').slice(0, -1);
  for (const part of decode(file).split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return { path: parts.join('/'), fragment: decode(fragment) };
}

async function readToc(read, manifest, spine) {
  const nav = manifest.find((item) => /\bnav\b/.test(item.properties));
  if (nav) {
    const navs = all(parseXml(await read(nav.path)), 'nav');
    const toc = navs.find((n) => /\btoc\b/.test(n.getAttribute('epub:type') ?? '')) ?? navs[0];
    const links = toc ? all(toc, 'a').filter((a) => a.getAttribute('href')) : [];
    if (links.length) return links.map((a) => ({ title: clean(a.textContent), ...resolve(nav.path, a.getAttribute('href')) }));
  }
  const ncx = manifest.find((item) => item.id === spine.getAttribute('toc'))
    ?? manifest.find((item) => item.type === 'application/x-dtbncx+xml');
  if (!ncx) return [];
  return all(parseXml(await read(ncx.path)), 'navPoint').flatMap((point) => {
    const src = all(point, 'content')[0]?.getAttribute('src');
    return src ? [{ title: clean(all(point, 'text')[0]?.textContent), ...resolve(ncx.path, src) }] : [];
  });
}

/** Parcourt une page : appelle onParagraph pour chaque bloc de texte, onAnchor pour chaque id. */
function walkPage(body, { onParagraph, onAnchor }) {
  let buffer = '';
  const flush = () => {
    const text = clean(buffer);
    buffer = '';
    if (text) onParagraph(text);
  };
  const visit = (node) => {
    if (node.nodeType === 3 || node.nodeType === 4) { buffer += node.nodeValue; return; }
    if (node.nodeType !== 1) return;
    const name = node.localName.toLowerCase();
    if (SKIPPED.has(name)) return;
    // Un appel de note (« mot¹ ») se collerait au mot affiché.
    if (/noteref/.test(node.getAttribute('epub:type') ?? '') || (name === 'sup' && all(node, 'a').length)) return;
    const id = node.getAttribute('id') ?? (name === 'a' ? node.getAttribute('name') : null);
    if (id) onAnchor(id, flush);
    if (name === 'br') { buffer += ' '; return; }
    const isBlock = BLOCKS.has(name);
    if (isBlock) flush();
    node.childNodes.forEach(visit);
    if (isBlock) flush();
  };
  visit(body);
  flush();
}

/** Décompresse une entrée en s'arrêtant dès que le budget commun est dépassé. */
function inflate(file, budget) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const stream = file.internalStream('uint8array');
    stream
      .on('data', (chunk) => {
        budget.left -= chunk.length;
        if (budget.left < 0) {
          stream.pause();
          reject(new UserError('Livre trop volumineux une fois décompressé.'));
        } else {
          chunks.push(chunk);
        }
      })
      .on('error', reject)
      .on('end', () => new Blob(chunks).text().then(resolve, reject))
      .resume();
  });
}

export async function parseEpub(data) {
  let zip;
  try {
    zip = await globalThis.JSZip.loadAsync(data);
  } catch {
    throw new UserError('Ce fichier n’est pas un EPUB lisible.');
  }
  if (Object.keys(zip.files).length > MAX_ENTRIES) throw new UserError('Ce fichier contient trop d’éléments.');
  const budget = { left: MAX_TEXT_BYTES };
  const read = async (path) => {
    const file = zip.file(path);
    if (!file) throw new UserError(`EPUB incomplet : ${path} est absent.`);
    return inflate(file, budget);
  };

  if (zip.file('META-INF/encryption.xml')) {
    const methods = all(parseXml(await read('META-INF/encryption.xml')), 'EncryptedData')
      .map((entry) => all(entry, 'EncryptionMethod')[0]?.getAttribute('Algorithm') ?? '');
    if (methods.some((algorithm) => !FONT_OBFUSCATION.test(algorithm))) {
      throw new UserError('Ce livre est protégé par un verrou numérique (DRM) : il ne peut pas être ouvert ici.');
    }
  }

  const opfPath = all(parseXml(await read('META-INF/container.xml')), 'rootfile')[0]?.getAttribute('full-path');
  if (!opfPath) throw new UserError('EPUB incomplet : sommaire introuvable.');
  const opf = parseXml(await read(opfPath));
  const manifest = all(opf, 'item').map((item) => ({
    id: item.getAttribute('id'),
    type: item.getAttribute('media-type'),
    properties: item.getAttribute('properties') ?? '',
    path: resolve(opfPath, item.getAttribute('href') ?? '').path,
  }));
  const spine = all(opf, 'spine')[0];
  if (!spine) throw new UserError('EPUB incomplet : ordre de lecture introuvable.');
  const pages = all(spine, 'itemref')
    .filter((ref) => ref.getAttribute('linear') !== 'no')
    .map((ref) => manifest.find((item) => item.id === ref.getAttribute('idref')))
    .filter((item) => item && zip.file(item.path));

  const toc = await readToc(read, manifest, spine).catch(() => []);
  const hasToc = toc.some((entry) => pages.some((page) => page.path === entry.path));

  const chapters = [];
  const open = (title) => chapters.push({ title, paragraphs: [] });
  for (const page of pages) {
    const doc = parseXml(await read(page.path));
    const body = all(doc, 'body')[0];
    if (!body) continue;
    const targets = toc.filter((entry) => entry.path === page.path);
    const ids = new Set(all(body, '*').map((el) => el.getAttribute('id') ?? el.getAttribute('name')));
    ids.add(body.getAttribute('id'));
    // Une ancre absente de la page équivaut à un lien vers son début.
    const atTop = targets.filter((entry) => !entry.fragment || !ids.has(entry.fragment));
    const heading = ['h1', 'h2', 'h3'].map((h) => clean(all(body, h)[0]?.textContent)).find(Boolean);
    if (atTop.length) open(atTop.at(-1).title);
    else if (!hasToc) open(heading || `Section ${chapters.length + 1}`);
    else if (!chapters.length) open('Début');
    walkPage(body, {
      onParagraph: (text) => chapters.at(-1).paragraphs.push(text),
      onAnchor: (id, flush) => {
        const entry = targets.find((t) => t.fragment === id);
        if (entry) { flush(); open(entry.title); }
      },
    });
  }

  const filled = chapters.filter((chapter) => chapter.paragraphs.some((p) => /[\p{L}\p{N}]/u.test(p)));
  if (!filled.length) throw new UserError('Aucun texte trouvé dans ce livre (pages en images ?).');
  filled.forEach((chapter, i) => { chapter.title ||= `Chapitre ${i + 1}`; });
  return { title: clean(all(opf, 'title')[0]?.textContent) || 'Livre sans titre', chapters: filled };
}
