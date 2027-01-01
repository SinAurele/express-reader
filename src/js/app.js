// Interface : relie la page au lecteur (player), à l'import (epub, text) et à la sauvegarde.
import { parseEpub } from './epub.js';
import { device, onFolders, readFolderBook } from './folders.js';
import { parsePdf } from './pdf.js';
import { Player } from './player.js';
import { SAMPLE } from './sample.js';
import { deleteBook, listBooks, loadValue, saveBook, saveValue } from './storage.js';
import { UserError } from './errors.js';
import { parsePlainText, splitAtPivot } from './text.js';
import { setUpUpdates } from './update.js';

const $ = (id) => document.getElementById(id);
const PRESETS = [250, 350, 500, 700];
const CHAPTER_START_WORDS = 15; // en deçà, « précédent » va au chapitre d'avant, même si la lecture vient de repartir
const CONTEXT_WORDS = 60; // mots gardés de chaque côté du mot en cours
const CONTEXT_CHUNK = 240; // mots ajoutés d'avance, pour ne pas refaire le bloc à chaque mot
const PLAY_ICON = 'M7 4v16l13-8z';
const PAUSE_ICON = 'M6 4h4v16H6zM14 4h4v16h-4z';

const SUN = 'M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6L19 19M5 19l1.4-1.4M17.6 6.4L19 5';
const MOON = 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z';
const MAX_FILE_BYTES = 150 * 1024 * 1024;
const MAX_TITLE = 200;
const DOUBLE_TAP = 600; // ms
const CONFIRM_TIMEOUT = 5000; // ms
const TRASH_ICON = 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3';
const PENCIL_ICON = 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4';

const settings = { wpm: 350, marker: 'both', size: 100, pauses: true, theme: 'auto', keepText: false, accent: 'red', bar: 'default', dockSmall: false, ...loadValue('settings', {}) };
let book = SAMPLE;
let chapterIndex = 0;
let wakeLock = null;
let importing = 0;

const player = new Player({ onWord: showWord, onState: showState, onEnd: showChapterEnd });

// --- Affichage du mot ---

function showWord(index) {
  const [before, pivot, after] = splitAtPivot(player.chapter.words[index] ?? '');
  $('before').textContent = before;
  $('pivot').textContent = pivot;
  $('after').textContent = after;
  fitWord();
  $('progress').value = index;
  showRemaining();
  if (!player.playing || settings.keepText) showContext();
}

/** Réduit les mots trop longs pour qu'ils tiennent à l'écran sans déplacer le pivot. */
function fitWord() {
  const word = $('word');
  word.style.setProperty('--fit', 1);
  const stage = $('stage').getBoundingClientRect();
  const center = stage.width * 0.38;
  const half = $('pivot').getBoundingClientRect().width / 2;
  const left = $('before').getBoundingClientRect().width + half;
  const right = $('after').getBoundingClientRect().width + half;
  const fit = Math.min(1, (center - 10) / (left || 1), (stage.width - center - 10) / (right || 1));
  if (fit < 1) word.style.setProperty('--fit', fit);
}

function showRemaining() {
  const seconds = Math.ceil(player.remaining() / 1000);
  $('remaining').textContent = seconds < 60 ? `reste ${seconds} s` : `reste ${Math.round(seconds / 60)} min`;
}

let shown = { chapter: null, from: 0, to: 0, now: null }; // morceau de chapitre présent dans #context

/** Affiche le texte autour du mot en cours. Tant qu'il est déjà là, seul le surlignage bouge. */
function showContext() {
  const { chapter, index } = player;
  const margin = Math.min(chapter.words.length, index + CONTEXT_WORDS);
  if (shown.chapter !== chapter || index < shown.from || margin > shown.to) fillContext();
  shown.now?.classList.remove('now');
  shown.now = $('context').querySelector(`[data-index="${index}"]`);
  shown.now?.classList.add('now');
  scrollContext();
}

