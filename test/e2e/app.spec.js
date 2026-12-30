import { expect, test } from '@playwright/test';
import JSZip from 'jszip';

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
