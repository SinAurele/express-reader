import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flattenChapter, jumpSentence, parsePlainText, splitAtPivot, splitWords, wordWeights } from '../../src/js/text.js';

test('la ponctuation française isolée reste avec son mot', () => {
  assert.deepEqual(splitWords('« Viens ! » dit-il .'), ['«\u00a0Viens\u00a0!\u00a0»', 'dit-il\u00a0.']);
  assert.deepEqual(splitWords('— Où ça ?'), ['—\u00a0Où', 'ça\u00a0?']);
});

test('la lettre fixe est une lettre et le mot reste entier', () => {
  for (const word of ['a', 'le', 'maison', 'l’eau', '«\u00a0Bonjour', 'anticonstitutionnellement', '1984.']) {
    const [before, pivot, after] = splitAtPivot(word);
    assert.equal(before + pivot + after, word);
    assert.match(pivot, /[\p{L}\p{N}]/u);
  }
  assert.equal(splitAtPivot('maison')[1], 'i');
});

test('les pauses ne changent pas la vitesse moyenne', () => {
  const chapter = flattenChapter(['Un, deux, trois.', 'Extraordinairement long !']);
  const weights = wordWeights(chapter);
  const sum = weights.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - chapter.words.length) < 1e-9);
  assert.ok(weights[2] > weights[1]);
});

test('on se déplace de phrase en phrase', () => {
  const chapter = flattenChapter(['Un deux trois quatre cinq. Six sept huit neuf dix.']);
  assert.equal(jumpSentence(chapter, 0, 1), 5);
  assert.equal(jumpSentence(chapter, 9, -1), 5);
  assert.equal(jumpSentence(chapter, 6, -1), 0);
});

test('les chapitres d’un texte brut sont reconnus', () => {
  const text = 'Avertissement.\n\nChapitre 1\nLe début\nsuite.\n\nCHAPITRE II : La mer\n\nTexte.\n\nIII\n\nFin.\n\nPremière partie\nEncore.\n\nÉpilogue\nVoilà.';
  assert.deepEqual(parsePlainText(text).map((c) => c.title),
    ['Début', 'Chapitre 1', 'CHAPITRE II : La mer', 'III', 'Première partie', 'Épilogue']);
  assert.equal(parsePlainText('Livre un peu long.\n\nPartie de campagne.').length, 1);
  assert.deepEqual(parsePlainText('  '), []);
});
