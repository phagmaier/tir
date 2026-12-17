import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readDraft, readElementList, writeDraft } from "./draft-file.ts";
import { everyFormat } from "./fixtures/scripts.ts";
import type { Script } from "./model.ts";

interface SharedCase {
  readonly case: string;
  readonly accepted: boolean;
  readonly draft: unknown;
}

const sharedCases: readonly SharedCase[] = JSON.parse(
  readFileSync(new URL("./fixtures/annotated-drafts.json", import.meta.url), "utf8"),
);

const small: Script = {
  titlePage: {
    title: "Salt Line",
    credit: "Written by",
    authors: "Mara Ellison",
    source: "",
    contact: "",
    draftDate: "",
    showDraftDate: false,
  },
  elements: [
    { type: "sceneHeading", text: "INT. HARBOUR OFFICE - NIGHT", pageBreakBefore: true },
    { type: "action", text: "The gate is locked.", bold: [[12, 18]], centred: true },
    { type: "character", text: "TOMÁS", dual: true },
    { type: "dialogue", text: "Line one\nline two" },
  ],
};

const smallFile = `{
  "format": "tir-draft",
  "version": 1,
  "titlePage": {
    "title": "Salt Line",
    "credit": "Written by",
    "authors": "Mara Ellison",
    "source": "",
    "contact": "",
    "draftDate": "",
    "showDraftDate": false
  },
  "elements": [
    {"type":"sceneHeading","text":"INT. HARBOUR OFFICE - NIGHT","pageBreakBefore":true},
    {"type":"action","text":"The gate is locked.","bold":[[12,18]],"centred":true},
    {"type":"character","text":"TOMÁS","dual":true},
    {"type":"dialogue","text":"Line one\\nline two"}
  ]
}
`;

function expectRefused(text: string, ...phrases: string[]): void {
  const result = readDraft(text);
  expect(result.ok).toBe(false);
  if (result.ok) return;
  for (const phrase of phrases) expect(result.error).toContain(phrase);
}

function validData(): Record<string, unknown> {
  return JSON.parse(writeDraft(small));
}

function withElement(element: unknown): string {
  return JSON.stringify({ ...validData(), elements: [element] });
}

describe("writeDraft", () => {
  it("writes the documented format with keys in a fixed order", () => {
    expect(writeDraft(small)).toBe(smallFile);
  });

  it("writes an empty script with an empty element list", () => {
    const text = writeDraft({ titlePage: small.titlePage, elements: [] });
    expect(text).toContain('"elements": []\n}');
    expect(readDraft(text)).toEqual({ ok: true, script: { ...small, elements: [] } });
  });

  it("writes spans in canonical form", () => {
    const text = writeDraft({
      titlePage: small.titlePage,
      elements: [
        {
          type: "action",
          text: "abcdefghij",
          italic: [
            [5, 8],
            [0, 3],
            [2, 4],
          ],
        },
      ],
    });
    expect(text).toContain('{"type":"action","text":"abcdefghij","italic":[[0,4],[5,8]]}');
  });

  it("writes an element's flags after its styles in a fixed order", () => {
    const text = writeDraft({
      titlePage: small.titlePage,
      elements: [
        {
          pageBreakBefore: true,
          dual: true,
          type: "character",
          italic: [[0, 2]],
          text: "TOMÁS",
          centred: true,
        },
      ],
    });
    expect(text).toContain(
      '{"type":"character","text":"TOMÁS","italic":[[0,2]],"centred":true,"dual":true,"pageBreakBefore":true}',
    );
  });

  it("keeps an element with line or paragraph separators on one line", () => {
    const script: Script = {
      titlePage: small.titlePage,
      elements: [{ type: "action", text: "one\u2028two\u2029three" }],
    };
    const text = writeDraft(script);
    const lines = text.split(/\r?\n|\u2028|\u2029/).filter((line) => line.includes("one"));
    expect(lines).toEqual(['    {"type":"action","text":"one\\u2028two\\u2029three"}']);
    expect(readDraft(text)).toEqual({ ok: true, script });
  });

  it("refuses to write a draft it could not read back", () => {
    const broken: Script = {
      titlePage: small.titlePage,
      elements: [{ type: "action", text: "short", bold: [[2, 9]] }],
    };
    expect(() => writeDraft(broken)).toThrow(/could not read back.*element 1/);
  });
});