function fillContext() {
  const { chapter, index } = player;
  const { words, starts } = chapter;
  // On part d'un début de paragraphe si possible : les lignes gardent alors la même coupe d'un morceau à l'autre.
  const start = starts.findLast((i) => i <= index - CONTEXT_WORDS) ?? 0;
  const from = index - start < 600 ? start : index - CONTEXT_WORDS;
  const to = Math.min(words.length, index + CONTEXT_WORDS + CONTEXT_CHUNK);
  const breaks = new Set(starts);
  const nodes = [];
  for (let i = from; i < to; i++) {
    if (breaks.has(i) && i > from) nodes.push(document.createElement('br'));
    const span = document.createElement('span');
    span.textContent = words[i];
    span.dataset.index = i;
    nodes.push(span, ' ');
  }
  $('context').replaceChildren(...nodes);
  shown = { chapter, from, to, now: null };
}

/** Garde la ligne en cours au milieu. Ne défile que si l'on a changé de ligne. */
function scrollContext() {
  if (!shown.now) return;
  const context = $('context');
  const top = Math.max(0, shown.now.offsetTop - context.offsetTop - (context.clientHeight - shown.now.offsetHeight) / 2);
  if (Math.abs(context.scrollTop - top) > 2) context.scrollTop = top;
}

function showState(playing) {
  document.body.classList.toggle('playing', playing);
  $('play-icon').setAttribute('d', playing ? PAUSE_ICON : PLAY_ICON);
  $('btn-play').setAttribute('aria-label', playing ? 'Arrêter' : 'Lire');
  if (!playing || settings.keepText) showContext();
  if (!playing) savePosition();
  keepScreenOn(playing);
}

async function keepScreenOn(on) {
  if (device) { device.keepScreenOn(on); return; }
  try {
    if (on) {
      const lock = await navigator.wakeLock.request('screen');
      if (player.playing && !wakeLock) wakeLock = lock; else await lock.release();
    } else {
      const lock = wakeLock;
      wakeLock = null;
      await lock?.release();
    }
  } catch { /* non disponible sur ce navigateur */ }
}

// --- Livre et chapitres ---

function savePosition() {
  saveValue(`position:${book.id}`, { chapter: chapterIndex, word: player.index });
}

function openBook(next) {
  if (player.playing) player.pause();
  book = next;
  const position = loadValue(`position:${book.id}`, { chapter: 0, word: 0 });
  openChapter(Math.min(position.chapter, book.chapters.length - 1), position.word);
  // Retenu seulement une fois ouvert : un livre qui fait planter n'est pas rechargé à chaque démarrage.
  saveValue('last-book', book.id);
}

function openChapter(index, word = 0) {
  if (player.playing) player.pause();
  chapterIndex = index;
  const chapter = book.chapters[index];
  $('chapter-end').hidden = true;
  $('reader').hidden = false;
  $('book-title').textContent = book.title;
  $('chapter-title').textContent = chapter.title;
  const place = `${index + 1}/${book.chapters.length}`;
  $('chapter-count').textContent = place;
  $('btn-chapter-list').setAttribute('aria-label', `Choisir un chapitre, ${place}`);
  $('btn-next-chapter').disabled = index === book.chapters.length - 1;
  player.load(chapter.paragraphs, word);
  $('progress').max = player.chapter.words.length - 1;
  $('progress').value = player.index;
  savePosition();
}

function showChapterEnd() {
  const next = book.chapters[chapterIndex + 1];
  $('reader').hidden = true;
  $('chapter-end').hidden = false;
  $('end-label').textContent = next ? 'Chapitre terminé' : 'Livre terminé';
  $('end-title').textContent = book.chapters[chapterIndex].title;
  $('btn-next').textContent = next ? 'Passer au chapitre suivant' : 'Reprendre au début du livre';
  $('btn-next').focus({ preventScroll: true });
}

function startChapter(index) {
  openChapter(index);
  player.play();
}

/** Quitte l'écran de fin si on se déplace dans le chapitre. */
function returnToReader() {
  $('chapter-end').hidden = true;
  $('reader').hidden = false;
}

const atChapterEnd = () => !$('chapter-end').hidden;
const nextChapter = () => startChapter(chapterIndex + 1 < book.chapters.length ? chapterIndex + 1 : 0);
const togglePlay = () => (atChapterEnd() ? nextChapter() : player.toggle());

/** Change de chapitre sans interrompre la lecture si elle est en cours. */
function goToChapter(index) {
  const wasPlaying = player.playing;
  openChapter(index);
  if (wasPlaying) player.play();
}

