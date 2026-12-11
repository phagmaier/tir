import type { Script } from "./model.ts";

export type LeftOutKind =
  | "note"
  | "boneyard"
  | "section"
  | "synopsis"
  | "sceneNumber"
  | "titlePageField"
  | "scriptNote"
  | "revision"
  | "elementType"
  | "layout"
  | "formatting";

export interface LeftOut {
  readonly kind: LeftOutKind;
  readonly text: string;
  readonly at: number | null;
  readonly offset?: number;
}

export interface ScriptRead {
  readonly script: Script;
  readonly leftOut: readonly LeftOut[];
}

const MAX_OMISSIONS = 5_000;
const MAX_OMISSION_TEXT = 262_144;

interface OmissionRefusals {
  readonly tooMany: string;
  readonly tooMuchText: string;
}

export class OmissionBudget {
  private readonly refusals: OmissionRefusals;
  private count = 0;
  private length = 0;

  constructor(refusals: OmissionRefusals) {
    this.refusals = refusals;
  }

  omission(text: string): void {
    if (++this.count > MAX_OMISSIONS) throw new Error(this.refusals.tooMany);
    this.length += text.length;
    if (this.length > MAX_OMISSION_TEXT) throw new Error(this.refusals.tooMuchText);
  }
}