describe("readDraft", () => {
  it("reads the documented format", () => {
    expect(readDraft(smallFile)).toEqual({ ok: true, script: small });
  });

  it("round-trips every element type and format unchanged", () => {
    expect(readDraft(writeDraft(everyFormat))).toEqual({ ok: true, script: everyFormat });
  });

  it("drops control characters but keeps tabs and line breaks, with styles on the same letters", () => {
    const held: Script = {
      titlePage: {
        ...small.titlePage,
        title: "Salt\u007f Line",
        contact: "1 Quay Rd\r\n\u0000Port",
      },
      elements: [
        {
          type: "action",
          text: "The \u007fgate\u000b is\tlocked.\nRain.\u0085",
          bold: [[4, 10]],
          italic: [[9, 10]],
        },
        { type: "character", text: "\u007f" },
        {
          type: "dialogue",
          text: "Li\u007fght it.",
          underline: [
            [0, 2],
            [3, 6],
          ],
        },
      ],
    };
    expect(readDraft(writeDraft(held))).toEqual({
      ok: true,
      script: {
        titlePage: { ...small.titlePage, title: "Salt Line", contact: "1 Quay Rd\r\nPort" },
        elements: [
          { type: "action", text: "The gate is\tlocked.\nRain.", bold: [[4, 8]] },
          { type: "character", text: "" },
          { type: "dialogue", text: "Light it.", underline: [[0, 5]] },
        ],
      },
    });
  });

  it("puts spans it reads in canonical form", () => {
    const text = withElement({
      type: "action",
      text: "abcdefghij",
      bold: [
        [4, 6],
        [0, 5],
      ],
    });
    const result = readDraft(text);
    expect(result.ok && result.script.elements[0]).toEqual({
      type: "action",
      text: "abcdefghij",
      bold: [[0, 6]],
    });
  });

  describe("refuses a file from a newer version of Tir", () => {
    it("naming both versions", () => {
      expectRefused(
        JSON.stringify({ ...validData(), version: 3 }),
        "newer version of Tir",
        "format 3",
        "format 2",
      );
    });

    it("even when it holds fields this version does not know", () => {
      expectRefused(
        JSON.stringify({ ...validData(), version: 4, scenes: [], elements: "elsewhere" }),
        "newer version of Tir",
      );
    });
  });

  it.each([
    ["an empty file", "", "not complete JSON"],
    ["a truncated file", writeDraft(everyFormat).slice(0, 400), "not complete JSON"],
    ["a JSON array", "[]", "not a Tir draft"],
    ["another JSON file", JSON.stringify({ name: "Salt Line" }), "not a Tir draft"],
    ["a missing version", JSON.stringify({ ...validData(), version: undefined }), "version"],
    ["a version as text", JSON.stringify({ ...validData(), version: "1" }), "version"],
    ["a version of 0", JSON.stringify({ ...validData(), version: 0 }), "version"],
    ["a fractional version", JSON.stringify({ ...validData(), version: 1.5 }), "version"],
    ["an unknown field", JSON.stringify({ ...validData(), notes: [] }), 'unexpected field "notes"'],
    ["a missing title page", JSON.stringify({ ...validData(), titlePage: null }), "title page"],
    [
      "a title page field of the wrong kind",
      JSON.stringify({ ...validData(), titlePage: { ...small.titlePage, title: 7 } }),
      'title page\'s "title"',
    ],
    [
      "a missing title page field",
      JSON.stringify({ ...validData(), titlePage: { ...small.titlePage, contact: undefined } }),
      'title page\'s "contact"',
    ],
    [
      "an unknown title page field",
      JSON.stringify({ ...validData(), titlePage: { ...small.titlePage, logo: "x" } }),
      'unexpected field "logo"',
    ],
    ["a missing element list", JSON.stringify({ ...validData(), elements: {} }), "element list"],
    ["an element that is not an object", withElement("MAYA"), "element 1"],
    ["an unknown element type", withElement({ type: "lyric", text: "la" }), 'type "lyric"'],
    ["element text that is not text", withElement({ type: "action", text: 4 }), "element 1"],
    ["missing element text", withElement({ type: "action" }), "element 1"],
    [
      "a span past the end of the text",
      withElement({ type: "action", text: "short", bold: [[2, 9]] }),
      "element 1",
      "bold",
    ],
    [
      "an empty span",
      withElement({ type: "action", text: "short", italic: [[2, 2]] }),
      "element 1",
      "italic",
    ],
    [
      "a span that is not a pair of whole numbers",
      withElement({ type: "action", text: "short", underline: [[0.5, 2]] }),
      "underline",
    ],
    ["spans that are not a list", withElement({ type: "action", text: "x", bold: 1 }), "bold"],
    [
      "a flag that is not true",
      withElement({ type: "action", text: "x", centred: false }),
      '"centred"',
    ],
    [
      "dual dialogue on an element that is not a cue",
      withElement({ type: "dialogue", text: "x", dual: true }),
      "dual",
      "character cue",
    ],
    [
      "an unknown element field",
      withElement({ type: "action", text: "x", colour: "red" }),
      'unexpected field "colour"',
    ],
  ])("refuses %s", (_name, text, ...phrases) => {
    expectRefused(text, ...phrases);
  });

  it("refuses rather than partly loading a file damaged late on", () => {
    const data = JSON.parse(writeDraft(everyFormat));
    data.elements[data.elements.length - 1].type = "unknown";
    const result = readDraft(JSON.stringify(data));
    expect(result).toEqual({ ok: false, error: expect.stringContaining("element 15") });
  });

  it("words each refusal it shares with the project file exactly", () => {
    const refusal = (text: string) => {
      const read = readDraft(text);
      return read.ok ? null : read.error;
    };
    expect(refusal("{")).toMatch(/^The draft file is damaged: it is not complete JSON \(.+\)\.$/);
    expect(refusal("[]")).toBe("This file is not a Tir draft.");
    expect(refusal(JSON.stringify({ ...validData(), version: "1" }))).toBe(
      "The draft file is damaged: its format version is missing or invalid.",
    );
    expect(refusal(JSON.stringify({ ...validData(), version: 3 }))).toBe(
      "This draft was saved by a newer version of Tir (draft format 3; this version reads format 2). Update Tir to open it.",
    );
    expect(refusal(JSON.stringify({ ...validData(), notes: [] }))).toBe(
      'The draft file is damaged: the file has an unexpected field "notes".',
    );
    const broken = { type: "action", text: "short", bold: [[2, 9]] } as const;
    expect(() => writeDraft({ titlePage: small.titlePage, elements: [broken] })).toThrow(
      new Error(
        "Tir made a draft file it could not read back. The draft file is damaged: element 1's bold styling has a span outside the text: [2,9].",
      ),
    );
  });
});

