import { shortened } from "./layout.ts";

const NOTES_LISTED = 6;
const QUOTED_LENGTH = 30;

interface Note {
  readonly text: string;
  more: number;
}

export class NoteList {
  private readonly notes: Note[] = [];
  private readonly noteByKey = new Map<string, Note>();

  get count(): number {
    return this.notes.length;
  }

  add(text: string): void {
    this.notes.push({ text, more: 0 });
  }

  addOnce(key: string, text: () => string): void {
    const seen = this.noteByKey.get(key);
    if (seen) {
      seen.more++;
      return;
    }
    const note = { text: text(), more: 0 };
    this.noteByKey.set(key, note);
    this.notes.push(note);
  }

  listed(): string {
    const lines = this.notes.slice(0, NOTES_LISTED).map(({ text, more }) => {
      const also = more ? ` It is in ${more} more ${more === 1 ? "place" : "places"}.` : "";
      return `• ${text}${also}`;
    });
    if (this.notes.length > NOTES_LISTED) {
      lines.push(`…and ${this.notes.length - NOTES_LISTED} more.`);
    }
    return lines.join("\n");
  }
}

export function quotedOpening(text: string): string {
  const line = text
    .split("\n")
    .map((each) => each.trim())
    .find(Boolean);
  return shortened(line ?? "", QUOTED_LENGTH);
}
