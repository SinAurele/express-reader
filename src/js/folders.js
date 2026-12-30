// Accès aux dossiers du téléphone. N'existe que dans l'application Android,
// qui fournit l'objet AndroidLibrary (voir android/java/.../MainActivity.java).
import { UserError } from './errors.js';

export const device = globalThis.AndroidLibrary;

/** Appelle listener avec { folders } après chaque relevé, ou { error }. */
export function onFolders(listener) {
  addEventListener('android-library', (event) => listener(event.detail));
}

export async function readFolderBook(id) {
  const response = await fetch(`/_book/${id}`);
  if (!response.ok) throw new UserError('Ce fichier n’est plus accessible. Vérifiez le dossier.');
  return response.arrayBuffer();
}
