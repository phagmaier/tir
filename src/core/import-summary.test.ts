import { describe, expect, it } from "vitest";
import { readFdx } from "./fdx/read.ts";
import { cue, dialogue, heading } from "./fixtures/scripts.ts";
import { readFountain } from "./fountain/read.ts";
import type { ScriptRead } from "./import-report.ts";
import { importSummary } from "./import-summary.ts";
import { emptyTitlePage } from "./model.ts";
import { paginate } from "./paginate.ts";

const LINES_BEFORE_THE_SPLIT_ACTION = 26;
const fountainRain = Array(LINES_BEFORE_THE_SPLIT_ACTION).fill("Rain.").join("\n\n");
const fdxRain = `<Paragraph Type="Action"><Text>Rain.</Text></Paragraph>`.repeat(
  LINES_BEFORE_THE_SPLIT_ACTION,
);
const splitAction = `${fountainRain}\n\nThe keeper climbs the spiral stair. [[early]] At the top the lamp room is dark and cold. The glass is cracked across and the wind comes through it like a voice. [[late]]`;
const fdx = `<FinalDraft DocumentType="Script"><Content>
  ${fdxRain}
  <Paragraph Type="Action">
    <Text>The keeper climbs the spiral stair.</Text><ScriptNote><Paragraph><Text>early</Text></Paragraph></ScriptNote><Text> At the top the lamp room is dark and cold. The glass is cracked across and the wind comes through it like a voice.</Text><ScriptNote><Paragraph><Text>late</Text></Paragraph></ScriptNote>
  </Paragraph>
</Content><UnanchoredScriptNotes><ScriptNote><Paragraph><Text>anywhere</Text></Paragraph></ScriptNote></UnanchoredScriptNotes></FinalDraft>`;
const placed = (read: ScriptRead) =>
  importSummary(read).leftOut.map(({ text, page }) => [text, page]);

describe("import report pages", () => {
  it.each<[string, ScriptRead, [string, number | null][]]>([
    [
      "Fountain",
      readFountain(splitAction),
      [
        ["early", 1],
        ["late", 2],
      ],
    ],
    [
      "Final Draft",
      readFdx(fdx),
      [
        ["early", 1],
        ["late", 2],
        ["anywhere", null],
      ],
    ],
  ])(
    "give a %s note late in an element that runs onto the next page that page",
    (_, read, expected) => {
      const pages = paginate(read.script.elements);
      expect(
        pages.map((page) =>
          page.lines.some((line) => line.element === LINES_BEFORE_THE_SPLIT_ACTION),
        ),
      ).toEqual([true, true]);
      expect(placed(read)).toEqual(expected);
    },
  );

  it("puts what sat before an element, such as a synopsis, on that element's first page", () => {
    const read = readFountain(splitAction.replace("The keeper", "= A synopsis\n\nThe keeper"));
    expect(placed(read)[0]).toEqual(["A synopsis", 1]);
  });

  it("locates a Fountain note after a symbol on the following page", () => {
    const read = readFountain(splitAction.replace("The glass", "🐟 [[fish note]] The glass"));
    expect(placed(read)).toEqual([
      ["early", 1],
      ["fish note", 2],
      ["late", 2],
    ]);
  });

  it("puts an FDX note and the new text run at one offset on their respective sides of a page break", () => {
    const read = readFdx(`<FinalDraft><Content>${fdxRain}<Paragraph Type="Action">
      <Text>${"A".repeat(120)}.</Text><ScriptNote Name="Previous line"/>
      <Text Color="#FF0000" RevisionID="2"> ${"B".repeat(120)}.</Text>
    </Paragraph></Content></FinalDraft>`);
    expect(placed(read)).toEqual([
      ["Previous line", 1],
      ["Revision 2", 2],
      ["coloured text", 2],
    ]);
  });

  it("gives a revision mark after an element's last character the page of that element's last line, never its continued cue's", () => {
    const read = readFdx(`<FinalDraft><Content>
      <Paragraph Type="Action"><Text>Rain.</Text><Text RevisionID="3"></Text></Paragraph>
      ${`<Paragraph Type="Action"><Text>Rain.</Text></Paragraph>`.repeat(22)}
      <Paragraph Type="Character"><Text>MARA</Text><Text RevisionID="4"></Text></Paragraph>
      <Paragraph Type="Dialogue"><Text>${"Go on. ".repeat(40)}</Text></Paragraph>
    </Content></FinalDraft>`);
    const cue = 23;
    const pages = paginate(read.script.elements);
    expect(pages[1]?.lines.find((line) => line.kind === "continued")?.element).toBe(cue);
    expect(placed(read)).toEqual([
      ["Revision 3", 1],
      ["Revision 4", 1],
    ]);
  });
});

describe("import summary", () => {
  it("counts pages, scenes and characters by name, and names the title page fields filled", () => {
    const summary = importSummary({
      script: {
        elements: [
          heading("INT. HARBOUR - NIGHT"),
          cue("MARA"),
          dialogue("Go."),
          cue("MARA (V.O.)"),
          dialogue("Now."),
          { ...heading("EXT. PIER - DAY"), pageBreakBefore: true },
          cue("(O.S.)"),
          dialogue("Here."),
          cue("Mara"),
          dialogue("Wait."),
          cue("TEO"),
          dialogue("Why?"),
        ],
        titlePage: { ...emptyTitlePage(), title: "Harbour", credit: " ", contact: "Someone" },
      },
      leftOut: [{ kind: "layout", text: "", at: null }],
    });
    expect(summary).toEqual({
      pages: 2,
      scenes: 2,
      characters: 2,
      titlePage: ["title", "contact"],
      leftOut: [{ kind: "layout", text: "", page: null }],
    });
  });
});
