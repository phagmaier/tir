import { describe, expect, it } from "vitest";
import { draftExportBase, isSafeName, safeName, uniqueName } from "./file-names.ts";

const unsafe: [title: string, name: string][] = [
  ["Salt Line", "Salt Line"],
  ["Act 1/2", "Act 1-2"],
  ["back\\slash|pipe", "back-slash-pipe"],
  ["../../etc/passwd", "-..-etc-passwd"],
  ["..", "Untitled"],
  [".", "Untitled"],
  [".git", "git"],
  ["  ...And Justice for All", "And Justice for All"],
  ["Salt Line: Redux", "Salt Line - Redux"],
  ["10:30 to Yuma", "10-30 to Yuma"],
  ['The "Big" One', "The 'Big' One"],
  ["Who Killed Bambi?", "Who Killed Bambi"],
  ["<*>", "Untitled"],
  ["The End.", "The End"],
  ["Wait...   ", "Wait"],
  ["  Salt\tLine\n\nRedux  ", "Salt Line Redux"],
  ["Salt\u0000Line\u007f", "Salt Line"],
  ["\u202Etxt.exe", "txt.exe"],
  ["Con", "Con_"],
  ["nul", "nul_"],
  ["LPT1.notes", "LPT1_.notes"],
  ["com² ", "com²_"],
  ["Console", "Console"],
  ["Aux Arcs", "Aux Arcs"],
  ["", "Untitled"],
  ["   ", "Untitled"],
  ["\uD800", "Untitled"],
  ["東京物語", "東京物語"],
  ["Ninety Miles of Snow ❄️", "Ninety Miles of Snow ❄️"],
];

const temporaryEndings: [title: string, name: string][] = [
  ["Ideas.tmp", "Ideas.tmp_"],
  ["Notes.TMP. ", "Notes.TMP_"],
  ["Ideas.tmpl", "Ideas.tmpl"],
];

describe("safe names", () => {
  it("turn unsafe titles into one readable entry of a folder", () => {
    for (const [title, name] of unsafe) expect([title, safeName(title)]).toEqual([title, name]);
  });

  it("never end in .tmp, which backup leaves out as a write's leftover", () => {
    for (const [title, name] of temporaryEndings) {
      expect([title, safeName(title)]).toEqual([title, name]);
    }
  });

  it("keep accents, composed whichever way the title had them", () => {
    expect(safeName("Toma\u0301s")).toBe("Tom\u00e1s");
    expect(safeName("Tom\u00e1s")).toBe("Tom\u00e1s");
  });

  it("are cut to 120 bytes of UTF-8 between characters", () => {
    expect(safeName("a".repeat(300))).toBe("a".repeat(120));
    expect(safeName("é".repeat(100))).toBe("é".repeat(60));
  });

  it("keep a character of several code points whole or leave it out", () => {
    const family = "👨‍👩‍👧";
    expect(new TextEncoder().encode(family)).toHaveLength(18);
    expect(safeName(`${"a".repeat(102)}${family}`)).toBe(`${"a".repeat(102)}${family}`);
    expect(safeName(`${"a".repeat(103)}${family}`)).toBe("a".repeat(103));
  });

  it("lose the spaces and dots a cut leaves at their end", () => {
    expect(safeName(`${"a".repeat(118)}. b`)).toBe("a".repeat(118));
  });

  it("are all names the Rust side accepts", () => {
    for (const [title] of [...unsafe, ...temporaryEndings]) {
      expect(isSafeName(safeName(title))).toBe(true);
    }
    expect(isSafeName(safeName("x".repeat(400)))).toBe(true);
  });
});

describe("unique names", () => {
  it("number a name already in the folder, ignoring capitals and accents' encoding", () => {
    expect(uniqueName("Salt Line", ["README.md", "Low Tide"])).toBe("Salt Line");
    expect(uniqueName("Salt Line", ["Salt Line"])).toBe("Salt Line 2");
    expect(uniqueName("Salt Line", ["salt line", "SALT LINE 2"])).toBe("Salt Line 3");
    expect(uniqueName("Tom\u00e1s", ["Toma\u0301s"])).toBe("Tom\u00e1s 2");
    expect(uniqueName("..", ["Untitled"])).toBe("Untitled 2");
    expect(uniqueName("Con", ["con_"])).toBe("Con_ 2");
  });

  it("count both small sigmas as one letter, as each has the capital Σ", () => {
    expect(uniqueName("Οδυσσευς", ["ΟΔΥΣΣΕΥΣ"])).toBe("Οδυσσευς 2");
    expect(uniqueName("Οδυσσευς", ["οδυσσευσ"])).toBe("Οδυσσευς 2");
  });

  it("count ß, ẞ and ss as one, erring towards a name taken", () => {
    expect(uniqueName("STRAẞE", ["straße"])).toBe("STRAẞE 2");
    expect(uniqueName("ẞ", ["ss"])).toBe("ẞ 2");
  });

  it("are free with each extension given", () => {
    const drafts = [".tir", ".fountain"];
    expect(uniqueName("First Draft", ["First Draft.notes"], drafts)).toBe("First Draft");
    expect(uniqueName("First Draft", ["first draft.fountain"], drafts)).toBe("First Draft 2");
    expect(uniqueName("First Draft", ["First Draft.tir", "First Draft 2.fountain"], drafts)).toBe(
      "First Draft 3",
    );
  });

  it("stay within 120 bytes with their number", () => {
    expect(uniqueName("a".repeat(200), ["a".repeat(120)])).toBe(`${"a".repeat(118)} 2`);
  });
});

describe("export names", () => {
  it("give the project and the draft equal shares that neither can crowd out", () => {
    expect(draftExportBase("a".repeat(300), "Polish")).toBe(`${"a".repeat(107)} - Polish`);
    expect(draftExportBase("Salt Line", "b".repeat(300))).toBe(`Salt Line - ${"b".repeat(107)}`);
    expect(draftExportBase("Salt Line: Redux", "Draft/2")).toBe("Salt Line - Redux - Draft-2");
  });

  it("leave room in a folder entry for the Fountain extension and a temporary write's suffix", () => {
    const longest = draftExportBase(`con.${"a".repeat(300)}`, `nul.${"b".repeat(300)}`);
    expect(longest).toMatch(/^con_\.a+ - nul_\.b+$/);
    const temporarySuffix = `.${"9".repeat(10)}-${"9".repeat(10)}.tmp`;
    expect(temporarySuffix).toHaveLength(26);
    expect(isSafeName(`${longest}.fountain${temporarySuffix}`)).toBe(true);
  });
});

describe("the names the Rust side accepts", () => {
  it("are one entry of a folder that is not hidden", () => {
    for (const name of ["Salt Line", "First Draft.tir", "a..b", "x".repeat(255), "東京"]) {
      expect([name, isSafeName(name)]).toEqual([name, true]);
    }
    for (const name of ["", ".", "..", ".git", "a/b", "/abs", "a\\b", "a\0b", "x".repeat(256)]) {
      expect([name, isSafeName(name)]).toEqual([name, false]);
    }
  });
});
