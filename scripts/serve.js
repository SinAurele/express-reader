// Petit serveur de développement, accessible depuis cette machine seulement.
// Il renvoie les mêmes en-têtes de sécurité que .htaccess, pour les tester.
import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const port = Number(process.env.PORT ?? 8080);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};
const headers = Object.fromEntries([...readFileSync(`${dist}.htaccess`, 'utf8')
  .matchAll(/Header always set (\S+) "([^"]*)"/g)].map(([, name, value]) => [name, value]));

// Seuls les fichiers listés au démarrage sont servis : aucun chemin reçu n'atteint le disque.
const files = new Map(readdirSync(dist, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
  .map((entry) => `${entry.parentPath}/${entry.name}`.replaceAll('\\', '/'))
  .map((path) => [path.slice(dist.length - 1).replace(/^\/*/, '/'), readFileSync(path)]));

createServer((request, response) => {
  const path = request.url.split('?')[0].replace(/\/$/, '/index.html');
  const body = files.get(path);
  if (!body) return response.writeHead(404, headers).end();
  response.writeHead(200, { ...headers, 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(body);
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
