import { expect, test } from "vitest";
import { action, cue, everyFormat, featureScript } from "../core/fixtures/scripts.ts";
import type { Element } from "../core/model.ts";
import { fromDocument, schema, toDocument, toNode } from "./editor-model.ts";

test("round-trips element attributes, overlapping styles and exact UTF-16 text", () => {
  const elements: Element[] = [
    { type: "sceneHeading", text: "Int. Station", pageBreakBefore: true },
    {
      type: "action",
      text: "À 🚉  platform.\nStill here.",
      centred: true,
      bold: [[2, 14]],
      italic: [[4, 20]],
      underline: [[15, 26]],
    },
    { type: "character", text: "MARA", dual: true },
    { type: "dialogue", text: "" },
  ];
  expect(fromDocument(toDocument(elements))).toEqual(elements);
});

test("round-trips every element type and format, and a feature-length script", () => {
  expect(fromDocument(toDocument(everyFormat.elements))).toEqual(everyFormat.elements);
  const feature = featureScript(150);
  expect(fromDocument(toDocument(feature))).toEqual(feature);
});

test.each(["centred", "dual", "pageBreakBefore"])(
  "refuses an element whose %s is not true or false",
  (flag) => {
    expect(() => schema.node("element", { [flag]: "yes" })).toThrow(RangeError);
  },
);

test("gives an empty script one empty action to type in", () => {
  expect(fromDocument(toDocument([]))).toEqual([{ type: "action", text: "" }]);
});

test("converts an element once: an element an edit leaves untouched comes back as the same object", () => {
  const doc = toDocument([action("Rain."), cue("MARA")]);
  const [rain, mara] = fromDocument(doc);
  const edited = doc.copy(doc.content.replaceChild(1, toNode(cue("TEO"))));
  const [rainAgain, teo] = fromDocument(edited);
  expect(rainAgain).toBe(rain);
  expect(teo).not.toBe(mara);
  expect(teo).toEqual(cue("TEO"));
});
