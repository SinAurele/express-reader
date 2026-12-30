import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// Si Dependabot met JSZip à jour, ce test échoue tant que src/vendor n'est pas recopié.
test('la copie de JSZip est celle du paquet npm verrouillé', () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  assert.ok(read('src/vendor/jszip.min.js') === read('node_modules/jszip/dist/jszip.min.js'),
    'Lancer : npm run vendor');
});
