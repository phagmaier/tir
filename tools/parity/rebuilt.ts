import type { Element } from "../../src/core/model.ts";

export type PageFromOne = number;

export interface LinePosition {
  readonly element: number;
  readonly offset: number;
  readonly text: string;
}

export interface Note {
  readonly page: PageFromOne;
  readonly text: string;
}

export interface ShownLine {
  readonly row: number;
  readonly col: number;
  readonly text: string;
  readonly read: string;
}

export interface Rebuilt {
  readonly elements: readonly Element[];
  readonly titlePage: boolean;
  readonly labels: readonly (string | null)[];
  readonly starts: readonly (LinePosition | null)[];
  readonly pages: readonly (readonly ShownLine[])[];
  readonly notes: readonly Note[];
  readonly found: {
    readonly marks: number;
    readonly continueds: number;
    readonly mores: number;
    readonly emptyLines: number;
  };
  readonly unreadable: ReadonlySet<PageFromOne>;
  readonly actionBreaks: ReadonlySet<PageFromOne>;
}
