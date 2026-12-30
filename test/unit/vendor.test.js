import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { COPIES, paths } from '../../scripts/vendor.js';

// Si Dependabot met une bibliothèque à jour, ces tests échouent tant que src/vendor n'est pas recopié.
const read = (url) => readFileSync(url, 'utf8').replaceAll('\r\n', '\n');
for (const copy of Object.entries(COPIES)) {
  test(`src/vendor/${copy[1]} est celui du paquet npm verrouillé`, () => {
    const [from, to] = paths(copy).map(read);
    assert.ok(from === to, 'Lancer : npm run vendor');
  });
}
