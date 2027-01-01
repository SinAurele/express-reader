import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { makePdf, novel } from './make-pdf.js';

const page1 = (body) => `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title/></head><body>${body}</body></html>`;

async function makeEpub({ first = '<h1>Un</h1><p>Bonjour<sup><a href="#n">1</a></sup> à tous.</p>', extra = {} } = {}) {
  const zip = new JSZip();
  const files = {
    'META-INF/container.xml': '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="O/c.opf"/></rootfiles></container>',
    'O/c.opf': '<package xmlns="http://www.idpf.org/2007/opf" xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata><dc:title>Livre été</dc:title></metadata><manifest><item id="n" href="nav.xhtml" properties="nav"/><item id="a" href="a%20b.xhtml"/><item id="b" href="b.xhtml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>',
    'O/nav.xhtml': '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><a href="a%20b.xhtml">Un</a><a href="b.xhtml#deux">Deux</a></nav></body></html>',
    'O/a b.xhtml': page1(first),
    'O/b.xhtml': page1('<h1 id="deux">Deux</h1><p>Suite et fin.</p>'),
    ...extra,
  };
  for (const [name, content] of Object.entries(files)) zip.file(name, content);
  return { name: 'livre.epub', mimeType: 'application/epub+zip', buffer: await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }) };
}

let problems;
test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
  await page.goto('/');
  await expect(page.locator('#book-title')).toContainText('gardien');
});

async function importBook(page, file) {
  await page.click('#btn-library');
  await page.setInputFiles('#file', file);
}

test('un EPUB est lu, puis on passe au chapitre suivant', async ({ page }) => {
  await importBook(page, await makeEpub());
  await expect(page.locator('#book-title')).toHaveText('Livre été');
  await expect(page.locator('#context')).toHaveText(/Un\s*Bonjour à tous\./);
  await page.click('#btn-play');
  await page.click('#btn-next');
  await expect(page.locator('#chapter-title')).toHaveText('Deux');
  expect(problems).toEqual([]);
});

test('le mode nuit se choisit et reste après rechargement', async ({ page }) => {
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(await background()).toBe('rgb(255, 255, 255)');
  await page.click('#btn-theme');
  expect(await background()).toBe('rgb(18, 17, 19)');
  await page.reload();
  expect(await background()).toBe('rgb(18, 17, 19)');
  await page.click('#btn-theme');
  expect(await background()).toBe('rgb(255, 255, 255)');
});

test('le bouton jour/nuit marche même si la page hôte impose son color-scheme', async ({ page }) => {
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  for (const imposed of ['light', 'dark']) {
    await page.evaluate((scheme) => { document.documentElement.style.colorScheme = scheme; }, imposed);
    const before = await background();
    await page.click('#btn-theme');
    expect(await background()).not.toBe(before);
    await page.click('#btn-theme');
    expect(await background()).toBe(before);
  }
});

test('tout fonctionne sans réseau après la première visite', async ({ page, context }) => {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await importBook(page, await makeEpub());
  await expect(page.locator('#book-title')).toHaveText('Livre été');
  await page.reload();
  await expect(page.locator('#book-title')).toHaveText('Livre été');
  expect(await page.evaluate(() => document.fonts.check('16px "Atkinson Hyperlegible"'))).toBe(true);
  expect(problems).toEqual([]);
});

test('lire un livre n’envoie aucune requête', async ({ page }) => {
  await page.evaluate(() => navigator.serviceWorker.ready);
  const requests = [];
  page.on('request', (request) => requests.push(request.url()));
  await importBook(page, await makeEpub());
  await expect(page.locator('#book-title')).toHaveText('Livre été');
  await page.click('#btn-play');
  expect(requests).toEqual([]);
  expect(await page.evaluate(() => fetch('/index.html').then(() => 'ok', () => 'bloqué'))).toBe('bloqué');
});

test('le code contenu dans un livre n’est pas exécuté', async ({ page }) => {
  await importBook(page, await makeEpub({
    first: '<script>window.pirate = 1</script><p onclick="window.pirate = 1">Texte &lt;img src=x onerror="window.pirate=1"&gt; <img src="x" onerror="window.pirate = 1"/>visible.</p>',
  }));
  await expect(page.locator('#context')).toContainText('visible.');
  expect(await page.evaluate(() => window.pirate)).toBeUndefined();
  expect(await page.locator('#context img').count()).toBe(0);
});

