import { expect, it } from "vitest";
import { exportedTitlePage, newTitlePage, type TitlePage, type TitlePageChoice } from "./model.ts";
import { titlePageWarnings } from "./pdf-preflight.ts";

const BLANK_TITLE =
  "Title is blank. The “TITLE” in the preview is a placeholder and does not print.";
const NO_AUTHOR = "Author(s) is blank, so no name prints under “Written by”.";

const warnings = (page: TitlePage, choice: TitlePageChoice) =>
  titlePageWarnings(exportedTitlePage(page, choice));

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