/** Revient au début du chapitre, ou au chapitre précédent si l'on y est déjà. */
function previousChapter() {
  const started = atChapterEnd() || player.index >= CHAPTER_START_WORDS;
  goToChapter(started ? chapterIndex : Math.max(0, chapterIndex - 1));
}

const move = (action) => { returnToReader(); action(); };

// --- Réglages ---

function setSpeed(wpm) {
  settings.wpm = Math.max(100, Math.min(1000, wpm));
  player.wpm = settings.wpm;
  $('wpm').value = settings.wpm;
  $('wpm-value').textContent = settings.wpm;
  for (const button of $('presets').children) button.setAttribute('aria-pressed', Number(button.value) === settings.wpm);
  showRemaining();
  saveValue('settings', settings);
}

function applySettings() {
  document.body.dataset.marker = settings.marker;
  document.body.classList.toggle('keep-text', settings.keepText);
  document.body.style.setProperty('--size', settings.size / 100);
  document.documentElement.dataset.accent = settings.accent;
  document.documentElement.dataset.bar = settings.bar;
  syncBarColor();
  player.setPauses(settings.pauses);
  if (player.chapter.words.length) { fitWord(); showRemaining(); }
  saveValue('settings', settings);
}

/** Réduit la barre du bas aux boutons de lecture, ou la rouvre. */
function setDock(small) {
  settings.dockSmall = small;
  document.body.classList.toggle('dock-small', small);
  const label = small ? 'Afficher toutes les commandes' : 'Réduire les commandes';
  $('btn-dock').setAttribute('aria-expanded', !small);
  $('btn-dock').setAttribute('aria-label', label);
  $('btn-dock').title = label;
  fitWord();
  scrollContext();
  saveValue('settings', settings);
}

let dark = false;

/** Accorde la barre de navigation d'Android avec la barre du bas. */
function syncBarColor() {
  device?.setBarColor?.(getComputedStyle(document.documentElement).getPropertyValue('--dock').trim());
}

function setTheme(theme) {
  settings.theme = theme;
  dark = globalThis.applyTheme(theme);
  $('set-theme').value = theme;
  $('theme-icon').setAttribute('d', dark ? SUN : MOON);
  const label = dark ? 'Passer en mode jour' : 'Passer en mode nuit';
  $('btn-theme').setAttribute('aria-label', label);
  $('btn-theme').title = label;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#121113' : '#ffffff');
  device?.setDark(dark);
  syncBarColor();
  saveValue('settings', settings);
}

// --- Bibliothèque ---

function listItem(title, detail, onClick, current) {
  const item = document.createElement('li');
  const button = document.createElement('button');
  const small = document.createElement('small');
  small.textContent = detail;
  button.append(title, small);
  button.setAttribute('aria-current', current);
  button.onclick = onClick;
  item.append(button);
  return item;
}

async function showLibrary() {
  const books = [...await listBooks(), SAMPLE];
  $('books').replaceChildren(...books.map((entry) => {
    const count = entry.chapters.length;
    const item = listItem(entry.title, `${count} chapitre${count > 1 ? 's' : ''}`, () => {
      openBook(entry);
      $('dlg-library').close();
    }, entry.id === book.id);
    if (entry !== SAMPLE) item.append(renameButton(entry, item), deleteButton(entry));
    return item;
  }));
}

function iconButton(label, path) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'quiet icon';
  button.title = label;
  button.setAttribute('aria-label', label);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  shape.setAttribute('d', path);
  svg.append(shape);
  button.append(svg);
  return button;
}

/** La corbeille demande un second toucher avant de supprimer. */
function deleteButton(entry) {
  const button = iconButton(`Supprimer « ${entry.title} »`, TRASH_ICON);
  let asked = 0;
  button.onclick = async () => {
    if (!asked) {
      asked = Date.now();
      button.className = 'confirm';
      button.removeAttribute('aria-label');
      button.textContent = 'Supprimer ?';
      // Sans réponse, la corbeille revient.
      setTimeout(() => button.replaceWith(deleteButton(entry)), CONFIRM_TIMEOUT);
      return;
    }
    if (Date.now() - asked < DOUBLE_TAP) return; // un double toucher ne confirme pas
    await deleteBook(entry.id);
    if (entry.id === book.id) openBook(SAMPLE);
    showLibrary();
  };
  return button;
}

