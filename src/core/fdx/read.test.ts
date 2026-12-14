import { describe, expect, it } from "vitest";
import { readFdx } from "./read.ts";
import { writeFdx } from "./write.ts";

const script = (content: string, extras = "") =>
  `<FinalDraft DocumentType="Script" Version="6"><Content>${content}</Content>${extras}</FinalDraft>`;

const storyArchitect = script(
  '<Paragraph Type="Dialogue"><Text>Fish</Text><Text> </Text><Text>nets</Text></Paragraph>',
  `<TitlePage><Content>
    <Paragraph Type="General" Alignment="Center"><Text>Neap</Text></Paragraph>
    <Paragraph Type="General" Alignment="Center"/>
    <Paragraph Type="General" Alignment="Center"><Text>Ren Moss</Text></Paragraph>
    <Paragraph Type="General" Alignment="Left"><Text>scripts@example.test</Text></Paragraph>
  </Content></TitlePage>`,
);

const finalDraft = `<?xml version="1.0" encoding="UTF-8"?>
${script(
  `
    <Paragraph Type="Scene Heading" Number="7A"><Text>Ext. Pump House - Night</Text></Paragraph>
    <Paragraph Type="Action" Alignment="Center">
      <Text>A 🐟 </Text><Text Style="Bold+Italic" RevisionID="2">slips</Text>
      <ScriptNote ID="1"><Paragraph><Text>Check the tide.</Text></Paragraph><Paragraph><Text>Ask Jo.</Text></Paragraph></ScriptNote>
      <Text Style="Italic+Underline" RevisionID="2"> &amp; dives</Text><Text>\nThen silence.</Text>
    </Paragraph>
    <Paragraph Type="Shot" StartsNewPage="Yes"><Text>Under the pier</Text></Paragraph>
    <Paragraph Type="General"><Text>The north gate</Text></Paragraph>
    <Paragraph>
      <DualDialogue>
        <Paragraph Type="Character"><Text>JO</Text></Paragraph>
        <Paragraph Type="Parenthetical"><Text>(over the radio)</Text></Paragraph>
        <Paragraph Type="Dialogue"><Text>Ready?</Text></Paragraph>
        <Paragraph Type="Character"><Text>REN</Text></Paragraph>
        <Paragraph Type="Dialogue"><Text><![CDATA[Wait <here>.]]></Text></Paragraph>
      </DualDialogue>
    </Paragraph>
    <Paragraph Type="Transition"><Text>Cut to:</Text></Paragraph>
    <Paragraph Type="Outline 1"><Text>High water</Text></Paragraph>
    <Paragraph Type="Action"><Text RevisionID="0">Water rises.</Text></Paragraph>
  `,
  `<TitlePage>
    <HeaderAndFooter><Header><Paragraph><Text>Not a title field</Text></Paragraph></Header></HeaderAndFooter>
    <Content>
      <Paragraph Alignment="Left"/>
      <Paragraph Alignment="Center"><Text Style="Underline+AllCaps">The Glass Tide</Text></Paragraph>
      <Paragraph Alignment="Center"/>
      <Paragraph Alignment="Center"><Text>Screenplay by</Text></Paragraph>
      <Paragraph Alignment="Center"/>
      <Paragraph Alignment="Center"><Text>Jo Vale</Text></Paragraph>
      <Paragraph Alignment="Center"><Text>Ren Moss</Text></Paragraph>
      <Paragraph Alignment="Center"/>
      <Paragraph Alignment="Center"><Text>Based on the short film</Text></Paragraph>
      <Paragraph Alignment="Center"><Text>Neap</Text></Paragraph>
      <Paragraph Alignment="Left"><Text>Vale &amp; Moss</Text></Paragraph>
      <Paragraph Alignment="Full"><Text>scripts@example.test</Text></Paragraph>
      <Paragraph Alignment="Right"><Text>Second Draft</Text></Paragraph>
      <Paragraph Alignment="Right"><Text>27 Nov 2026</Text></Paragraph>
    </Content>
  </TitlePage>
  <Revisions><Revision ID="1" Name="Blue"/><Revision ID="2" Name="Pink"/></Revisions>
  <DeletedText><DeletedTextLocation Offset="55" RevisionID="3"/></DeletedText>
  <UnanchoredScriptNotes><ScriptNote ID="2"><Paragraph><Text>Read aloud.</Text></Paragraph></ScriptNote></UnanchoredScriptNotes>`,
)}`;

