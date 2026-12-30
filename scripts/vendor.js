// Recopie dans src/vendor/ les bibliothèques installées par npm, sans les modifier.
// Les fichiers .mjs deviennent .js : certains serveurs ne connaissent pas l'extension .mjs.
import { copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const COPIES = {
  'jszip/dist/jszip.min.js': 'jszip.min.js',
  'jszip/LICENSE.markdown': 'jszip.LICENSE.txt',
  'pdfjs-dist/legacy/build/pdf.min.mjs': 'pdf.min.js',
  'pdfjs-dist/legacy/build/pdf.worker.min.mjs': 'pdf.worker.min.js',
  'pdfjs-dist/LICENSE': 'pdf.LICENSE.txt',
};

const root = new URL('../', import.meta.url);
export const paths = ([from, to]) => [new URL(`node_modules/${from}`, root), new URL(`src/vendor/${to}`, root)];

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const copy of Object.entries(COPIES)) copyFileSync(...paths(copy));
}