/** Remplace la ligne du livre par un champ pour changer son titre. */
function renameButton(entry, item) {
  const button = iconButton(`Renommer « ${entry.title} »`, PENCIL_ICON);
  button.dataset.rename = entry.id;
  button.onclick = () => {
    const form = document.createElement('div');
    form.className = 'rename';
    const input = document.createElement('input');
    input.value = entry.title;
    input.maxLength = MAX_TITLE;
    input.setAttribute('aria-label', 'Nouveau titre');
    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'primary';
    save.textContent = 'Enregistrer';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'quiet';
    cancel.textContent = 'Annuler';
    cancel.onclick = showLibrary;
    save.onclick = () => renameBook(entry, input.value);
    input.onkeydown = (event) => {
      if (event.key === 'Enter' && !event.isComposing) renameBook(entry, input.value);
      // Échap annule la saisie sans fermer la fenêtre.
      if (event.key === 'Escape') {
        event.preventDefault();
        showLibrary().then(() => $('books').querySelector(`[data-rename="${CSS.escape(entry.id)}"]`)?.focus());
      }
    };
    form.append(input, save, cancel);
    item.replaceChildren(form);
    input.select();
  };
  return button;
}

async function renameBook(entry, value) {
  const title = value.trim().slice(0, MAX_TITLE);
  if (title && title !== entry.title) {
    const kept = await saveBook({ ...entry, title });
    $('import-status').textContent = kept ? '' : 'Titre changé, mais ce navigateur ne peut pas le conserver.';
    if (entry.id === book.id) {
      book.title = title;
      $('book-title').textContent = title;
    }
  }
  await showLibrary();
}

async function addBook(title, chapters, id = `b${Date.now()}`) {
  if (!chapters.length) throw new UserError('Aucun texte à lire.');
  const added = { id, title, chapters, addedAt: Date.now() };
  const kept = await saveBook(added);
  openBook(added);
  $('import-status').textContent = kept ? '' : 'Livre ouvert, mais ce navigateur ne peut pas le conserver.';
  if (kept) $('dlg-library').close();
  else showLibrary();
}

function decodeText(buffer) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
  catch { return new TextDecoder('windows-1252').decode(buffer); }
}

function showImportError(error) {
  if (!(error instanceof UserError)) console.error(error);
  $('import-status').textContent = error instanceof UserError ? error.message : 'Ce livre n’a pas pu être lu.';
}

/** Lit un livre fourni par `load`, puis l'ouvre. */
async function importBook({ name, size, id }, load) {
  $('import-status').textContent = `Ouverture de ${name}…`;
  importing++;
  try {
    if (size > MAX_FILE_BYTES) throw new UserError('Fichier trop volumineux (150 Mo maximum).');
    const data = await load();
    const isZip = new Uint8Array(data, 0, Math.min(2, data.byteLength)).join() === '80,75';
    const isPdf = new TextDecoder('latin1').decode(data.slice(0, 1024)).includes('%PDF-');
    if (isZip || /\.epub$/i.test(name)) {
      const { title, chapters } = await parseEpub(data);
      await addBook(title, chapters, id);
    } else if (isPdf || /\.pdf$/i.test(name)) {
      const { title, chapters } = await parsePdf(data, (page, total) => {
        if (total > 20 && page % 10 === 0) $('import-status').textContent = `Lecture du PDF : page ${page} sur ${total}…`;
      });
      await addBook(title || name.replace(/\.pdf$/i, ''), chapters, id);
    } else if (/\.txt$/i.test(name)) {
      await addBook(name.replace(/\.txt$/i, ''), parsePlainText(decodeText(data)), id);
    } else {
      throw new UserError('Format non pris en charge : choisissez un EPUB, un PDF ou un fichier .txt.');
    }
  } catch (error) {
    showImportError(error);
  } finally {
    importing--;
  }
}

// --- Dossiers du téléphone (application Android seulement) ---

let folders = [];

async function openFolderBook(entry) {
  const id = `f${entry.id}`;
  const opened = (await listBooks()).find((known) => known.id === id);
  if (opened) { openBook(opened); $('dlg-library').close(); return; }
  await importBook({ ...entry, id }, () => readFolderBook(entry.id));
}

