import { describe, expect, it } from "vitest";
import { SHORTCUTS } from "./shortcuts.ts";

/** The rows of the sheet's group `heading`. */
const group = (heading: string) => SHORTCUTS.flat().find(([named]) => named === heading)?.[1];

describe("the keyboard shortcuts sheet", () => {
  it("names the element and format keys as the brief gives them", () => {
    expect(group("Elements")?.slice(0, 8)).toEqual([
      ["Scene Heading", ["Ctrl+1"]],
      ["Action", ["Ctrl+2"]],
      ["Character", ["Ctrl+3"]],
      ["Parenthetical", ["Ctrl+4"]],
      ["Dialogue", ["Ctrl+5"]],
      ["Transition", ["Ctrl+6"]],
      ["Shot", ["Ctrl+7"]],
      ["General", ["Ctrl+0"]],
    ]);
    expect(group("Format")).toEqual([
      ["Bold", ["Ctrl+B"]],
      ["Italic", ["Ctrl+I"]],
      ["Underline", ["Ctrl+U"]],
      ["Centre", ["Ctrl+E"]],
      ["Dual dialogue", ["Ctrl+Alt+D"]],
      ["Page break", ["Ctrl+Enter"]],
    ]);
  });

  it("names the undo and redo keys", () => {
    expect(group("Editing")?.slice(0, 2)).toEqual([
      ["Undo", ["Ctrl+Z"]],
      ["Redo", ["Ctrl+Shift+Z", "Ctrl+Y"]],
    ]);
  });
});
