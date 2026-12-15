import { shortened } from "./layout.ts";

const NOTES_LISTED = 6;
const QUOTED_LENGTH = 30;

interface Note<Place> {
  readonly text: string;
  readonly place: Place | null;
  more: number;
}

export interface Noted<Place> {
  readonly listed: readonly { readonly text: string; readonly place: Place | null }[];
  readonly unlisted: number;
}

export class NoteList<Place = never> {
  private readonly notes: Note<Place>[] = [];
  private readonly noteByKey = new Map<string, Note<Place>>();

  get count(): number {
    return this.notes.length;
  }

  add(text: string, place: Place | null = null): void {
    this.notes.push({ text, place, more: 0 });
  }

  addOnce(key: string, text: () => string, place: () => Place | null = () => null): void {
    const seen = this.noteByKey.get(key);
    if (seen) {
      seen.more++;
      return;
    }
    const note = { text: text(), place: place(), more: 0 };
    this.noteByKey.set(key, note);
    this.notes.push(note);
  }

  noted(): Noted<Place> {
    const listed = this.notes.slice(0, NOTES_LISTED).map(({ text, place, more }) => {
      const also = more ? ` It is in ${more} more ${more === 1 ? "place" : "places"}.` : "";
      return { text: `${text}${also}`, place };
    });
    return { listed, unlisted: Math.max(0, this.notes.length - NOTES_LISTED) };
  }

  listed(): string {
    return listedText(this.noted());
  }
}

export function listedText({ listed, unlisted }: Noted<unknown>): string {
  const lines = listed.map(({ text }) => `• ${text}`);
  if (unlisted) lines.push(moreNotes(unlisted));
  return lines.join("\n");
}

export function moreNotes(unlisted: number): string {
  return `…and ${unlisted} more.`;
}

export function quotedOpening(text: string): string {
  const line = text
    .split("\n")
    .map((each) => each.trim())
    .find(Boolean);
  return shortened(line ?? "", QUOTED_LENGTH);
}