function showFolders() {
  $('folder-list').replaceChildren(...folders.map((folder) => {
    const item = document.createElement('li');
    const name = document.createElement('span');
    const detail = document.createElement('small');
    detail.textContent = folder.available ? `${folder.books.length} livre${folder.books.length > 1 ? 's' : ''}` : 'Dossier introuvable';
    name.append(folder.name, detail);
    const remove = document.createElement('button');
    remove.className = 'quiet';
    remove.textContent = 'Retirer';
    remove.onclick = () => device.removeFolder(folder.id);
    item.append(name, remove);
    return item;
  }));
  showFolderBooks();
}

function showFolderBooks() {
  const plain = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const query = plain($('folder-search').value.trim());
  const books = folders.flatMap((folder) => folder.books.map((entry) => ({ ...entry, folder: folder.name })))
    .filter((entry) => plain(entry.name).includes(query))
    .sort((a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true }));
  $('folder-search').hidden = !folders.some((folder) => folder.books.length);
  $('folder-books').replaceChildren(...books.map((entry) => listItem(
    entry.name.replace(/\.(epub|pdf|txt)$/i, ''), entry.folder, () => openFolderBook(entry), book.id === `f${entry.id}`)));
}

function showChapters() {
  $('chapters').replaceChildren(...book.chapters.map((chapter, i) => {
    const words = chapter.paragraphs.reduce((sum, p) => sum + p.split(/\s+/).length, 0);
    const minutes = Math.max(1, Math.round(words / settings.wpm));
    return listItem(chapter.title, `environ ${minutes} min`, () => {
      openChapter(i);
      $('dlg-chapters').close();
    }, i === chapterIndex);
  }));
}

function openDialog(id, prepare) {
  player.pause();
  prepare?.();
  $(id).showModal();
}

// --- Événements ---

$('presets').append(...PRESETS.map((wpm) => {
  const button = document.createElement('button');
  button.value = wpm;
  button.textContent = wpm;
  button.setAttribute('aria-label', `${wpm} mots par minute`);
  button.onclick = () => setSpeed(wpm);
  return button;
}));

$('stage').onclick = () => player.toggle();
$('btn-play').onclick = togglePlay;
$('btn-next').onclick = nextChapter;
$('btn-replay').onclick = () => startChapter(chapterIndex);
$('btn-back').onclick = () => move(() => player.jump(-1));
$('btn-forward').onclick = () => { if (!atChapterEnd()) player.jump(1); };
$('btn-slower').onclick = () => setSpeed(settings.wpm - 25);
$('btn-faster').onclick = () => setSpeed(settings.wpm + 25);
$('wpm').oninput = (event) => setSpeed(Number(event.target.value));
$('progress').oninput = (event) => move(() => player.seek(Number(event.target.value)));
$('progress').onchange = savePosition;
$('context').onclick = (event) => {
  const index = event.target.dataset.index;
  if (index !== undefined) { player.seek(Number(index)); savePosition(); }
};

$('btn-library').onclick = () => openDialog('dlg-library', () => { showLibrary(); device?.scan(); });
$('folders').hidden = !device;
setUpUpdates($);
$('btn-add-folder').onclick = () => device.addFolder();
$('folder-search').oninput = showFolderBooks;
onFolders(({ folders: found, error }) => {
  if (error) { $('import-status').textContent = error; return; }
  folders = found;
  showFolders();
});
$('btn-chapters').onclick = $('btn-chapter-list').onclick = () => {
  openDialog('dlg-chapters', showChapters);
  $('chapters').children[chapterIndex].scrollIntoView({ block: 'center' });
};
$('btn-previous-chapter').onclick = previousChapter;
$('btn-next-chapter').onclick = () => goToChapter(chapterIndex + 1);
$('btn-settings').onclick = () => openDialog('dlg-settings');
$('file').onchange = async (event) => {
  const [file] = event.target.files;
  if (file) await importBook(file, () => file.arrayBuffer());
  event.target.value = '';
};
$('paste').value = loadValue('draft', '');
$('paste').oninput = (event) => saveValue('draft', event.target.value);
$('btn-paste').onclick = async () => {
  try {
    const text = $('paste').value.trim();
    await addBook(text.slice(0, 40) + (text.length > 40 ? '…' : ''), parsePlainText(text));
    $('paste').value = '';
    saveValue('draft', '');
  } catch (error) {
    showImportError(error);
  }
};

