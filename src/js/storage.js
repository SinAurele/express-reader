// Sauvegarde dans le navigateur : livres dans IndexedDB, réglages et positions dans localStorage.
// Si le stockage est refusé (navigation privée), tout reste en mémoire le temps de la visite.

const memory = new Map();
let database;

function openDatabase() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('express-reader', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('books', { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return database;
}

async function run(mode, action) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('books', mode);
    const request = action(transaction.objectStore('books'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });
}

export async function listBooks() {
  const stored = await run('readonly', (store) => store.getAll()).catch(() => []);
  // La copie en mémoire est la plus récente : elle remplace celle qui est enregistrée.
  return [...stored.filter((book) => !memory.has(book.id)), ...memory.values()].sort((a, b) => b.addedAt - a.addedAt);
}

/** Renvoie false si le livre n'a pu être gardé qu'en mémoire. */
export async function saveBook(book) {
  try {
    await run('readwrite', (store) => store.put(book));
    navigator.storage?.persist?.().catch(() => {}); // demande au navigateur de ne pas purger les livres
    return true;
  } catch {
    memory.set(book.id, book);
    return false;
  }
}

export async function deleteBook(id) {
  memory.delete(id);
  await run('readwrite', (store) => store.delete(id)).catch(() => {});
}

export function loadValue(key, fallback) {
  try { return JSON.parse(localStorage.getItem(`express-reader:${key}`)) ?? fallback; } catch { return fallback; }
}

export function saveValue(key, value) {
  try { localStorage.setItem(`express-reader:${key}`, JSON.stringify(value)); } catch { /* stockage refusé */ }
}