describe("annotations", () => {
  const bookmarked: Script = {
    titlePage: small.titlePage,
    elements: [
      { type: "action", text: "Rain hammers the window.", bold: [[0, 4]] },
      { type: "character", text: "MARA", dual: true },
    ],
    annotations: {
      list: [
        { id: "b1", kind: "bookmark" },
        { id: "b2", kind: "bookmark", detached: "should" },
        { id: "n1", kind: "note", text: "Louder?" },
      ],
      anchors: [
        [
          [13, 24, "n1"],
          [5, 12, "b1"],
        ],
        [[0, 4, "n1"]],
      ],
    },
  };

  const bookmarkedFile = `{
  "format": "tir-draft",
  "version": 2,
  "titlePage": {
    "title": "Salt Line",
    "credit": "Written by",
    "authors": "Mara Ellison",
    "source": "",
    "contact": "",
    "draftDate": "",
    "showDraftDate": false
  },
  "elements": [
    {"type":"action","text":"Rain hammers the window.","bold":[[0,4]],"anchors":[[5,12,"b1"],[13,24,"n1"]]},
    {"type":"character","text":"MARA","anchors":[[0,4,"n1"]],"dual":true}
  ],
  "annotations": [
    {"id":"b1","kind":"bookmark"},
    {"id":"b2","kind":"bookmark","detached":"should"},
    {"id":"n1","kind":"note","text":"Louder?"}
  ]
}
`;

  it("writes an annotated draft as format 2, anchors beside styles and the list after the elements", () => {
    expect(writeDraft(bookmarked)).toBe(bookmarkedFile);
  });

  it("reads an annotated draft back equal, anchors in canonical order", () => {
    expect(readDraft(bookmarkedFile)).toEqual({
      ok: true,
      script: {
        ...bookmarked,
        annotations: {
          ...bookmarked.annotations,
          anchors: [
            [
              [5, 12, "b1"],
              [13, 24, "n1"],
            ],
            [[0, 4, "n1"]],
          ],
        },
      },
    });
  });

  it("writes the same format 1 bytes as before once the last annotation is removed", () => {
    expect(
      writeDraft({ ...small, annotations: { list: [], anchors: small.elements.map(() => []) } }),
    ).toBe(smallFile);
  });

  it("marks an annotation anchored nowhere as detached, and only that one", () => {
    const text = writeDraft({
      titlePage: small.titlePage,
      elements: [{ type: "action", text: "Rain." }],
      annotations: {
        list: [
          { id: "b1", kind: "bookmark" },
          { id: "b2", kind: "bookmark", detached: "stale" },
        ],
        anchors: [[[0, 4, "b2"]]],
      },
    });
    expect(text).toContain('{"id":"b1","kind":"bookmark","detached":""}');
    expect(text).toContain('{"id":"b2","kind":"bookmark"}');
  });

  it("moves anchors with their letters when it drops control characters", () => {
    const data = JSON.parse(bookmarkedFile);
    data.elements[0].text = "Rain \u007fhammers the window.";
    data.elements[0].anchors = [
      [6, 13, "b1"],
      [5, 6, "n1"],
    ];
    data.elements[1].anchors = [];
    const result = readDraft(JSON.stringify(data));
    expect(result.ok && result.script.annotations).toEqual({
      list: [
        { id: "b1", kind: "bookmark" },
        { id: "b2", kind: "bookmark", detached: "should" },
        { id: "n1", kind: "note", text: "Louder?", detached: "" },
      ],
      anchors: [[[5, 12, "b1"]], []],
    });
  });

  it.each(sharedCases)("reads the shared case $case as Rust does", ({ accepted, draft }) => {
    const result = readDraft(JSON.stringify(draft));
    expect(result.ok).toBe(accepted);
    if (!result.ok) expect(result.error).toMatch(/^The draft file is damaged: /);
  });

  it("keeps anchors out of clippings, which read elements as format 1 does", () => {
    const data = JSON.parse(bookmarkedFile);
    expect(readElementList(data.elements)).toBeNull();
  });
});
