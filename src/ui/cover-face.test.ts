import { readFileSync } from "node:fs";
import fontkit from "@cantoo/fontkit";
import { expect, it } from "vitest";
import { coverFaceHolds } from "./cover-face.ts";

const LAST_CODE_POINT = 0x10ffff;
const CMAP_TERMINATOR = 0xffff;

it("takes the cover face to hold exactly the characters of the bundled Newsreader", () => {
  const file = readFileSync(new URL("./fonts/Newsreader-Variable.ttf", import.meta.url));
  const font = fontkit.create(new Uint8Array(file));
  if (!("characterSet" in font)) throw new Error("The file holds a collection, not one font.");
  const held = new Set(font.characterSet);
  held.delete(CMAP_TERMINATOR);
  const wrong: string[] = [];
  for (let code = 0; code <= LAST_CODE_POINT; code++) {
    if (coverFaceHolds(String.fromCodePoint(code)) !== held.has(code)) {
      wrong.push(code.toString(16));
    }
  }
  expect(wrong).toEqual([]);
});
