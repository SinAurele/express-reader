// Prépare les deux versions de l'application, sans aucune dépendance :
// - dist/ : le site, avec dans sw.js la liste des fichiers et leur empreinte ;
// - build/android-web/ : les pages embarquées dans l'APK.
import { createHash } from 'node:crypto';
import { cpSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const src = fileURLToPath(new URL('../src/', import.meta.url));
const dist = fileURLToPath(new URL('../dist/', import.meta.url));

rmSync(dist, { recursive: true, force: true });
cpSync(src, dist, { recursive: true });

// Le numéro affiché dans les réglages vient de package.json, comme celui de l'APK.
const { version: appVersion } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
function writeVersion(folder) {
  const path = `${folder}index.html`;
  writeFileSync(path, readFileSync(path, 'utf8').replace('__APP_VERSION__', appVersion));
}
writeVersion(dist);

const files = readdirSync(dist, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => `${entry.parentPath}/${entry.name}`.replaceAll('\\', '/').slice(dist.length).replace(/^\//, ''))
  .filter((file) => file !== 'sw.js' && !file.startsWith('.'))
  .sort();

const hash = createHash('sha256');
for (const file of files) hash.update(file).update(readFileSync(dist + file));
const version = hash.digest('hex').slice(0, 12);

const worker = readFileSync(`${dist}sw.js`, 'utf8')
  .replace('__VERSION__', version)
  .replace("['__FILES__']", JSON.stringify(['./', ...files]));
writeFileSync(`${dist}sw.js`, worker);

// Dans l'APK : pas de service worker, et le droit de lire les livres servis par l'application elle-même.
const android = fileURLToPath(new URL('../build/android-web/', import.meta.url));
rmSync(android, { recursive: true, force: true });
cpSync(src, android, { recursive: true });
writeVersion(android);
for (const file of ['.htaccess', 'sw.js', 'manifest.webmanifest']) rmSync(android + file);
for (const file of ['LICENSE', 'NOTICE']) cpSync(fileURLToPath(new URL(`../${file}`, import.meta.url)), android + file);
const page = readFileSync(`${android}index.html`, 'utf8');
const adapted = page.replace("connect-src 'none'", "connect-src 'self'").replace(/<link rel="manifest".*\n/, '');
if (adapted.length >= page.length || adapted.includes("'none'; base-uri")) throw new Error('index.html a changé : adapter build.js');
writeFileSync(`${android}index.html`, adapted);

console.log(`dist/ prêt : ${files.length} fichiers, version ${version}`);
