// Lecture d'un PDF avec pdf.js, qui tourne dans un fil séparé. Ne charge la bibliothèque (1,9 Mo) qu'ici.
import { UserError } from './errors.js';
import { buildChapters } from './pdf-text.js';

const MAX_PAGES = 5000;
const MAX_CHARACTERS = 20_000_000;
const LIBRARY = new URL('../vendor/pdf.min.js', import.meta.url);
const WORKER = new URL('../vendor/pdf.worker.min.js', import.meta.url);
const POOR_TITLE = /^(untitled|sans titre|microsoft word|document\d*$|about:|https?:|file:)|\.(docx?|odt|indd|pdf|tex|dvi|qxd|rtf)$/i;

const clean = (text) => text
  .replace(/[\ufb00-\ufb06]/g, (ligature) => ligature.normalize('NFKC'))
  .replace(/[\u0000-\u0008\u000e-\u001f\ufffd\ue000-\uf8ff]/g, '');

async function readPage(document, number) {
  const page = await document.getPage(number);
  const { width, height, transform: [a, b, c, d, e, f] } = page.getViewport({ scale: 1 });
  const { items } = await page.getTextContent();
  page.cleanup();
  return {
    width,
    height,
    items: items.flatMap((item) => {
      const [ia, ib, ic, id, x, y] = item.transform;
      // Texte vertical ou penché (filigrane, mention en marge) : ce n'est pas du texte suivi.
      if (Math.abs(b * ia + d * ib) > 0.1 * (a * ia + c * ib)) return [];
      return [{ text: clean(item.str), x: a * x + c * y + e, y: b * x + d * y + f, width: item.width, size: Math.hypot(ic, id) }];
    }),
  };
}

/** Sommaire du PDF, sur deux niveaux : [{ title, page, y }]. Une entrée illisible est ignorée. */
async function readOutline(document) {
  const entries = [];
  const visit = async (nodes, depth) => {
    for (const node of nodes ?? []) {
      try {
        const target = typeof node.dest === 'string' ? await document.getDestination(node.dest) : node.dest;
        const page = typeof target[0] === 'number' ? target[0] : await document.getPageIndex(target[0]);
        const top = { XYZ: target[3], FitH: target[2], FitBH: target[2] }[target[1].name];
        const viewport = (await document.getPage(page + 1)).getViewport({ scale: 1 });
        entries.push({
          title: clean(node.title).replace(/\s+/gu, ' ').trim() || `Page ${page + 1}`,
          page,
          y: typeof top === 'number' ? viewport.convertToViewportPoint(0, top)[1] : undefined,
        });
      } catch { /* lien externe ou destination absente */ }
      if (depth < 2) await visit(node.items, depth + 1);
    }
  };
  await visit(await document.getOutline().catch(() => null), 1);
  return entries;
}

function explain(error) {
  if (error instanceof UserError) return error;
  if (error?.name === 'PasswordException') return new UserError('Ce PDF est protégé par un mot de passe : il ne peut pas être ouvert ici.');
  if (error?.name === 'InvalidPDFException') return new UserError('Ce PDF est abîmé ou incomplet.');
  return error;
}

/** onProgress(page, total) est appelé pendant la lecture. */
export async function parsePdf(data, onProgress = () => {}) {
  let pdfjs;
  try {
    pdfjs = await import(LIBRARY.href);
  } catch (error) {
    console.error(error);
    throw new UserError('Ce navigateur est trop ancien pour lire les PDF. Mettez-le à jour (sur Android : « Android System WebView »).');
  }
  pdfjs.GlobalWorkerOptions.workerSrc = WORKER.href;
  const task = pdfjs.getDocument({
    data: new Uint8Array(data),
    // Le texte suffit : ni polices, ni images, ni WebAssembly, ni formulaires XFA, ni téléchargement.
    // Le JavaScript contenu dans un PDF n'est jamais lancé : le module qui l'exécute n'est pas embarqué.
    disableFontFace: true,
    useSystemFonts: false,
    useWasm: false,
    useWorkerFetch: false,
    enableXfa: false,
    verbosity: pdfjs.VerbosityLevel.ERRORS,
  });
  try {
    const document = await task.promise;
    if (document.numPages > MAX_PAGES) throw new UserError(`Ce PDF a trop de pages (${MAX_PAGES} maximum).`);
    const pages = [];
    let characters = 0;
    for (let number = 1; number <= document.numPages; number++) {
      onProgress(number, document.numPages);
      const page = await readPage(document, number);
      for (const { text } of page.items) characters += text.length;
      if (characters > MAX_CHARACTERS) throw new UserError('Ce PDF contient trop de texte.');
      pages.push(page);
    }
    // Un numéro ou un tampon par page ne fait pas un livre : c'est un document numérisé.
    if (!characters || (pages.length > 3 && characters < pages.length * 20)) {
      throw new UserError('Ce PDF ne contient que des images : il a sans doute été numérisé, sans texte à lire.');
    }
    const chapters = buildChapters(pages, await readOutline(document));
    if (!chapters.length) throw new UserError('Aucun texte à lire dans ce PDF.');
    const { info } = await document.getMetadata().catch(() => ({ info: {} }));
    const title = clean(String(info?.Title ?? '')).trim();
    return { title: POOR_TITLE.test(title) ? '' : title, chapters };
  } catch (error) {
    throw explain(error);
  } finally {
    await task.destroy().catch(() => {});
  }
}
