import { expect, it } from "vitest";

it("has no character whose capital is shorter, which capitals' whole-text shortcut relies on", () => {
  const shorter: string[] = [];
  for (let code = 0; code <= 0x10ffff; code++) {
    if (code >= 0xd800 && code <= 0xdfff) continue;
    const char = String.fromCodePoint(code);
    if (char.toUpperCase().length < char.length) shorter.push(char);
  }
  expect(shorter).toEqual([]);
});
