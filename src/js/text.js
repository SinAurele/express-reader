// Traitement du texte : fonctions pures, sans DOM, testées dans test/text.test.js.

const HAS_LETTER = /[\p{L}\p{N}]/u;
const OPENING = /^[«“„‘"'([{—–-]+$/u;
const SENTENCE_END = /[.!?…]["'»”’)\]\s]*$/u;
const CLAUSE_END = /[,;:]["'»”’)\]\s]*$/u;

/**
 * Découpe un paragraphe en mots. La ponctuation isolée (« ? », « « ») est
 * rattachée à son mot : en français, elle en est séparée par une espace.
 */
export function splitWords(paragraph) {
  const words = [];
  let prefix = '';
  for (const token of paragraph.normalize('NFC').split(/\s+/u).filter(Boolean)) {
    if (HAS_LETTER.test(token)) {
      words.push(prefix + token);
      prefix = '';
    } else if (OPENING.test(token) || !words.length) {
      prefix += token + '\u00a0';
    } else {
      words[words.length - 1] += '\u00a0' + token;
    }
  }
  if (prefix && words.length) words[words.length - 1] += '\u00a0' + prefix.trim();
  return words;
}

/** Met un chapitre à plat : liste de mots + index du premier mot de chaque paragraphe. */
export function flattenChapter(paragraphs) {
  const words = [];
  const starts = [];
  for (const paragraph of paragraphs) {
    const found = splitWords(paragraph);
    if (!found.length) continue;
    starts.push(words.length);
    for (const word of found) words.push(word);
  }
  return { words, starts };
}

/** Sépare un mot en [avant, lettre fixe, après]. La lettre fixe est un peu avant le milieu. */
export function splitAtPivot(word) {
  const chars = Array.from(word);
  const isCore = (c) => HAS_LETTER.test(c);
  const first = Math.max(0, chars.findIndex(isCore));
  const length = chars.findLastIndex(isCore) - first + 1;
  const offset = length <= 1 ? 0 : length <= 5 ? 1 : length <= 9 ? 2 : length <= 13 ? 3 : 4;
  let pivot = first + offset;
  if (!isCore(chars[pivot] ?? '')) pivot = Math.max(first, pivot - 1); // évite l'apostrophe de « l'eau »
  return [chars.slice(0, pivot).join(''), chars[pivot] ?? '', chars.slice(pivot + 1).join('')];
}

export const endsSentence = (word) => SENTENCE_END.test(word);

/**
 * Durée relative de chaque mot. La moyenne est ramenée à 1 : 500 mots/min
 * restent donc 500 mots/min sur le chapitre, même avec les pauses.
 */
export function wordWeights({ words, starts }, withPauses = true) {
  if (!withPauses) return words.map(() => 1);
  const paragraphStarts = new Set(starts);
  const raw = words.map((word, i) => {
    let weight = 1;
    if (endsSentence(word)) weight += 1.2;
    else if (CLAUSE_END.test(word)) weight += 0.6;
    if (paragraphStarts.has(i + 1)) weight += 0.5;
    return weight + Math.max(0, word.length - 8) * 0.06;
  });
  const mean = raw.reduce((sum, w) => sum + w, 0) / (raw.length || 1);
  return raw.map((w) => w / mean);
}

/** Début de la phrase voisine. direction : -1 (précédente) ou 1 (suivante). */
export function jumpSentence({ words, starts }, index, direction) {
  const paragraphStarts = new Set(starts);
  const isStart = (i) => i === 0 || paragraphStarts.has(i) || endsSentence(words[i - 1]);
  if (direction > 0) {
    for (let i = index + 1; i < words.length; i++) if (isStart(i)) return i;
    return words.length - 1;
  }
  // Moins de 4 mots après le début d'une phrase, on remonte à la précédente.
  let i = Math.max(0, index - 4);
  while (i > 0 && !isStart(i)) i--;
  return i;
}

const NUMBER = String.raw`(\d+|[ivxlcdm]+|premi[eè]re?|un|une|deux(i[eè]me)?|second[e]?|trois(i[eè]me)?|quatre|quatri[eè]me|cinq|cinqui[eè]me|six(i[eè]me)?|sept(i[eè]me)?|huit(i[eè]me)?|neuf|neuvi[eè]me|dix(i[eè]me)?)`;
const HEADING = new RegExp(
  String.raw`^((chapitre|chapter|partie|livre|acte)\s+${NUMBER}(?![\p{L}\p{N}]).{0,70}|${NUMBER.slice(0, -1)})\s+partie|(prologue|[ée]pilogue|avant-propos|pr[ée]face|introduction|conclusion)\s*\.?)$`, 'iu');
const ROMAN_LINE = /^[IVXLC]+\s*\.?$/;
const LEADERS = /(\.{3,}|…|(\s\.){3,})\s*\d*$/; // « Chapitre 1 ........ 12 », dans une table des matières

export const isHeading = (line) => (HEADING.test(line) || ROMAN_LINE.test(line)) && !LEADERS.test(line);

/** Texte brut -> chapitres. Repère les titres du type « Chapitre 3 », « IV », « Épilogue ». */
export function parsePlainText(text) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n').map((line) => line.trim());
  const chapters = [];
  let current = { title: 'Début', paragraphs: [] };
  let buffer = [];
  const flush = () => {
    if (buffer.length) current.paragraphs.push(buffer.join(' '));
    buffer = [];
  };
  for (const line of lines) {
    if (!line) {
      flush();
    } else if (isHeading(line)) {
      flush();
      if (current.paragraphs.length) chapters.push(current);
      current = { title: line, paragraphs: [] };
    } else {
      buffer.push(line);
    }
  }
  flush();
  if (current.paragraphs.length) chapters.push(current);
  if (chapters.length === 1 && chapters[0].title === 'Début') chapters[0].title = 'Texte entier';
  return chapters;
}
