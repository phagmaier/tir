import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { writeDraft } from "../../src/core/draft-file.ts";
import { newTitlePage } from "../../src/core/model.ts";
import { inAnEmptyKit } from "./fixtures/empty-kit.ts";

const { compareBookmarked, runFolder } = await inAnEmptyKit(async () => ({
  ...(await import("./compare-bookmarked.ts")),
  ...(await import("./capture.ts")),
}));

const script = {
  titlePage: newTitlePage(),
  elements: [{ type: "sceneHeading", text: "Typed before exports EXT. PLATFORM - DAY" }],
} as const;
const expected = writeDraft({
  ...script,
  annotations: {
    list: [
      { id: "trial-bookmark", kind: "bookmark" },
      { id: "trial-note", kind: "note", text: "Quartz private" },
    ],
    anchors: [
      [
        [21, 24, "trial-bookmark"],
        [21, 24, "trial-note"],
      ],
    ],
  },
});

function capture(name: string, draft: string, copy = "EXT. PLATFORM - DAY") {
  const folder = join(runFolder(name), "01-closed", "files", "Screenplays", "Salt Line", "drafts");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "Second Draft.tir"), draft);
  writeFileSync(join(folder, "Second Draft.fountain"), copy);
  return folder;
}

capture("plain", writeDraft(script));

test("keeps the first word marked after typing before it in the drafts flow", () => {
  capture("marked", expected);
  expect(compareBookmarked("plain", "marked")).toBe(1);
});

test.each([
  ["wrong identity", expected.replaceAll("trial-note", "another-note")],
  ["changed note", expected.replace("Quartz private", "Different")],
  ["misplaced note", expected.replace('[21,24,"trial-note"]', '[0,5,"trial-note"]')],
  [
    "duplicate anchor",
    expected.replace('[21,24,"trial-note"]', '[21,24,"trial-note"],[21,24,"trial-note"]'),
  ],
  [
    "second passage",
    expected.replace('[21,24,"trial-bookmark"]', '[0,5,"trial-bookmark"],[21,24,"trial-bookmark"]'),
  ],
  ["lost annotations", writeDraft(script)],
  ["changed screenplay", expected.replace("PLATFORM", "PIER")],
])("rejects a %s and names the captured draft", (name, draft) => {
  capture(name, draft);
  expect(() => compareBookmarked("plain", name)).toThrow("Second Draft.tir");
});

test("reports a private note leaking into the generated copy", () => {
  capture("leaked", expected, "EXT. PLATFORM - DAY\nQuartz private");
  expect(() => compareBookmarked("plain", "leaked")).toThrow("Second Draft.fountain");
});

test("rejects missing and unexpected drafts in either direction", () => {
  const folder = capture("extra", expected);
  writeFileSync(join(folder, "Extra.tir"), expected);
  expect(() => compareBookmarked("plain", "extra")).toThrow("Extra.tir");
  expect(() => compareBookmarked("extra", "plain")).toThrow("Extra.tir");
});
