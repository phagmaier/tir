import type { Clipping } from "../clipping.ts";
import type { Element, ElementType, Script } from "../model.ts";

export const el = (type: ElementType, text: string, more: Partial<Element> = {}): Element => ({
  type,
  text,
  ...more,
});

const ofType =
  (type: ElementType) =>
  (text: string, more: Partial<Element> = {}): Element =>
    el(type, text, more);
export const heading = ofType("sceneHeading");
export const action = ofType("action");
export const cue = ofType("character");
export const paren = ofType("parenthetical");
export const dialogue = ofType("dialogue");
export const transition = ofType("transition");
export const shot = ofType("shot");
export const general = ofType("general");

export const wholeElements = (...elements: Element[]): Clipping => ({
  elements,
  openStart: false,
  openEnd: false,
});
export const textPiece = (piece: Element): Clipping => ({
  elements: [piece],
  openStart: true,
  openEnd: true,
});

export const everyFormat: Script = {
  titlePage: {
    title: "Salt Line",
    credit: "Written by",
    authors: "Mara Ellison",
    source: "Based on the short story by Tomás Ruiz",
    contact: "Mara Ellison\n12 Harbour Row\nPortsmouth\nmara@example.com",
    draftDate: "Second draft\n26 November 2026",
    showDraftDate: true,
  },
  elements: [
    { type: "sceneHeading", text: "EXT. HARBOUR WALL - NIGHT" },
    { type: "action", text: "Waves break over the stone. A lamp swings above the empty quay." },
    {
      type: "action",
      text: "The gate is locked. Again. She kicks it anyway.",
      bold: [[12, 18]],
      italic: [[12, 26]],
      underline: [
        [0, 3],
        [40, 46],
      ],
    },
    { type: "character", text: "MAYA" },
    { type: "parenthetical", text: "(out of breath)" },
    { type: "dialogue", text: "Tomás said six — not seven.", bold: [[11, 14]] },
    { type: "character", text: "TOMÁS", dual: true },
    { type: "dialogue", text: "Six. I said six." },
    { type: "shot", text: "CLOSE ON THE LAMP" },
    { type: "action", text: "" },
    { type: "transition", text: "CUT TO:" },
    {
      type: "sceneHeading",
      text: "INT. HARBOUR OFFICE - CONTINUOUS",
      pageBreakBefore: true,
    },
    { type: "general", text: "A sign on the wall: “No boats after dark.”" },
    { type: "action", text: "TIDE TABLE\nHigh water 05:52\nLow water 12:07" },
    { type: "action", text: "THE END", centred: true },
  ],
};

export function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const pick = <T>(next: () => number, items: readonly T[]): T =>
  items[Math.floor(next() * items.length)] as T;

const REVISITED_PLACES = [
  "INT. KEEPER'S KITCHEN",
  "EXT. HARBOUR WALL",
  "INT. LAMP ROOM",
  "EXT. SALT MARSH",
] as const;
const REVISITED_TIMES = ["DAY", "NIGHT", "DAWN", "CONTINUOUS"] as const;
export const REVISITED_SCENES = 40;
const SCENES_PER_EMPTY_HEADING = 10;
const FIRST_EMPTY_HEADING = 6;

export function revisitedPlaces(): Element[] {
  return Array.from({ length: REVISITED_SCENES }, (_, scene) => {
    const place = REVISITED_PLACES[scene % REVISITED_PLACES.length];
    const round = Math.floor(scene / REVISITED_PLACES.length);
    const time = REVISITED_TIMES[round % REVISITED_TIMES.length];
    const empty = scene % SCENES_PER_EMPTY_HEADING === FIRST_EMPTY_HEADING;
    return [
      heading(empty ? "" : `${place} - ${time}`),
      action("The tide turns against the wall. ".repeat(2 + ((scene * 7) % 19))),
    ];
  }).flat();
}

export function featureScript(scenes: number): Element[] {
  const next = seededRandom(120);
  const words =
    "the lamp harbour keeper glass night wall boat tide stair window rope salt bell light cold dark water old long slow".split(
      " ",
    );
  const sentence = () => {
    const text = Array.from({ length: 4 + Math.floor(next() * 12) }, () => pick(next, words)).join(
      " ",
    );
    return `${text[0]?.toUpperCase()}${text.slice(1)}${pick(next, [".", ".", ".", "?", "!"])}`;
  };
  const sentences = (most: number) =>
    Array.from({ length: 1 + Math.floor(next() * most) }, sentence).join(" ");
  const names = ["MAYA", "TOMÁS", "THE KEEPER", "ISLA", "OLD FINN"];
  const script: Element[] = [];
  for (let s = 0; s < scenes; s++) {
    script.push({
      type: "sceneHeading",
      text: `${pick(next, ["INT.", "EXT."])} ${pick(next, words).toUpperCase()} - ${pick(next, ["DAY", "NIGHT"])}`,
    });
    for (let beat = 0; beat < 4 + Math.floor(next() * 12); beat++) {
      if (next() < 0.4) {
        script.push({ type: "action", text: sentences(5) });
      } else {
        script.push({ type: "character", text: pick(next, names) });
        if (next() < 0.2) script.push({ type: "parenthetical", text: `(${pick(next, words)})` });
        script.push({ type: "dialogue", text: sentences(4) });
      }
    }
    if (next() < 0.15) script.push({ type: "transition", text: "CUT TO:" });
  }
  return script;
}
