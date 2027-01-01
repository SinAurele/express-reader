import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { expect, test } from '@playwright/test';
import { novel } from './make-pdf.js';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2' };
const ORIGIN = 'https://appassets.androidplatform.net';

// Remplace la partie Java par un double, et joue l'application avec ses fichiers Android.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const books = [{ id: 'b1', name: 'Été.txt', size: 40 }, { id: 'b2', name: 'Perdu.epub', size: 10 }, { id: 'b3', name: 'Roman.pdf', size: 900 }];
    let folders = [];
    const send = (detail) => setTimeout(() => dispatchEvent(new CustomEvent('android-library', { detail })));
    globalThis.calls = [];
    globalThis.AndroidLibrary = {
      addFolder() { folders = [{ id: 'd1', name: 'Documents/Livres', available: true, books }, { id: 'd2', name: 'Carte SD', available: false, books: [] }]; send({ folders }); },
      removeFolder(id) { folders = folders.filter((f) => f.id !== id); send({ folders }); },
      scan() { send({ folders }); },
      keepScreenOn(on) { globalThis.calls.push(`écran ${on}`); },
      setDark(dark) { globalThis.calls.push(`nuit ${dark}`); },
    };
  });
  await page.route('**/*', async (route) => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== ORIGIN) return route.abort();
    if (pathname === '/_book/b1') return route.fulfill({ body: 'Chapitre 1\nBonjour.\n\nChapitre 2\nFin.' });
    if (pathname === '/_book/b3') return route.fulfill({ body: novel().buffer });
    const body = await readFile(`build/android-web${pathname}`).catch(() => null);
    return body ? route.fulfill({ body, contentType: TYPES[extname(pathname)] }) : route.fulfill({ status: 404 });
  });
  await page.goto(`${ORIGIN}/index.html`);
  await page.click('#btn-library');
});

test('on ajoute un dossier, on y choisit un livre, et sa position est retrouvée', async ({ page }) => {
  await page.click('#btn-add-folder');
  await expect(page.locator('#folder-list')).toContainText('Documents/Livres3 livres');
  await expect(page.locator('#folder-list')).toContainText('Dossier introuvable');
  await page.fill('#folder-search', 'ete');
  await expect(page.locator('#folder-books li')).toHaveCount(1);
  await page.click('#folder-books button');
  await expect(page.locator('#book-title')).toHaveText('Été');
  await page.click('#btn-play');
  await page.click('#btn-next');
  await expect(page.locator('#chapter-title')).toHaveText('Chapitre 2');
  await page.click('#btn-library');
  await page.click('#folder-books button');
  await expect(page.locator('#chapter-title')).toHaveText('Chapitre 2');
  expect(await page.evaluate(() => globalThis.calls)).toContain('écran true');
});

test('un fichier disparu donne un message, et un dossier se retire', async ({ page }) => {
  await page.click('#btn-add-folder');
  await page.click('#folder-books li:nth-child(2) button');
  await expect(page.locator('#import-status')).toContainText('plus accessible');
  await page.click('#folder-list li:first-child button');
  await expect(page.locator('#folder-list li')).toHaveCount(1);
});

test('un PDF d’un dossier s’ouvre dans l’application Android', async ({ page }) => {
  await page.click('#btn-add-folder');
  await page.fill('#folder-search', 'roman');
  await page.click('#folder-books button');
  await expect(page.locator('#book-title')).toHaveText('Roman d\'été');
  await expect(page.locator('#chapter-title')).toHaveText('Le départ');
});

test('la mise à jour se vérifie puis s’installe depuis les réglages', async ({ page }) => {
  await page.addInitScript(() => {
    const send = (state) => setTimeout(() => dispatchEvent(new CustomEvent('android-update', { detail: { state, version: '9.9.9' } })));
    Object.assign(globalThis.AndroidLibrary, {
      appVersion: () => '0.6.0',
      checkUpdate: () => send('available'),
      installUpdate: () => send('downloading'),
    });
  });
  await page.reload();
  await page.click('#btn-settings');
  await expect(page.locator('#app-version')).toHaveText(/Express Reader \d+\.\d+\.\d+/);
  await expect(page.locator('#update-version')).toHaveText('Version installée : 0.6.0');
  await expect(page.locator('#btn-install-update')).toBeHidden();
  await page.click('#btn-check-update');
  await expect(page.locator('#update-status')).toContainText('9.9.9 est disponible');
  await expect(page.locator('#btn-install-update')).toBeInViewport({ ratio: 0.95 });
  await page.click('#btn-install-update');
  await expect(page.locator('#update-status')).toContainText('Téléchargement');
  await expect(page.locator('#btn-install-update')).toBeDisabled();
  await page.evaluate(() => dispatchEvent(new CustomEvent('android-update', { detail: { state: 'confirm', version: '' } })));
  await expect(page.locator('#btn-install-update')).toBeEnabled();
  await expect(page.locator('#btn-check-update')).toBeEnabled();
  await page.evaluate(() => dispatchEvent(new CustomEvent('android-update', { detail: { state: 'cancelled', version: '', reason: 'INSTALL_FAILED_ABORTED' } })));
  await expect(page.locator('#update-status')).toContainText('Raison donnée par Android : INSTALL_FAILED_ABORTED');
});
