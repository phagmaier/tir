import { finder } from "./find.ts";
import { capitals } from "./format.ts";
import { layoutElement } from "./layout.ts";
import type { Element } from "./model.ts";
import type { Page } from "./paginate.ts";

export interface Spot {
  readonly element: number;
  readonly offset: number;
  readonly page: number;
  readonly row: number;
}

export interface Scene extends Spot {
  readonly heading: string;
}

export interface ElementRange {
  readonly from: number;
  readonly to: number;
}

const WORDS_APART = /\s+/u;

export function headingMatcher(filter: string): ((heading: string) => boolean) | null {
  const words = filter
    .split(WORDS_APART)
    .flatMap((word) => finder({ text: word, matchCase: false, wholeWord: false }) ?? []);
  if (words.length === 0) return null;
  return (heading) => words.every((find) => find("sceneHeading", heading).length > 0);
}

interface Resume {
  readonly page: number;
  readonly offset: number;
}

export class ScriptMap {
  readonly elements: readonly Element[];
  readonly scenes: readonly Scene[];
  readonly pageCount: number;
  private readonly firstPage: Int32Array;
  private readonly firstRow: Int32Array;
  private readonly resumes = new Map<number, Resume[]>();
  private readonly pageStarts: readonly (Spot | undefined)[];
  private readonly pages: readonly Page[];

  constructor(elements: readonly Element[], pages: readonly Page[]) {
    this.elements = elements;
    this.pageCount = pages.length;
    this.pages = pages;
    this.firstPage = new Int32Array(elements.length);
    this.firstRow = new Int32Array(elements.length);
    const lastPage = new Int32Array(elements.length);
    this.pageStarts = pages.map((page) => this.readPage(page, lastPage));
    this.scenes = this.scenesIn(elements);
  }

  firstSpot(element: number): Spot | undefined {
    const page = this.firstPage[element];
    return page ? { element, offset: 0, page, row: this.firstRow[element] as number } : undefined;
  }

  pageAt(element: number, offset: number): number {
    let page = this.firstPage[element] as number;
    const resumes = this.resumes.get(element);
    if (resumes) {
      for (const resume of resumes) {
        if (offset < resume.offset) break;
        page = resume.page;
      }
    }
    return page;
  }

  lineAt(element: number, offset: number): Spot | undefined {
    if (!this.firstPage[element]) return undefined;
    const page = this.pageAt(element, offset);
    let found: Spot | undefined;
    for (const line of this.pages[page - 1]?.lines ?? []) {
      if (line.kind === "element" && line.element === element && line.start <= offset) {
        found = { element, offset: line.start, page, row: line.row };
      }
    }
    return found;
  }

  lineFrom(page: number, row: number): Spot | undefined {
    for (let number = Math.max(page, 1); number <= this.pages.length; number++) {
      const from = number === page ? row : 0;
      const line = this.pages[number - 1]?.lines.find(
        (line) => line.kind === "element" && line.row >= from,
      );
      if (line) return { element: line.element, offset: line.start, page: number, row: line.row };
    }
    return this.lastLine();
  }

  private lastLine(): Spot | undefined {
    for (let number = this.pages.length; number >= 1; number--) {
      const line = this.pages[number - 1]?.lines.findLast((line) => line.kind === "element");
      if (line) return { element: line.element, offset: line.start, page: number, row: line.row };
    }
    return undefined;
  }

  pageStart(number: number): Spot | undefined {
    return this.pageStarts[number - 1];
  }

  sceneAt(element: number): number {
    let low = 0;
    let high = this.scenes.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if ((this.scenes[mid] as Scene).element <= element) low = mid + 1;
      else high = mid;
    }
    return low - 1;
  }

  sceneRange(index: number): ElementRange | undefined {
    const scene = this.scenes[index];
    if (!scene) return undefined;
    return { from: scene.element, to: this.scenes[index + 1]?.element ?? this.elements.length };
  }

  linesInScenes(): number[] {
    const counts = new Array<number>(this.scenes.length).fill(0);
    const countLine = (element: number) => {
      const scene = this.sceneAt(element);
      if (scene >= 0) counts[scene] = (counts[scene] as number) + 1;
    };
    const splitBetweenPages = this.resumes;
    for (const { lines } of this.pages) {
      let lastRow = -1;
      for (const { kind, element, row, text } of lines) {
        if (kind !== "element" || row === lastRow || !text.trim()) continue;
        if (splitBetweenPages.has(element)) continue;
        lastRow = row;
        countLine(element);
      }
    }
    for (const element of splitBetweenPages.keys()) {
      const unsplit = layoutElement(this.elements[element] as Element);
      for (const { text } of unsplit.lines) if (text.trim()) countLine(element);
    }
    return counts;
  }

  previousScene(element: number, offset: number): Scene | undefined {
    const own = this.sceneAt(element);
    const atItsHeading = this.scenes[own]?.element === element && offset === 0;
    return this.scenes[atItsHeading ? own - 1 : own];
  }

  nextScene(element: number): Scene | undefined {
    return this.scenes[this.sceneAt(element) + 1];
  }

  private readPage({ number, lines }: Page, lastPage: Int32Array): Spot | undefined {
    let start: Spot | undefined;
    for (const line of lines) {
      if (line.kind !== "element") continue;
      const element = line.element;
      start ??= { element, offset: line.start, page: number, row: line.row };
      if (lastPage[element] === number) continue;
      if (lastPage[element] === 0) {
        this.firstPage[element] = number;
        this.firstRow[element] = line.row;
      } else {
        this.addResume(element, { page: number, offset: line.start });
      }
      lastPage[element] = number;
    }
    return start;
  }

  private addResume(element: number, resume: Resume): void {
    const resumes = this.resumes.get(element);
    if (resumes) resumes.push(resume);
    else this.resumes.set(element, [resume]);
  }

  private scenesIn(elements: readonly Element[]): Scene[] {
    const scenes: Scene[] = [];
    elements.forEach((element, index) => {
      if (element.type !== "sceneHeading") return;
      scenes.push({
        element: index,
        offset: 0,
        page: this.firstPage[index] as number,
        row: this.firstRow[index] as number,
        heading: capitals(element.text),
      });
    });
    return scenes;
  }
}
