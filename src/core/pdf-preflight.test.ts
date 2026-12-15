import { describe, expect, it } from "vitest";
import {
  emptyTitlePage,
  exportedTitlePage,
  newTitlePage,
  type TitlePage,
  type TitlePageChoice,
} from "./model.ts";
import { titlePageWarnings, titleWarningText } from "./pdf-preflight.ts";

const BLANK_TITLE =
  "Title is blank. The “TITLE” in the preview is a placeholder and does not print.";
const NO_AUTHOR = "Author(s) is blank, so no name prints under “Written by”.";

const warnings = (page: TitlePage, choice: TitlePageChoice) =>
  titlePageWarnings(exportedTitlePage(page, choice)).map(titleWarningText);
const places = (page: TitlePage, choice: TitlePageChoice) =>
  titlePageWarnings(exportedTitlePage(page, choice)).map(({ place }) => place);

it.each<[string, Partial<TitlePage>, Record<TitlePageChoice, string[]>]>([
  [
    "an untouched new draft",
    {},
    { standard: [BLANK_TITLE, NO_AUTHOR], titleOnly: [BLANK_TITLE], none: [] },
  ],
  [
    "a title and author of only spaces and line breaks",
    { title: " \n\t", authors: "\n " },
    { standard: [BLANK_TITLE, NO_AUTHOR], titleOnly: [BLANK_TITLE], none: [] },
  ],
  [
    "a title without an author",
    { title: "Salt Line" },
    { standard: [NO_AUTHOR], titleOnly: [], none: [] },
  ],
  [
    "a title alone, with the credit cleared too",
    { title: "Salt Line", credit: " " },
    { standard: [], titleOnly: [], none: [] },
  ],
  [
    "a finished title page",
    { title: "Salt Line", authors: "Mara Ellison" },
    { standard: [], titleOnly: [], none: [] },
  ],
])("warns of what %s leaves off the title page each choice prints", (_, fields, expected) => {
  const page = { ...newTitlePage(), ...fields };
  expect(warnings(page, "standard")).toEqual(expected.standard);
  expect(warnings(page, "titleOnly")).toEqual(expected.titleOnly);
  expect(warnings(page, "none")).toEqual(expected.none);
});

it("names the credit as the writer typed it", () => {
  const page = { ...newTitlePage(), title: "Salt Line", credit: "\nScreenplay by " };
  expect(warnings(page, "standard")).toEqual([
    "Author(s) is blank, so no name prints under “Screenplay by”.",
  ]);
});

it("goes to all of a blank title or author field, spaces and line breaks included", () => {
  const page = { ...newTitlePage(), title: " \n\t", authors: "" };
  expect(places(page, "standard")).toEqual([
    { field: "title", from: 0, to: 3 },
    { field: "authors", from: 0, to: 0 },
  ]);
  expect(places(page, "titleOnly")).toEqual([{ field: "title", from: 0, to: 3 }]);
});