test('les fichiers piégés ou verrouillés sont refusés avec un message', async ({ page }) => {
  const status = page.locator('#import-status');
  await importBook(page, await makeEpub({ first: `<p>${'a '.repeat(45 * 1024 * 1024)}</p>` }));
  await expect(status).toContainText('trop volumineux', { timeout: 20000 });
  await page.setInputFiles('#file', await makeEpub({ extra: {
    'META-INF/encryption.xml': '<encryption><EncryptedData><EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/></EncryptedData></encryption>',
  } }));
  await expect(status).toContainText('DRM');
  await page.setInputFiles('#file', { name: 'faux.epub', mimeType: 'application/epub+zip', buffer: Buffer.from('pas un zip') });
  await expect(status).toContainText('pas un EPUB');
});

test('la réponse porte les en-têtes de sécurité', async ({ request }) => {
  const headers = (await request.get('/')).headers();
  expect(headers['content-security-policy']).toContain("default-src 'none'");
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect((await request.get('/.htaccess')).status()).toBe(404);
});

test('un PDF est lu, avec son sommaire et sans en-tête ni numéro de page', async ({ page }) => {
  const origins = new Set();
  page.on('request', (request) => origins.add(new URL(request.url()).origin));
  page.on('worker', (worker) => origins.add(new URL(worker.url()).origin));
  await importBook(page, novel());
  await expect(page.locator('#book-title')).toHaveText('Roman d\'été');
  await expect(page.locator('#chapter-title')).toHaveText('Le départ');
  await expect(page.locator('#context')).toHaveText(/^\s*Le départ\s*Il était une fois un voyageur pressé\.\s*$/);
  await page.click('#btn-chapters');
  await page.click('#chapters li:nth-child(2) button');
  await expect(page.locator('#context')).toHaveText(/^\s*Le retour\s*Il revint\.\s*Et ce fut tout\.\s*$/);
  expect([...origins]).toEqual(['http://localhost:8123']);
  expect(problems).toEqual([]);
});

test('la bibliothèque PDF n’est chargée que pour un PDF, et marche hors ligne', async ({ page, context }) => {
  const loaded = [];
  page.on('request', (request) => { if (request.url().includes('vendor/pdf')) loaded.push(request.url()); });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await importBook(page, await makeEpub());
  await expect(page.locator('#book-title')).toHaveText('Livre été');
  expect(loaded).toEqual([]);
  await importBook(page, novel());
  await expect(page.locator('#book-title')).toHaveText('Roman d\'été');
  expect(loaded.length).toBeGreaterThan(0);
  expect(problems).toEqual([]);
});

test('le JavaScript contenu dans un PDF n’est pas exécuté', async ({ page }) => {
  await page.evaluate(() => { window.alert = () => { window.pirate = 1; }; });
  await importBook(page, novel({ catalog: '/OpenAction << /S /JavaScript /JS (app.alert\\(1\\); window.pirate = 1;) >>' }));
  await expect(page.locator('#book-title')).toHaveText('Roman d\'été');
  expect(await page.evaluate(() => window.pirate)).toBeUndefined();
});

test('un PDF numérisé, verrouillé ou abîmé donne un message clair', async ({ page }) => {
  const status = page.locator('#import-status');
  await importBook(page, makePdf({ pages: [[], []] }));
  await expect(status).toContainText('que des images');
  await page.setInputFiles('#file', 'test/e2e/mot-de-passe.pdf');
  await expect(status).toContainText('mot de passe');
  await page.setInputFiles('#file', { name: 'x.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7 cassé') });
  await expect(status).toContainText('abîmé');
});

test('le texte peut rester affiché pendant la lecture, et on y saute d’un toucher', async ({ page }) => {
  await page.click('#btn-play');
  await expect(page.locator('#context')).toBeHidden();
  await page.click('#btn-play');
  await page.click('#btn-settings');
  await page.check('#set-keep-text');
  await page.keyboard.press('Escape');
  const pivotBox = () => page.locator('#stage').boundingBox();
  const before = await pivotBox();
  await page.click('#btn-play');
  await expect(page.locator('#context')).toBeVisible();
  expect(await pivotBox()).toEqual(before);
  // Le bloc n'est pas refait à chaque mot : les mêmes éléments restent en place.
  await page.evaluate(() => { document.querySelector('#context span').marque = true; });
  await page.click('#context span[data-index="20"]');
  expect(Number(await page.inputValue('#progress'))).toBeGreaterThanOrEqual(20);
  await expect(page.locator('#btn-play')).toHaveAttribute('aria-label', 'Arrêter');
  await expect.poll(async () => Number(await page.locator('#context .now').getAttribute('data-index'))).toBeGreaterThan(24);
  expect(await page.locator('#context .now').count()).toBe(1);
  expect(await page.evaluate(() => document.querySelector('#context span').marque)).toBe(true);
  await page.reload();
  await expect(page.locator('#set-keep-text')).toBeChecked();
});

