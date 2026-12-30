// Défilement des mots d'un chapitre. Ne connaît pas l'interface : il prévient par callbacks.
import { flattenChapter, jumpSentence, wordWeights } from './text.js';

const LEAD_IN = 450; // ms ajoutées au premier mot, le temps de poser le regard

export class Player {
  #timer = 0;
  #due = 0;

  constructor({ onWord, onState, onEnd }) {
    Object.assign(this, { onWord, onState, onEnd });
    this.wpm = 500;
    this.withPauses = true;
    this.playing = false;
    this.index = 0;
    this.chapter = { words: [], starts: [] };
    this.weights = [];
  }

  load(paragraphs, index = 0) {
    this.pause();
    this.chapter = flattenChapter(paragraphs);
    this.weights = wordWeights(this.chapter, this.withPauses);
    this.seek(index);
  }

  setPauses(enabled) {
    this.withPauses = enabled;
    this.weights = wordWeights(this.chapter, enabled);
  }

  seek(index) {
    this.index = Math.max(0, Math.min(index, this.chapter.words.length - 1));
    this.onWord(this.index);
    if (this.playing) this.#restart();
  }

  jump(direction) { this.seek(jumpSentence(this.chapter, this.index, direction)); }

  toggle() { this.playing ? this.pause() : this.play(); }

  play() {
    if (this.playing || !this.chapter.words.length) return;
    this.playing = true;
    this.onState(true);
    this.#restart();
  }

  pause() {
    clearTimeout(this.#timer);
    if (!this.playing) return;
    this.playing = false;
    this.onState(false);
  }

  /** Millisecondes restantes dans le chapitre à la vitesse actuelle. */
  remaining() {
    let sum = 0;
    for (let i = this.index; i < this.weights.length; i++) sum += this.weights[i];
    return (sum * 60000) / this.wpm;
  }

  #duration() { return (this.weights[this.index] * 60000) / this.wpm; }

  #restart() {
    clearTimeout(this.#timer);
    this.#due = performance.now() + LEAD_IN + this.#duration();
    this.#schedule();
  }

  // On vise une échéance absolue : les retards de setTimeout ne s'accumulent pas.
  #schedule() {
    this.#timer = setTimeout(() => this.#next(), Math.max(0, this.#due - performance.now()));
  }

  #next() {
    if (this.index >= this.chapter.words.length - 1) {
      this.pause();
      this.onEnd();
      return;
    }
    this.index++;
    this.onWord(this.index);
    this.#due = Math.max(this.#due, performance.now() - 50) + this.#duration();
    this.#schedule();
  }
}