describe("text of two title fields", () => {
  const CELLS_BETWEEN_MARGINS = 60;
  const AUTHOR_LINES_TO_THE_FOOT = 37;
  const overlap = (first: string, second: string) =>
    `${first} overlaps ${second}, so they print over each other.`;
  const stacked = (count: number, line: string) => Array(count).fill(line).join("\n");
  const titled = (fields: Partial<TitlePage>): TitlePage => ({
    ...emptyTitlePage(),
    title: "Salt Line",
    ...fields,
  });
  const contactLeaving = (cells: number) => "C".repeat(CELLS_BETWEEN_MARGINS - cells);
  const secondDraft = { draftDate: "2nd draft", showDraftDate: true };
  const besideSecondDraft = secondDraft.draftDate.length;

  it.each<[string, Partial<TitlePage>, string[]]>([
    [
      "a Contact line that runs into the draft date",
      { ...secondDraft, contact: contactLeaving(besideSecondDraft - 1) },
      [overlap("Contact", "Draft and date")],
    ],
    [
      "a Contact line that its tabs push into the draft date",
      { ...secondDraft, contact: `${"C".repeat(41)}\t${"C".repeat(4)}` },
      [overlap("Contact", "Draft and date")],
    ],
    [
      "centred text that covers half a cell of two Contact lines",
      {
        authors: stacked(AUTHOR_LINES_TO_THE_FOOT, "A".repeat(29)),
        contact: stacked(2, "mara@example.com"),
      },
      [overlap("Author(s)", "Contact")],
    ],
    [
      "centred text as wide as the margins at the foot",
      {
        ...secondDraft,
        authors: stacked(AUTHOR_LINES_TO_THE_FOOT, "A".repeat(CELLS_BETWEEN_MARGINS)),
        contact: "Mara Ellison",
      },
      [overlap("Author(s)", "Contact"), overlap("Author(s)", "Draft and date")],
    ],
  ])("warns once of each pair that overlaps: %s", (_, fields, expected) => {
    expect(warnings(titled(fields), "standard")).toEqual(expected);
    expect(warnings(titled(fields), "titleOnly")).toEqual([]);
    expect(warnings(titled(fields), "none")).toEqual([]);
  });

  it("goes to the lines of the first field named that overlap the second, as typed", () => {
    const authorLine = "A".repeat(CELLS_BETWEEN_MARGINS);
    const lastAuthorLine = (AUTHOR_LINES_TO_THE_FOOT - 1) * (authorLine.length + 1);
    const tabbed = `${"C".repeat(41)}\t${"C".repeat(4)}`;
    expect(
      places(
        titled({
          ...secondDraft,
          authors: stacked(AUTHOR_LINES_TO_THE_FOOT, authorLine),
          contact: "Mara Ellison",
        }),
        "standard",
      ),
    ).toEqual([
      { field: "authors", from: lastAuthorLine, to: lastAuthorLine + authorLine.length },
      { field: "authors", from: lastAuthorLine, to: lastAuthorLine + authorLine.length },
    ]);
    expect(
      places(titled({ ...secondDraft, contact: `Mara Ellison\n${tabbed}\n` }), "standard"),
    ).toEqual([{ field: "contact", from: 13, to: 13 + tabbed.length }]);
  });

  it.each<[string, Partial<TitlePage>]>([
    [
      "a Contact line that ends where the draft date starts",
      { ...secondDraft, contact: contactLeaving(besideSecondDraft) },
    ],
    [
      "a Contact line as wide as the draft date's margin, with the draft date hidden",
      { ...secondDraft, contact: contactLeaving(0), showDraftDate: false },
    ],
    [
      "a long Contact line above the draft date's only line",
      { ...secondDraft, contact: `${contactLeaving(0)}\nMara Ellison` },
    ],
    [
      "centred text that ends on the line above Contact",
      {
        authors: stacked(AUTHOR_LINES_TO_THE_FOOT - 1, "A".repeat(CELLS_BETWEEN_MARGINS)),
        contact: "mara@example.com",
      },
    ],
    [
      "centred text that starts where Contact ends",
      {
        authors: stacked(AUTHOR_LINES_TO_THE_FOOT, "A".repeat(28)),
        contact: "mara@example.com",
      },
    ],
    [
      "centred text on a blank line of Contact",
      {
        authors: `Mara Ellison${"\n".repeat(AUTHOR_LINES_TO_THE_FOOT - 2)}Tomás Ruiz`,
        contact: `${contactLeaving(0)}\n \n${contactLeaving(0)}`,
      },
    ],
    [
      "centred text in a gap within a Contact line",
      {
        authors: stacked(AUTHOR_LINES_TO_THE_FOOT, "Ellison"),
        contact: `Agent${" ".repeat(40)}Manager`,
      },
    ],
    [
      "Contact and the draft date overlapping only above the paper, which refuses export",
      {
        ...secondDraft,
        draftDate: stacked(61, secondDraft.draftDate),
        contact: `${contactLeaving(0)}${"\n".repeat(60)}Mara Ellison`,
      },
    ],
  ])("says nothing of %s", (_, fields) => {
    expect(warnings(titled(fields), "standard")).toEqual([]);
  });

  it("does not count the preview's TITLE, which does not print", () => {
    const contact = stacked(39, contactLeaving(0));
    expect(warnings(titled({ title: " ", contact }), "standard")).toEqual([BLANK_TITLE]);
  });
});
