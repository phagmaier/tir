import { capitals } from "./format.ts";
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

interface Resume {
  readonly page: number;
  readonly offset: number;
}

export class ScriptMap {
  readonly scenes: readonly Scene[];
  readonly pageCount: number;
  private readonly firstPage: Int32Array;
  private readonly firstRow: Int32Array;
  private readonly resumes = new Map<number, Resume[]>();
  private readonly pageStarts: readonly (Spot | undefined)[];

  constructor(elements: readonly Element[], pages: readonly Page[]) {
    this.pageCount = pages.length;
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