describe("Final Draft import", () => {
  it("drops control characters, with styles on the same letters", () => {
    const held = script(
      '<Paragraph Type="Action"><Text>Rain&#127; </Text><Text Style="Bold">fa\u0085lls</Text><Text><![CDATA[.\u007f]]></Text></Paragraph>',
    );
    expect(readFdx(held).script.elements).toEqual([
      { type: "action", text: "Rain falls.", bold: [[5, 10]] },
    ]);
  });

  it("preserves all eight screenplay types, combined emphasis, explicit layout, and both speakers", () => {
    expect(readFdx(finalDraft).script.elements).toEqual([
      { type: "sceneHeading", text: "Ext. Pump House - Night" },
      {
        type: "action",
        text: "A 🐟 slips & dives\nThen silence.",
        centred: true,
        bold: [[5, 10]],
        italic: [[5, 18]],
        underline: [[10, 18]],
      },
      { type: "shot", text: "Under the pier", pageBreakBefore: true },
      { type: "general", text: "The north gate" },
      { type: "character", text: "JO" },
      { type: "parenthetical", text: "(over the radio)" },
      { type: "dialogue", text: "Ready?" },
      { type: "character", text: "REN", dual: true },
      { type: "dialogue", text: "Wait <here>." },
      { type: "transition", text: "Cut to:" },
      { type: "action", text: "High water" },
      { type: "action", text: "Water rises." },
    ]);
  });

  it("maps conventional title placement to editable fields, excluding headers and footers", () => {
    expect(readFdx(finalDraft).script.titlePage).toEqual({
      title: "The Glass Tide",
      credit: "Screenplay by",
      authors: "Jo Vale\nRen Moss",
      source: "Based on the short film\nNeap",
      contact: "Vale & Moss\nscripts@example.test",
      draftDate: "Second Draft\n27 Nov 2026",
      showDraftDate: true,
    });
  });

  it("reads a file that starts with a UTF-8 byte order mark, as the import passes it on", () => {
    expect(readFdx(`\uFEFF${finalDraft}`)).toEqual(readFdx(finalDraft));
  });

  it("recovers external title fields without overriding labels or reading the byline as an author", () => {
    const source = script(
      "",
      `<TitlePage TirHiddenDraftDate="Old date"><Content>
        <Paragraph Alignment="Center"><Text>Old title</Text></Paragraph>
        <Paragraph Alignment="Center"><Text TirTitleField="title">The Glass Tide</Text></Paragraph>
        <Paragraph/>
        <Paragraph Alignment="Center"><Text>Written by</Text></Paragraph>
        <Paragraph Alignment="Center"><Text>Old author</Text></Paragraph>
        <Paragraph Alignment="Center"><Text TirTitleField="authors">Ren Moss</Text></Paragraph>
        <Paragraph/>
        <Paragraph Alignment="Center"><Text>Based on a novel by</Text></Paragraph>
        <Paragraph Alignment="Center"><Text>Jo Vale</Text></Paragraph>
        <Paragraph Alignment="Left"><Text>Old contact</Text></Paragraph>
        <Paragraph Alignment="Left">
          <Text TirTitleField="contact">scripts@example.test</Text><Text>&#9;</Text><Text>New date</Text>
        </Paragraph>
      </Content></TitlePage>`,
    );
    expect(readFdx(source).script.titlePage).toEqual({
      title: "The Glass Tide",
      credit: "Written by",
      authors: "Ren Moss",
      source: "Based on a novel by\nJo Vale",
      contact: "scripts@example.test",
      draftDate: "New date",
      showDraftDate: true,
    });
  });

  it("uses a labelled credit as a boundary even when changes leave no blank rows", () => {
    const source = script(
      "",
      `<TitlePage TirHiddenDraftDate="Private date"><Content>
        <Paragraph Alignment="Center"><Text>Neap</Text></Paragraph>
        <Paragraph Alignment="Center"><Text TirTitleField="credit">A screenplay</Text></Paragraph>
        <Paragraph Alignment="Center"><Text>Jo Vale</Text></Paragraph>
        <Paragraph Alignment="Full"><Text>scripts@example.test</Text></Paragraph>
      </Content></TitlePage>`,
    );
    expect(readFdx(source).script.titlePage).toEqual({
      title: "Neap",
      credit: "A screenplay",
      authors: "Jo Vale",
      source: "",
      contact: "scripts@example.test",
      draftDate: "Private date",
      showDraftDate: false,
    });
  });

  it("reports lost metadata without reporting unused revision sets or dropping revised text", () => {
    expect(readFdx(finalDraft).leftOut).toEqual([
      { kind: "sceneNumber", text: "7A", at: 0 },
      { kind: "revision", text: "Pink", at: 1, offset: 5 },
      { kind: "scriptNote", text: "Check the tide.\nAsk Jo.", at: 1, offset: 10 },
      { kind: "elementType", text: "Outline 1", at: 10 },
      { kind: "formatting", text: "title page underline", at: null },
      { kind: "revision", text: "Revision 3", at: null },
      { kind: "scriptNote", text: "Read aloud.", at: null },
    ]);
  });

  it("reports a scene number only on a scene heading, trimmed", () => {
    const source = script(
      `<Paragraph Type="Scene Heading" Number=" 7A "><Text>EXT. QUAY - DAWN</Text></Paragraph>
      <Paragraph Type="Action" Number="8"><Text>Gulls.</Text></Paragraph>`,
    );
    expect(readFdx(source).leftOut).toEqual([{ kind: "sceneNumber", text: "7A", at: 0 }]);
  });

  it("reads an unknown or unnamed element type as Action, without the Action template", () => {
    const source = script(
      `<Paragraph Type="Outline 1"><Text>High water</Text></Paragraph>
      <Paragraph Type=""><Text Style="AllCaps">LOW WATER</Text></Paragraph>
      <Paragraph><Text>Slack water</Text></Paragraph>`,
      '<ElementSettings Type="Action"><FontSpec Style="Strikeout"/></ElementSettings>',
    );
    const read = readFdx(source);
    expect(read.script.elements.map(({ type }) => type)).toEqual(["action", "action", "action"]);
    expect(read.leftOut).toEqual([
      { kind: "elementType", text: "Outline 1", at: 0 },
      { kind: "elementType", text: "Unnamed", at: 1 },
      { kind: "formatting", text: "all caps", at: 1 },
      { kind: "elementType", text: "Unnamed", at: 2 },
    ]);
  });

  it("marks a cue dual as the second cue of a native pair or by Tir's own mark, and nothing else", () => {
    const source = script(
      `<Paragraph Type="Character" TirDual="Yes"><Text>JO</Text></Paragraph>
      <Paragraph Type="Dialogue" TirDual="Yes"><Text>Ready.</Text></Paragraph>
      <Paragraph><DualDialogue>
        <Paragraph Type="Character"><Text>REN</Text></Paragraph>
        <Paragraph Type="Character"><Text>KIT</Text></Paragraph>
        <Paragraph Type="Character"><Text>ASH</Text></Paragraph>
      </DualDialogue></Paragraph>`,
    );
    expect(readFdx(source).script.elements).toEqual([
      { type: "character", text: "JO", dual: true },
      { type: "dialogue", text: "Ready." },
      { type: "character", text: "REN" },
      { type: "character", text: "KIT", dual: true },
      { type: "character", text: "ASH" },
    ]);
  });

  it("starts a new page at a dual pair, and at a speech inside one that asks for it", () => {
    const source = script(
      `<Paragraph StartsNewPage="Yes"><DualDialogue>
        <Paragraph Type="Character"><Text>JO</Text></Paragraph>
        <Paragraph Type="Dialogue"><Text>Now.</Text></Paragraph>
        <Paragraph Type="Character"><Text>REN</Text></Paragraph>
        <Paragraph Type="Dialogue" StartsNewPage="Yes"><Text>Later.</Text></Paragraph>
      </DualDialogue></Paragraph>`,
    );
    expect(readFdx(source).script.elements).toEqual([
      { type: "character", text: "JO", pageBreakBefore: true },
      { type: "dialogue", text: "Now." },
      { type: "character", text: "REN", dual: true },
      { type: "dialogue", text: "Later.", pageBreakBefore: true },
    ]);
  });

  it("reports a note on an empty dual pair's wrapper without a location", () => {
    const source = script(
      `<Paragraph Type="Action"><Text>Rain.</Text></Paragraph>
      <Paragraph><DualDialogue/><ScriptNote><Paragraph><Text>Empty pair.</Text></Paragraph></ScriptNote></Paragraph>`,
    );
    expect(readFdx(source).leftOut).toEqual([
      { kind: "scriptNote", text: "Empty pair.", at: null },
    ]);
  });

  describe("a title page without Tir's labels", () => {
    const page = (...rows: string[]) =>
      readFdx(
        script(
          "",
          `<TitlePage><Content>${rows
            .map((row) =>
              row
                ? `<Paragraph Alignment="Center"><Text>${row}</Text></Paragraph>`
                : '<Paragraph Alignment="Center"/>',
            )
            .join("")}</Content></TitlePage>`,
        ),
      ).script.titlePage;

    it("keeps a title and names ending in “by” out of the credit, and a second credit among the authors in printed order", () => {
      expect(
        page(
          "The Man Who",
          "Stood By",
          "",
          "Written by",
          "",
          "Jo Vale",
          "Ren By",
          "",
          "Story by",
          "Kit Moss",
          "",
          "Based on the song by",
          "Ash Lee",
        ),
      ).toMatchObject({
        title: "The Man Who\nStood By",
        credit: "Written by",
        authors: "Jo Vale\nRen By\nStory by\nKit Moss",
        source: "Based on the song by\nAsh Lee",
      });
    });

    it.each([
      [["Written By", "", "Jo Vale"], "Written By", "", "Jo Vale"],
      [
        ["Based on a True Story", "", "Written by", "Jo Vale"],
        "Based on a True Story",
        "Written by",
        "Jo Vale",
      ],
      [["Stand By", "Written by", "Jo Vale"], "Stand By", "Written by", "Jo Vale"],
      [["Passing By", "", "Jo By"], "Passing By", "", "Jo By"],
      [["Neap", "", "Co-written by", "Jo Vale"], "Neap", "Co-written by", "Jo Vale"],
      [
        ["Neap", "", "An original screenplay by", "", "Jo Vale"],
        "Neap",
        "An original screenplay by",
        "Jo Vale",
      ],
    ])("reads %j as its title, credit and authors", (rows, title, credit, authors) => {
      expect(page(...rows)).toMatchObject({ title, credit, authors });
    });
  });

  describe("title page rows", () => {
    const read = (rows: string) =>
      readFdx(script("", `<TitlePage><Content>${rows}</Content></TitlePage>`));

    it("reads unaligned rows as centred and an unknown label as none, from the first row after blank ones", () => {
      const { titlePage } = read(`
        <Paragraph Alignment="Left"/>
        <Paragraph><Text TirTitleField="subtitle">Neap</Text></Paragraph>
        <Paragraph Alignment="Center"/>
        <Paragraph><Text>Jo Vale</Text></Paragraph>`).script;
      expect(titlePage).toMatchObject({ title: "Neap", authors: "Jo Vale" });
    });

    it.each(["authors", "source"])("ends the title at a row labelled %s", (field) => {
      const { titlePage } = read(`
        <Paragraph Alignment="Center"><Text>Neap</Text></Paragraph>
        <Paragraph Alignment="Center"><Text TirTitleField="${field}">Jo Vale</Text></Paragraph>
        <Paragraph Alignment="Center"><Text>Kit Moss</Text></Paragraph>`).script;
      expect(titlePage).toMatchObject({ title: "Neap", [field]: "Jo Vale" });
    });

    it.each([
      ["contact", "jo@example.test"],
      ["draftDate", "Second draft"],
    ])("ends the title at a centred %s label, as at any bottom row", (field, value) => {
      const { titlePage } = read(`
        <Paragraph Alignment="Center"><Text>Neap</Text></Paragraph>
        <Paragraph Alignment="Center"><Text TirTitleField="${field}">${value}</Text></Paragraph>
        <Paragraph Alignment="Center"><Text>Jo Vale</Text></Paragraph>`).script;
      expect(titlePage).toMatchObject({ title: "Neap", authors: "Jo Vale", [field]: value });
    });

    it("places unlabelled rows by their position among labelled ones, which keep their own fields", () => {
      const { titlePage } = read(`
        <Paragraph Alignment="Center"><Text>Neap</Text></Paragraph>
        <Paragraph Alignment="Center"><Text>Written by</Text></Paragraph>
        <Paragraph Alignment="Center"><Text TirTitleField="title">The Neap</Text></Paragraph>
        <Paragraph Alignment="Center"><Text>Jo Vale</Text></Paragraph>
        <Paragraph Alignment="Center"><Text TirTitleField="source">Based on Neap</Text></Paragraph>
        <Paragraph Alignment="Center"><Text>Kit Moss</Text></Paragraph>`).script;
      expect(titlePage).toEqual({
        title: "The Neap",
        credit: "Written by",
        authors: "Jo Vale",
        source: "Based on Neap",
        contact: "",
        draftDate: "",
        showDraftDate: false,
      });
    });

    it("reads the date only after the first tab of a row with a contact label", () => {
      const { titlePage } = read(`
        <Paragraph Alignment="Left"><Text TirTitleField="contact">scripts@example.test</Text><Text>&#9;</Text><Text>May</Text><Text>&#9;</Text><Text>2026</Text></Paragraph>
        <Paragraph Alignment="Left"><Text TirTitleField="contact">Jo Vale</Text><Text>&#9;</Text></Paragraph>
        <Paragraph Alignment="Left"><Text TirTitleField="contact">Kit Moss</Text><Text> (agent)</Text></Paragraph>`).script;
      expect(titlePage).toMatchObject({
        contact: "scripts@example.test\nJo Vale\nKit Moss",
        draftDate: "May\t2026",
        showDraftDate: true,
      });
    });

    it("reads the contact before the tab of a row with a date label, and splits no row without a label", () => {
      const { titlePage } = read(`
        <Paragraph Alignment="Left"><Text>Vale &amp; Moss</Text><Text>&#9;</Text><Text>Draft 2</Text></Paragraph>
        <Paragraph Alignment="Left"><Text>Jo Vale</Text><Text>&#9;</Text><Text>2nd</Text><Text TirTitleField="draftDate">May</Text></Paragraph>
        <Paragraph Alignment="Left"><Text>&#9;</Text><Text TirTitleField="draftDate">2026</Text></Paragraph>`).script;
      expect(titlePage).toMatchObject({
        contact: "Vale & Moss\tDraft 2\nJo Vale",
        draftDate: "May\n2026",
        showDraftDate: true,
      });
    });

    it.each([
      ['FirstIndent="0.50"', ["title page indents"]],
      ['LeftIndent="1.00"', ["title page indents"]],
      ['RightIndent="7.44323"', ["title page indents"]],
      ['SpaceBefore="24"', ["title page spacing"]],
      ['Spacing="2"', ["title page spacing"]],
      ['Leading="Tight"', ["title page spacing"]],
      ['LeftIndent="1.00" Spacing="2"', ["title page indents", "title page spacing"]],
    ])("reports %s once, keeping each row's text and field", (layout, reported) => {
      const { script, leftOut } = read(`
        <Paragraph Alignment="Center" ${layout}><Text>Written by</Text></Paragraph>
        <Paragraph Alignment="Left" ${layout}><Text TirTitleField="contact">jo@example.test</Text></Paragraph>`);
      expect(script.titlePage).toMatchObject({
        title: "Written by",
        credit: "",
        contact: "jo@example.test",
      });
      expect(leftOut).toEqual(reported.map((text) => ({ kind: "layout", text, at: null })));
    });

    it.each([
      [
        "nothing for indents and spacing that match Tir's or sit on blank rows",
        `<Paragraph Alignment="Center" FirstIndent="0" LeftIndent="1.5" RightIndent="7.500" SpaceBefore="0.0" Spacing="1.0" Leading="Regular"><Text>Neap</Text></Paragraph>
        <Paragraph Alignment="Center" LeftIndent="1.00" SpaceBefore="24"/>
        <Paragraph Alignment="Left" LeftIndent="1.00" Spacing="2" Leading="Tight"><Text> </Text></Paragraph>`,
        [],
      ],
      [
        "capitals on a centred row after the title",
        `<Paragraph Alignment="Center"><Text Style="AllCaps">Neap</Text></Paragraph>
        <Paragraph Alignment="Center"/>
        <Paragraph Alignment="Center"><Text Style="AllCaps">Jo Vale</Text></Paragraph>`,
        ["title page all caps"],
      ],
      [
        "capitals on a bottom row",
        `<Paragraph Alignment="Center"><Text>Neap</Text></Paragraph>
        <Paragraph Alignment="Left"><Text Style="AllCaps">Jo Vale</Text></Paragraph>`,
        ["title page all caps"],
      ],
      [
        "nothing for type styles on blank runs",
        `<Paragraph Alignment="Center"><Text Font="Arial" Style="Bold">  </Text><Text>Neap</Text></Paragraph>
        <Paragraph Alignment="Left"><Text Style="AllCaps">&#9;</Text><Text>Jo Vale</Text></Paragraph>`,
        [],
      ],
    ])("reports %s", (_name, rows, reported) => {
      expect(read(rows).leftOut.map(({ text }) => text)).toEqual(reported);
    });
  });

  it("discloses each kind of layout and formatting Tir does not keep, once, where it first appears", () => {
    const source = script(
      `<Paragraph Type="Scene Heading"><Text>INT. PUMP HOUSE - NIGHT</Text></Paragraph>
      <Paragraph Type="Shot"><Text>The gauge</Text></Paragraph>
      <Paragraph Type="Action" Alignment="Right"><Text>Water rises.</Text></Paragraph>
      <Paragraph Type="Action" Alignment="Center" LeftIndent="1.50"><Text Style="Bold+Italic">Kept.</Text></Paragraph>
      <Paragraph Type="Action" LeftIndent="2.00">
        <Text>Jo </Text><Text Font="Arial" Size="14" Color="#FFFF00000000" Style="Strikeout">wades</Text><Text Style="Strikeout"> in.</Text>
      </Paragraph>
      <Paragraph Type="Character"><Text Style="AllCaps">JO</Text></Paragraph>
      <Paragraph Type="Transition" Alignment="Right"><Text>CUT TO:</Text></Paragraph>`,
      `<ElementSettings Type="Scene Heading"><FontSpec Style="Bold+AllCaps"/></ElementSettings>
      <ElementSettings Type="Shot">
        <FontSpec Background="#8270FFFF04E0" Style="AllCaps"/><ParagraphSpec Alignment="Right"/>
      </ElementSettings>
      <PageLayout TopMargin="90" BottomMargin="72" HeaderMargin="36" FooterMargin="36" DocumentLeading="Tight" BreakDialogueAndActionAtSentences="No">
        <PageSize Width="8.27" Height="11.69"/>
      </PageLayout>
      <MoresAndContinueds><DialogueBreaks DialogueTop="(cont'd)"/></MoresAndContinueds>
      <HeaderAndFooter><Header><Paragraph><Text>Neap</Text><DynamicLabel Type="Page #"/></Paragraph></Header></HeaderAndFooter>`,
    );
    expect(readFdx(source).leftOut).toEqual([
      { kind: "formatting", text: "bold", at: 0 },
      { kind: "layout", text: "Shot alignment", at: 1 },
      { kind: "formatting", text: "highlighting", at: 1 },
      { kind: "layout", text: "Action alignment", at: 2 },
      { kind: "layout", text: "Action indents", at: 4 },
      { kind: "formatting", text: "font Arial", at: 4, offset: 3 },
      { kind: "formatting", text: "14 pt type", at: 4, offset: 3 },
      { kind: "formatting", text: "coloured text", at: 4, offset: 3 },
      { kind: "formatting", text: "strikeout", at: 4, offset: 3 },
      { kind: "layout", text: "page size", at: null },
      { kind: "layout", text: "page margins", at: null },
      { kind: "layout", text: "line spacing", at: null },
      { kind: "layout", text: "page breaks within sentences", at: null },
      { kind: "layout", text: "mores and continueds", at: null },
      { kind: "layout", text: "header and footer", at: null },
    ]);
  });

  it("locates inherited formatting at its first effective run and still reports later overrides", () => {
    const source = script(
      `<Paragraph Type="Action"><Text Style="">Plain.</Text></Paragraph>
      <Paragraph Type="Action"><Text>Jo </Text><Text>waits.</Text></Paragraph>
      <Paragraph Type="Action"><Text Style="Strikeout">Kit waits.</Text></Paragraph>`,
      '<ElementSettings Type="Action"><FontSpec Style="Bold+Bold"/></ElementSettings>',
    );
    expect(readFdx(source).leftOut).toEqual([
      { kind: "formatting", text: "bold", at: 1 },
      { kind: "formatting", text: "strikeout", at: 2 },
    ]);
  });

  it("reads a paragraph's own layout over its template's, keeping only its own centring", () => {
    const source = script(
      `<Paragraph Type="Action" LeftIndent="1.50"><Text>Own indent.</Text></Paragraph>
      <Paragraph Type="Action"><Text>Template indent.</Text></Paragraph>
      <Paragraph Type="Shot" Alignment="Center"><Text>OWN CENTRING</Text></Paragraph>
      <Paragraph Type="General"><Text>Template centring.</Text></Paragraph>`,
      `<ElementSettings Type="Action"><ParagraphSpec LeftIndent="2.00"/></ElementSettings>
      <ElementSettings Type="Shot"><ParagraphSpec Alignment="Right"/></ElementSettings>
      <ElementSettings Type="General"><ParagraphSpec Alignment="Center"/></ElementSettings>`,
    );
    expect(readFdx(source).leftOut).toEqual([
      { kind: "layout", text: "Action indents", at: 1 },
      { kind: "layout", text: "General alignment", at: 3 },
    ]);
  });

  it("reports type styles in Final Draft's words, keeping any Courier at Tir's size in black on white", () => {
    const source = script(
      `<Paragraph Type="Action"><Text Font="courier new" Size="12.0" Color="#000" Background="#ffffffffffff">Kept. </Text><Text Style="AllCaps+DoubleUnderline">LOUD</Text></Paragraph>`,
    );
    expect(readFdx(source).leftOut).toEqual([
      { kind: "formatting", text: "all caps", at: 0, offset: 6 },
      { kind: "formatting", text: "double underline", at: 0, offset: 6 },
    ]);
  });

  it("reads matching layout settings and warns about the former automatic continuation setting", () => {
    const run =
      'AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="#000000000000" Font="Courier Final Draft" Size="12"';
    const spec = (type: string, left: string, right: string, before: string, extra = "") =>
      `<ElementSettings Type="${type}"><FontSpec ${run} Style="${extra}"/><ParagraphSpec Alignment="${type === "Transition" ? "Right" : "Left"}" FirstIndent="${type === "Parenthetical" ? "-0.10" : "0.00"}" Leading="Regular" LeftIndent="${left}" RightIndent="${right}" SpaceBefore="${before}" Spacing="1" StartsNewPage="No"/></ElementSettings>`;
    const source = script(
      `<Paragraph Type="Scene Heading"><Text ${run} Style="AllCaps">EXT. QUAY - DAWN</Text></Paragraph>
      <Paragraph Type="Action" Alignment="Left" FirstIndent="0.00" Leading="Regular" LeftIndent="1.50" RightIndent="7.50" SpaceBefore="12" Spacing="1" StartsNewPage="Yes"><Text ${run} Style="">The tide is out.</Text></Paragraph>
      <Paragraph Type="Character"><Text>KIT</Text></Paragraph>
      <Paragraph Type="Parenthetical"><Text>(quietly)</Text></Paragraph>
      <Paragraph Type="Dialogue"><Text ${run} Style="">Late again.</Text></Paragraph>
      <Paragraph Type="Transition"><Text>CUT TO:</Text></Paragraph>
      <Paragraph Type="Shot"><Text>THE BUOY</Text></Paragraph>
      <Paragraph Type="General"><Text>End.</Text></Paragraph>`,
      `${[
        spec("General", "1.50", "7.50", "0"),
        spec("Scene Heading", "1.50", "7.50", "24", "AllCaps"),
        spec("Action", "1.50", "7.50", "12"),
        spec("Character", "3.50", "7.25", "12", "AllCaps"),
        spec("Parenthetical", "3.00", "5.50", "0"),
        spec("Dialogue", "2.50", "6.00", "0"),
        spec("Transition", "5.50", "7.10", "12", "AllCaps"),
        spec("Shot", "1.50", "7.50", "24", "AllCaps"),
      ].join("")}
      <PageLayout BackgroundColor="#FFFFFFFFFFFF" BottomMargin="72" BreakDialogueAndActionAtSentences="Yes" DocumentLeading="Normal" FooterMargin="36" HeaderMargin="36" TopMargin="72" UsesSmartQuotes="Yes">
        <PageSize Height="11.00" Width="8.50"/>
      </PageLayout>
      <MoresAndContinueds>
        <DialogueBreaks AutomaticCharacterContinueds="No" BottomOfPage="Yes" DialogueBottom="(MORE)" DialogueTop="(CONT'D)" TopOfNext="Yes"/>
        <SceneBreaks ContinuedNumber="No" SceneBottom="(CONTINUED)" SceneBottomOfPage="No" SceneTop="CONTINUED:" SceneTopOfNext="No"/>
      </MoresAndContinueds>
      <HeaderAndFooter FooterFirstPage="Yes" FooterVisible="No" HeaderFirstPage="No" HeaderVisible="Yes" StartingPage="1">
        <Header><Paragraph><Text ${run}>&#9;</Text><DynamicLabel Type="Collated Revisions"/><Text>&#9;</Text><DynamicLabel Type="Page #"/><Text>.</Text></Paragraph></Header>
        <Footer><Paragraph><Text>Footer not shown</Text></Paragraph></Footer>
      </HeaderAndFooter>
      <TitlePage><Content>
        <Paragraph Alignment="Center"><Text ${run} Style="AllCaps">Neap</Text></Paragraph>
        <Paragraph Alignment="Center"/>
        <Paragraph Alignment="Center"><Text ${run} Style="">Written by</Text></Paragraph>
        <Paragraph Alignment="Center"><Text ${run} Style="">Kit Moss</Text></Paragraph>
      </Content></TitlePage>`,
    );
    const matching = readFdx(source);
    expect(matching.leftOut).toEqual([]);
    const legacy = readFdx(
      source.replace('AutomaticCharacterContinueds="No"', 'AutomaticCharacterContinueds="Yes"'),
    );
    expect(legacy).toEqual({
      script: matching.script,
      leftOut: [{ kind: "layout", text: "mores and continueds", at: null }],
    });
  });

  it.each([
    ['LeftIndent="1.5" FirstIndent="0.005"', []],
    ['FirstIndent="0.006"', ["Action indents"]],
    ['LeftIndent="1.00"', ["Action indents"]],
    ['FirstIndent=" "', ["Action indents"]],
    ['LeftIndent="wide"', ["Action indents"]],
    ['Alignment="0"', ["Action alignment"]],
  ])("compares %s with Tir's layout as numbers within rounding, else as text", (attrs, lost) => {
    const source = script(`<Paragraph Type="Action" ${attrs}><Text>Rain.</Text></Paragraph>`);
    expect(readFdx(source).leftOut.map(({ text }) => text)).toEqual(lost);
  });

  it("matches Tir's continued mark written with a typographic apostrophe", () => {
    const source = script(
      "",
      '<MoresAndContinueds><DialogueBreaks DialogueTop="(CONT’D)"/></MoresAndContinueds>',
    );
    expect(readFdx(source).leftOut).toEqual([]);
  });

  it.each(['SceneBottomOfPage="Yes"', 'SceneTopOfNext="Yes"'])(
    "reports scene continueds Tir does not print, set by %s",
    (attrs) => {
      const source = script("", `<MoresAndContinueds><SceneBreaks ${attrs}/></MoresAndContinueds>`);
      expect(readFdx(source).leftOut).toEqual([
        { kind: "layout", text: "mores and continueds", at: null },
      ]);
    },
  );

  describe("header and footer", () => {
    const pageNumber = '<Paragraph><DynamicLabel Type="Page #"/><Text>.</Text></Paragraph>';
    const reported = (attrs: string, parts: string) =>
      readFdx(script("", `<HeaderAndFooter ${attrs}>${parts}</HeaderAndFooter>`)).leftOut;

    it.each([
      [
        "a header of the page number, revision labels and dots over a footer not shown",
        "",
        `<Header><Paragraph><Text> </Text><DynamicLabel Type="Last Revised"/><DynamicLabel Type="Page #"/><Text>.</Text></Paragraph></Header>
        <Footer><Paragraph><Text>Draft</Text></Paragraph></Footer>`,
      ],
      [
        "Tir's settings without a header",
        'HeaderVisible="Yes" HeaderFirstPage="No" StartingPage="1.00"',
        "",
      ],
      [
        "a shown footer that prints nothing",
        'FooterVisible="Yes"',
        `<Header>${pageNumber}</Header>
        <Footer><Paragraph><Text> . </Text><DynamicLabel Type="Collated Revisions"/></Paragraph></Footer>`,
      ],
      [
        "an empty run beside the page number",
        "",
        '<Header><Paragraph><Text/><DynamicLabel Type="Page #"/></Paragraph></Header>',
      ],
      ["a shown footer that is absent", 'FooterVisible="Yes"', `<Header>${pageNumber}</Header>`],
    ])("keeps %s", (_name, attrs, parts) => {
      expect(reported(attrs, parts)).toEqual([]);
    });

    it.each([
      ["a hidden header", 'HeaderVisible="No"', `<Header>${pageNumber}</Header>`],
      ["a header on the first page", 'HeaderFirstPage="Yes"', `<Header>${pageNumber}</Header>`],
      ["numbering from another page", 'StartingPage="2"', `<Header>${pageNumber}</Header>`],
      [
        "a header without the page number",
        "",
        "<Header><Paragraph><Text>.</Text></Paragraph></Header>",
      ],
      [
        "a header with another label",
        "",
        '<Header><Paragraph><DynamicLabel Type="Page #"/><DynamicLabel Type="Scene #"/></Paragraph></Header>',
      ],
      ["a page number in a shown footer", 'FooterVisible="Yes"', `<Footer>${pageNumber}</Footer>`],
      [
        "text in a shown footer",
        'FooterVisible="Yes"',
        "<Footer><Paragraph><Text>Draft</Text></Paragraph></Footer>",
      ],
    ])("reports %s", (_name, attrs, parts) => {
      expect(reported(attrs, parts)).toEqual([
        { kind: "layout", text: "header and footer", at: null },
      ]);
    });
  });

  it("reports a note by its trimmed text, else by its name, else without text", () => {
    const source = script(
      "",
      `<UnanchoredScriptNotes>
        <ScriptNote Name="Tide"><Paragraph><Text>  Check the tide. </Text></Paragraph><Paragraph/></ScriptNote>
        <ScriptNote Name="Gulls"><Paragraph><Text> </Text></Paragraph></ScriptNote>
        <ScriptNote/>
      </UnanchoredScriptNotes>`,
    );
    expect(readFdx(source).leftOut).toEqual([
      { kind: "scriptNote", text: "Check the tide.", at: null },
      { kind: "scriptNote", text: "Gulls", at: null },
      { kind: "scriptNote", text: "", at: null },
    ]);
  });

  it("names a revision set with an empty name by its number", () => {
    const source = script(
      '<Paragraph Type="Action"><Text RevisionID="1">Rain.</Text></Paragraph>',
      '<Revisions><Revision ID="1" Name=""/></Revisions>',
    );
    expect(readFdx(source).leftOut).toEqual([{ kind: "revision", text: "Revision 1", at: 0 }]);
  });

  it("reports notes and revisions on the paragraph wrapping a dual pair and on the title page", () => {
    const source = script(
      `<Paragraph Type="Action"><Text>Two radios crackle.</Text></Paragraph>
      <Paragraph RevisionID="1">
        <DualDialogue>
          <Paragraph Type="Character"><Text>JO</Text></Paragraph>
          <Paragraph Type="Dialogue"><Text>Ready.</Text></Paragraph>
          <Paragraph Type="Character"><Text>REN</Text></Paragraph>
          <Paragraph Type="Dialogue"><Text>Go.</Text></Paragraph>
        </DualDialogue>
        <ScriptNote><Paragraph><Text>Read this together.</Text></Paragraph></ScriptNote>
      </Paragraph>`,
      `<TitlePage><Content>
        <Paragraph Alignment="Center" RevisionID="2"><Text>The Glass Tide</Text></Paragraph>
      </Content></TitlePage>
      <Revisions>
        <Revision ID="1" Name="Blue"/>
        <Revision ID="2" Name="Pink"/>
        <Revision ID="3" Name="Yellow" FullRevision="Yes"/>
      </Revisions>`,
    );
    expect(readFdx(source).leftOut).toEqual([
      { kind: "revision", text: "Blue", at: 1 },
      { kind: "scriptNote", text: "Read this together.", at: 1 },
      { kind: "revision", text: "Pink", at: null },
      { kind: "revision", text: "Yellow", at: null },
    ]);
  });

  it("reads a Story Architect-style title page without inventing a credit or date", () => {
    expect(readFdx(storyArchitect)).toEqual({
      script: {
        titlePage: {
          title: "Neap",
          credit: "",
          authors: "Ren Moss",
          source: "",
          contact: "scripts@example.test",
          draftDate: "",
          showDraftDate: false,
        },
        elements: [{ type: "dialogue", text: "Fish nets" }],
      },
      leftOut: [],
    });
  });

  it.each([
    ["a Final Draft script", finalDraft],
    ["a Story Architect script", storyArchitect],
  ])("exports and reimports everything Tir kept from %s", (_name, source) => {
    const { script } = readFdx(source);
    expect(readFdx(writeFdx(script))).toEqual({ script, leftOut: [] });
  });

  it.each([
    ["an external", '<!DOCTYPE FinalDraft [<!ENTITY attachment SYSTEM "file:///not-a-script">]>'],
    ["an internal", '<!DOCTYPE FinalDraft [<!ENTITY attachment "inline text">]>'],
  ])("refuses an XML fixture with %s entity declaration", (_kind, doctype) => {
    expect(() =>
      readFdx(doctype + script('<Paragraph Type="Action"><Text>&attachment;</Text></Paragraph>')),
    ).toThrow(/DOCTYPE/);
  });

  it.each([
    ["not an FDX root", "<Other><Content/></Other>"],
    [
      "no screenplay content",
      '<FinalDraft DocumentType="Script"><TitlePage><Content/></TitlePage></FinalDraft>',
    ],
    ["truncated XML", '<FinalDraft DocumentType="Script"><Content>'],
    ["unbound entity", script('<Paragraph Type="Action"><Text>&missing;</Text></Paragraph>')],
    ["invalid XML in a branch Tir does not read", script("", "<SmartType>&missing;</SmartType>")],
    ["a root named like an object property", "<constructor><Content/></constructor>"],
  ])("refuses %s", (_reason, source) => {
    expect(() => readFdx(source)).toThrow(/Final Draft/);
  });

  it("refuses an oversized source and excessive XML nesting", () => {
    expect(() => readFdx(script(`<!--${" ".repeat(8 * 1024 * 1024)}-->`))).toThrow(/too large/);
    expect(() => readFdx(script(`${"<Ignored>".repeat(70)}${"</Ignored>".repeat(70)}`))).toThrow(
      /nested/,
    );
  });

  it("refuses compact files that expand into too many script elements or report rows", () => {
    expect(() => readFdx(script('<Paragraph Type="Action"/>'.repeat(50_001)))).toThrow(
      /too many screenplay records/,
    );
    const notes = (count: number) =>
      `<UnanchoredScriptNotes>${"<ScriptNote/>".repeat(count)}</UnanchoredScriptNotes>`;
    expect(readFdx(script("", notes(5_000))).leftOut).toHaveLength(5_000);
    expect(() => readFdx(script("", notes(5_001)))).toThrow(
      "The Final Draft file contains too many omissions for the import report.",
    );
  });

  it("bounds the combined report text even when there are few omissions", () => {
    const notes = (extra: string) => `<UnanchoredScriptNotes>
      <ScriptNote><Paragraph><Text>${"x".repeat(131_072)}</Text></Paragraph></ScriptNote>
      <ScriptNote><Paragraph><Text>${"y".repeat(131_072)}${extra}</Text></Paragraph></ScriptNote>
    </UnanchoredScriptNotes>`;
    expect(readFdx(script("", notes(""))).leftOut.map(({ text }) => text.length)).toEqual([
      131_072, 131_072,
    ]);
    expect(() => readFdx(script("", notes("z")))).toThrow(
      "The Final Draft file exceeds the limit of 262,144 UTF-16 code units of import report text.",
    );
  });
});