// Toucher en dehors d'une fenêtre la ferme. Le geste doit commencer et finir dehors :
// sélectionner du texte puis relâcher à côté ne ferme rien.
for (const dialog of document.querySelectorAll('dialog')) {
  const outside = (event) => {
    const box = dialog.getBoundingClientRect();
    return event.target === dialog && (event.clientX < box.left || event.clientX > box.right
      || event.clientY < box.top || event.clientY > box.bottom);
  };
  let started = false;
  dialog.addEventListener('pointerdown', (event) => { started = outside(event); });
  dialog.addEventListener('click', (event) => { if (started && !importing && outside(event)) dialog.close(); });
}

for (const name of ['accent', 'bar']) {
  for (const input of document.querySelectorAll(`input[name=${name}]`)) {
    input.checked = input.value === settings[name];
    input.onchange = () => { settings[name] = input.value; applySettings(); };
  }
}

// Glisser la barre du bas vers le bas la réduit, vers le haut la rouvre. Les curseurs gardent leur geste.
const SWIPE = 30; // px
const dock = document.querySelector('footer');
let swipeFrom = null;
let swiped = false;
dock.addEventListener('pointerdown', (event) => {
  swiped = false;
  swipeFrom = event.target.matches('input') ? null : { x: event.clientX, y: event.clientY, id: event.pointerId };
});
addEventListener('pointerup', (event) => {
  if (swipeFrom?.id !== event.pointerId) return;
  const dx = event.clientX - swipeFrom.x;
  const dy = event.clientY - swipeFrom.y;
  swipeFrom = null;
  if (Math.abs(dy) < SWIPE || Math.abs(dy) < Math.abs(dx)) return;
  swiped = true;
  setDock(dy > 0);
});
addEventListener('pointercancel', () => { swipeFrom = null; });
// Un glissement parti d'un bouton ne doit pas aussi l'actionner.
dock.addEventListener('click', (event) => {
  if (swiped) { event.stopPropagation(); event.preventDefault(); }
  swiped = false;
}, true);
$('btn-dock').onclick = () => setDock(!settings.dockSmall);

$('btn-theme').onclick = () => setTheme(dark ? 'light' : 'dark');
$('set-theme').onchange = (event) => setTheme(event.target.value);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => setTheme(settings.theme));

$('set-marker').value = settings.marker;
$('set-size').value = settings.size;
$('set-pauses').checked = settings.pauses;
$('set-keep-text').checked = settings.keepText;
$('set-marker').onchange = (event) => { settings.marker = event.target.value; applySettings(); };
$('set-size').oninput = (event) => { settings.size = Number(event.target.value); applySettings(); };
$('set-keep-text').onchange = (event) => { settings.keepText = event.target.checked; applySettings(); };
$('set-pauses').onchange = (event) => { settings.pauses = event.target.checked; applySettings(); };

const SHORTCUTS = {
  ' ': togglePlay,
  PageUp: () => $('btn-previous-chapter').click(),
  PageDown: () => $('btn-next-chapter').click(),
  ArrowLeft: () => $('btn-back').click(),
  ArrowRight: () => $('btn-forward').click(),
  ArrowUp: () => setSpeed(settings.wpm + 25),
  ArrowDown: () => setSpeed(settings.wpm - 25),
};
document.addEventListener('keydown', (event) => {
  if (document.querySelector('dialog[open]') || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.target.matches('input') || (event.key === ' ' && event.target.matches('button'))) return;
  const action = SHORTCUTS[event.key];
  if (action) { event.preventDefault(); action(); }
});
document.addEventListener('visibilitychange', () => { if (document.hidden) { player.pause(); savePosition(); } });
window.addEventListener('resize', () => { fitWord(); scrollContext(); });
document.fonts?.ready.then(fitWord);

// --- Démarrage ---

setTheme(settings.theme);
setDock(settings.dockSmall);
applySettings();
setSpeed(settings.wpm);
openBook(SAMPLE.id === loadValue('last-book', SAMPLE.id) ? SAMPLE
  : (await listBooks()).find((entry) => entry.id === loadValue('last-book')) ?? SAMPLE);

// Version hors ligne : après la première visite, tout est servi depuis l'appareil.
if (!device) navigator.serviceWorker?.register('sw.js').catch(() => { /* aperçu ou navigateur sans prise en charge */ });
