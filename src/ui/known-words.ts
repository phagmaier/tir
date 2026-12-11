import type { EditorState } from "prosemirror-state";
import { wordKey, wordSet } from "../core/spelling.ts";
import type { Tally } from "../core/suggestions.ts";
import { tallyOf } from "./autocomplete.ts";

const learnedByTally = new WeakMap<Tally, Set<string>>();

export function learnedWords(state: EditorState): ReadonlySet<string> {
  const tally = tallyOf(state);
  if (!tally) return new Set();
  let learned = learnedByTally.get(tally);
  if (!learned) {
    learned = wordSet(
      [...tally.entries("character").values(), ...tally.entries("location").values()].flatMap(
        ({ forms }) => [...forms.keys()],
      ),
    );
    learnedByTally.set(tally, learned);
  }
  return learned;
}

export interface WritersDictionary {
  read(): Promise<readonly string[]>;
  add(word: string): Promise<void>;
}

export class DictionaryWords {
  private readonly dictionary: WritersDictionary;
  private readonly changed: () => void;
  private pending = Promise.resolve();
  private entries: readonly string[] = [];

  constructor(dictionary: WritersDictionary, changed: () => void) {
    this.dictionary = dictionary;
    this.changed = changed;
  }

  get words(): readonly string[] {
    return this.entries;
  }

  reload(): Promise<void> {
    return this.update(() => this.dictionary.read());
  }

  add(word: string): Promise<void> {
    return this.update(async () => {
      await this.dictionary.add(word);
      return this.entries.includes(word) ? this.entries : [...this.entries, word];
    });
  }

  private update(read: () => Promise<readonly string[]>): Promise<void> {
    const next = this.pending.then(async () => {
      const words = await read();
      if (words === this.entries) return;
      this.entries = words;
      this.changed();
    });
    this.pending = next.catch(() => {});
    return next;
  }
}

export class KnownWords {
  private readonly writers: DictionaryWords;
  private cached: {
    readonly learned: ReadonlySet<string>;
    readonly words: readonly string[];
    readonly all: ReadonlySet<string>;
  } | null = null;

  constructor(writers: DictionaryWords) {
    this.writers = writers;
  }

  in(state: EditorState): ReadonlySet<string> {
    const learned = learnedWords(state);
    const words = this.writers.words;
    if (this.cached?.learned !== learned || this.cached.words !== words) {
      const all = new Set(learned);
      for (const word of words) all.add(wordKey(word));
      this.cached = { learned, words, all };
    }
    return this.cached.all;
  }
}