test('1000 mots par minute sont tenus avec le texte affiché', async ({ page }) => {
  const paragraph = 'Le vent soufflait encore sur la jetée et les voiles claquaient sans repos. '.repeat(12);
  await page.evaluate(() => localStorage.setItem('express-reader:settings', JSON.stringify({ wpm: 1000, keepText: true })));
  await page.reload();
  await importBook(page, { name: 'long.txt', mimeType: 'text/plain', buffer: Buffer.from(`${paragraph}\n\n`.repeat(20)) });
  await expect(page.locator('#book-title')).toHaveText('long');
  await page.click('#btn-play');
  await page.waitForTimeout(1000);
  const read = () => page.evaluate(() => [performance.now(), Number(document.querySelector('#progress').value)]);
  const [t1, w1] = await read();
  await page.waitForTimeout(8000);
  const [t2, w2] = await read();
  const speed = ((w2 - w1) * 60000) / (t2 - t1);
  expect(speed).toBeGreaterThan(950);
  expect(speed).toBeLessThan(1050);
  const visible = await page.evaluate(() => {
    const now = document.querySelector('#context .now').getBoundingClientRect();
    const box = document.querySelector('#context').getBoundingClientRect();
    return now.top >= box.top && now.bottom <= box.bottom;
  });
  expect(visible).toBe(true);
});

test('à l’horizontale, le texte gardé se place à droite du mot', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('express-reader:settings', JSON.stringify({ keepText: true })));
  await page.setViewportSize({ width: 800, height: 360 });
  await page.reload();
  const [stage, context] = [await page.locator('#stage').boundingBox(), await page.locator('#context').boundingBox()];
  expect(context.x).toBeGreaterThanOrEqual(stage.x + stage.width);
  expect(context.height).toBeGreaterThan(100);
});

test('les boutons de chapitre : suivant, début du chapitre, précédent, liste', async ({ page }) => {
  const count = page.locator('#chapter-count');
  const position = page.locator('#progress');
  await expect(count).toHaveText('1/3');
  await page.click('#btn-next-chapter');
  await expect(count).toHaveText('2/3');

  // En cours de chapitre : d'abord le début, puis le chapitre d'avant.
  await page.locator('#context span').nth(30).click();
  await expect(position).toHaveValue('30');
  await page.click('#btn-previous-chapter');
  await expect(count).toHaveText('2/3');
  await expect(position).toHaveValue('0');
  await page.click('#btn-previous-chapter');
  await expect(count).toHaveText('1/3');
  await page.click('#btn-previous-chapter');
  await expect(count).toHaveText('1/3');

  await page.click('#btn-chapter-list');
  await page.click('#chapters li:nth-child(3) button');
  await expect(count).toHaveText('3/3');
  await expect(page.locator('#btn-next-chapter')).toBeDisabled();
});

test('changer de chapitre n’interrompt pas la lecture, et marche depuis l’écran de fin', async ({ page }) => {
  await page.click('#btn-play');
  await page.click('#btn-next-chapter');
  await expect(page.locator('#chapter-count')).toHaveText('2/3');
  await expect(page.locator('body')).toHaveClass(/playing/);
  await page.keyboard.press('PageUp');
  await expect(page.locator('#chapter-count')).toHaveText('1/3');
  await expect(page.locator('body')).toHaveClass(/playing/);
  await page.click('#btn-play');

  await page.locator('#progress').fill('114');
  await page.click('#btn-play');
  await expect(page.locator('#chapter-end')).toBeVisible();
  await page.click('#btn-previous-chapter');
  await expect(page.locator('#reader')).toBeVisible();
  await expect(page.locator('#chapter-count')).toHaveText('1/3');
  await expect(page.locator('#progress')).toHaveValue('0');
});

