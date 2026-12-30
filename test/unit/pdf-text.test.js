import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildChapters, joinLines, removeMargins, toBlocks, toSegments } from '../../src/js/pdf-text.js';

const W = 600;
const H = 800;
const line = (text, y, { x = 60, width = 480, size = 12 } = {}) => ({ text, x, y, width, size });
const page = (...items) => ({ width: W, height: H, items });
const texts = (chapters) => chapters.flatMap((chapter) => chapter.paragraphs);

test('les morceaux d’une ligne sont réunis et les appels de note retirés', () => {
  const [segment, ...rest] = toSegments([
    line('jour', 100, { x: 82, width: 20 }), line('Bon', 100, { width: 22 }), line('monde', 100, { x: 106, width: 30 }),
    line('12', 95, { x: 136, width: 8, size: 7 }), line('.', 100, { x: 144, width: 3 }),
  ]);
  assert.equal(segment.text, 'Bonjour monde.');
  assert.equal(rest.length, 0);
});

test('les césures sont recollées, les mots composés gardent leur trait d’union', () => {
  assert.equal(joinLines('une aven-', 'ture'), 'une aventure');
  assert.equal(joinLines('une aven\u00ad', 'ture'), 'une aventure');
  assert.equal(joinLines('répondit-', 'il alors'), 'répondit-il alors');
  assert.equal(joinLines('peut-', 'être'), 'peut-être');
  assert.equal(joinLines('un arc-en-', 'ciel', new Set(['arc-en-ciel'])), 'un arc-en-ciel');
  assert.equal(joinLines('Saint-', 'Malo'), 'Saint-Malo');
  assert.equal(joinLines('fin', 'début'), 'fin début');
});

test('les lignes forment des paragraphes, même à cheval sur deux pages', () => {
  const chapters = buildChapters([
    page(line('Première ligne du texte qui conti-', 200, { x: 75, width: 465 }), line('nue ici et se termine là.', 215, { width: 200 }),
      line('Second paragraphe, long, sans fin', 230, { x: 75, width: 465 }), line('visible avant la page suivante', 245)),
    page(line('où il finit.', 200, { width: 80 }), line('Troisième.', 215, { x: 75, width: 60 }), line('Quatrième, plus loin.', 300)),
  ]);
  assert.deepEqual(texts(chapters), [
    'Première ligne du texte qui continue ici et se termine là.',
    'Second paragraphe, long, sans fin visible avant la page suivante où il finit.',
    'Troisième.', 'Quatrième, plus loin.',
  ]);
});

test('deux colonnes sont lues l’une après l’autre, sous un titre commun', () => {
  const items = [line('Un grand titre sur toute la largeur', 150, { size: 20 })];
  for (let i = 0; i < 8; i++) {
    items.push(line(`g${i}`, 200 + i * 15, { width: 225 }), line(`d${i}`, 200 + i * 15, { x: 315, width: 225 }));
  }
  const read = toBlocks(toSegments(items)).flatMap((block) => block.lines.map((l) => l.text)).join(' ');
  assert.equal(read, 'Un grand titre sur toute la largeur g0 g1 g2 g3 g4 g5 g6 g7 d0 d1 d2 d3 d4 d5 d6 d7');
});

test('en-têtes, pieds et numéros de page disparaissent, pas les titres', () => {
  const pages = [1, 2, 3, 4].map((n) => ({ height: H, segments: toSegments([
    line('Mon roman', 30, { width: 60 }), line(`${n}`, 780, { width: 6 }), line(`Éditeur – ${n}`, 760, { width: 80 }),
    line(`Chapitre ${n}`, 80, { width: 80 }), line('Texte.', 300),
  ]) }));
  assert.deepEqual(removeMargins(pages).flatMap(({ segments }) => segments.map((s) => s.text)),
    [1, 2, 3, 4].flatMap((n) => [`Chapitre ${n}`, 'Texte.']));
});

test('les chapitres viennent du sommaire, sinon des titres, sinon des pages', () => {
  const pages = [page(line('Avant-lire.', 200)), page(line('Le départ', 200, { width: 70, size: 18 }), line('Il part.', 240, { width: 40 })),
    page(line('Il marche.', 200), line('Le retour', 400, { width: 70, size: 18 }), line('Il revient.', 440))];
  assert.deepEqual(buildChapters(pages, [{ title: 'Le départ', page: 1 }, { title: 'Retour chez soi', page: 2, y: 380 }]), [
    { title: 'Début', paragraphs: ['Avant-lire.'] },
    { title: 'Le départ', paragraphs: ['Le départ', 'Il part.', 'Il marche.'] },
    { title: 'Retour chez soi', paragraphs: ['Le retour', 'Il revient.'] },
  ]);
  const headed = [page(line('Chapitre 1 ........ 2', 200), line('Chapitre 2 ........ 3', 215)),
    page(line('Chapitre 1', 200, { width: 70 }), line('Un.', 240)), page(line('Chapitre 2', 200, { width: 70 }), line('Deux.', 240))];
  assert.deepEqual(buildChapters(headed).map((c) => c.title), ['Début', 'Chapitre 1', 'Chapitre 2']);
  const long = Array.from({ length: 45 }, (_, i) => page(line(`Texte ${'abc'[i % 3]}.`, 300, { width: i ? 60 : 480 })));
  assert.deepEqual(buildChapters(long).map((c) => c.title), ['Pages 1 à 20', 'Pages 21 à 40', 'Pages 41 à 45']);
  assert.deepEqual(buildChapters(pages).map((c) => c.title), ['Texte entier']);
  assert.deepEqual(buildChapters([page()]), []);
});
