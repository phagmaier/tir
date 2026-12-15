import { expect, it } from "vitest";
import { expandTitleTabs } from "./layout.ts";
import { emptyTitlePage } from "./model.ts";
import { titlePageLines } from "./title-layout.ts";

it("prints each field's lines as the preview shows them: tabs to the next stop, the title in capitals", () => {
  const title = "Die Straße\tﬃ\nŉ\t\u{1F30A}é\t.\n";
  const contact = "Mara\tEllison\n\t\tmara@example.test\n\nAgent:\tİris";
  const page = { ...emptyTitlePage(), title, contact };
  const printed = (field: "title" | "contact") =>
    titlePageLines(page)
      .filter((line) => line.field === field)
      .map(({ text }) => text);
  const shown = (text: string) => expandTitleTabs(text).split("\n");
  expect(printed("title")).toEqual(shown(title.toUpperCase()).slice(0, -1));
  expect(printed("contact")).toEqual(shown(contact));
});