test('un livre se renomme, puis se supprime en deux touchers', async ({ page }) => {
  await importBook(page, { name: 'brouillon.txt', mimeType: 'text/plain', buffer: Buffer.from('Bonjour à tous.') });
  await page.click('#btn-library');
  await page.click('button[aria-label="Renommer « brouillon »"]');
  await page.fill('.rename input', 'Mon roman');
  await page.keyboard.press('Enter');
  await expect(page.locator('#books li').first()).toContainText('Mon roman');
  await expect(page.locator('#book-title')).toHaveText('Mon roman');
  await page.reload();
  await expect(page.locator('#book-title')).toHaveText('Mon roman');
  await page.click('#btn-library');
  const trash = page.locator('#books li').first().locator('button').last();
  await trash.dblclick();
  await expect(trash).toHaveText('Supprimer ?');
  await expect(page.locator('#books li')).toHaveCount(2);
  await page.waitForTimeout(700);
  await trash.click();
  await expect(page.locator('#books li')).toHaveCount(1);
});

test('toucher en dehors ferme la fenêtre, pas toucher dedans', async ({ page }) => {
  await page.click('#btn-settings');
  await page.click('#h-settings');
  await expect(page.locator('#dlg-settings')).toBeVisible();
  await page.mouse.click(3, 3);
  await expect(page.locator('#dlg-settings')).toBeHidden();
});

test('les couleurs choisies restent après rechargement, de jour comme de nuit', async ({ page }) => {
  const colors = () => page.evaluate(() => [
    getComputedStyle(document.querySelector('#pivot')).color,
    getComputedStyle(document.querySelector('footer')).backgroundColor,
  ]);
  await page.click('#btn-settings');
  await page.check('input[name=accent][value=blue]');
  await page.check('input[name=bar][value=forest]');
  await page.reload();
  expect(await colors()).toEqual(['rgb(29, 95, 209)', 'rgb(16, 41, 31)']);
  await page.click('#btn-theme');
  expect(await colors()).toEqual(['rgb(110, 168, 255)', 'rgb(16, 41, 31)']);
});

test('un EPUB piégé ne fige pas l’application et ne définit pas d’entités', async ({ page }) => {
  const trap = `<?xml version="1.0"?><!-- <!DOCTYPE --><!DOCTYPE html SYSTEM "a>b" [<!ENTITY a "PIEGE">]>`
    + `<html xmlns="http://www.w3.org/1999/xhtml"><body><!--${'<!DOCTYPE '.repeat(100000)}--><p>Avant &a; après.</p></body></html>`;
  await importBook(page, await makeEpub({ extra: { 'O/a b.xhtml': trap } }));
  await expect(page.locator('#book-title')).toHaveText('Livre été', { timeout: 10000 });
  await expect(page.locator('#context')).toContainText('Avant');
  await expect(page.locator('#context')).not.toContainText('PIEGE');
});

test('un EPUB au texte démesuré est refusé', async ({ page }) => {
  await importBook(page, await makeEpub({ first: `<p>${'a '.repeat(11_000_000)}</p>` }));
  await expect(page.locator('#import-status')).toContainText('trop de texte', { timeout: 25000 });
});

test('le numéro de version est affiché dans les réglages', async ({ page }) => {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
  await page.click('#btn-settings');
  await expect(page.locator('#app-version')).toHaveText(`Express Reader ${version}`);
  await page.locator('#dlg-settings .about').scrollIntoViewIfNeeded();
  await expect(page.locator('#app-version')).toBeInViewport();
});

/** Glisse le doigt verticalement à partir d'un élément. */
async function swipe(page, selector, dy) {
  const box = await page.locator(selector).boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const touch = await page.context().newCDPSession(page);
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let step = 1; step <= 5; step++) {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + (dy * step) / 5 }] });
  }
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await touch.detach();
}

test('la barre du bas se réduit et se rouvre en glissant ou en touchant la poignée', async ({ page }) => {
  const speed = page.locator('footer .speed');
  await swipe(page, '#btn-dock', 80);
  await expect(speed).toBeHidden();
  await expect(page.locator('#btn-play')).toBeVisible();
  await page.reload();
  await expect(speed).toBeHidden();
  await swipe(page, '#btn-dock', -80);
  await expect(speed).toBeVisible();
  // Un glissement parti d'un bouton réduit la barre sans actionner ce bouton.
  await swipe(page, '#btn-play', 60);
  await expect(speed).toBeHidden();
  await expect(page.locator('body')).not.toHaveClass(/playing/);
  await page.click('#btn-dock');
  await expect(speed).toBeVisible();
});
