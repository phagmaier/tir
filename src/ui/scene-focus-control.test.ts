// @vitest-environment happy-dom
import { type EditorState, TextSelection, type Transaction } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { afterEach, describe, expect, it } from "vitest";
import type { Element } from "../core/model.ts";
import { action, heading, stateOf } from "./editor-harness.ts";
import { Projection } from "./projection.ts";
import { sceneFocusControl, sceneRange } from "./scene-focus.ts";

afterEach(() => document.body.replaceChildren());

interface MadeView {
  update?: (view: EditorView, before: EditorState) => void;
  destroy?: () => void;
}

function controlOver(elements: readonly Element[]) {
  const bar = document.createElement("div");
  document.body.append(bar);
  let state = stateOf(elements);
  const heard: string[] = [];
  const plugin = sceneFocusControl(bar, new Projection(state.doc), () => heard.push("script"));
  const views = new Set<MadeView>();
  const view = {
    get state() {
      return state;
    },
    dispatch(tr: Transaction) {
      const before = state;
      state = state.apply(tr);
      for (const each of views) each.update?.(view as unknown as EditorView, before);
    },
    focus: () => heard.push("editor"),
  };
  const mount = (): MadeView => {
    const made = plugin.spec.view?.(view as unknown as EditorView) ?? {};
    views.add(made);
    return made;
  };
  const first = mount();
  const remount = () => {
    first.destroy?.();
    views.delete(first);
    mount();
  };
  const control = bar.querySelector("button") as HTMLButtonElement;
  return { control, view, heard, remount, state: () => state };
}

describe("the scene focus button", () => {
  it("is off before the first scene heading, where there is no scene to focus", () => {
    const { control } = controlOver([action("La|mp."), heading("INT. HALL - DAY")]);
    expect(control.getAttribute("aria-label")).toBe("Scene focus");
    expect(control.className).toBe("bar-icon scene-focus");
    expect(control.disabled).toBe(true);
    expect(control.getAttribute("aria-pressed")).toBe("false");
    expect(control.title).toBe("Focus the scene at the caret");
  });

  it("focuses the scene at the caret, showing the script first, and shows the full script again", () => {
    const { control, heard, state } = controlOver([heading("INT. HALL - DAY"), action("La|mp.")]);
    expect(control.disabled).toBe(false);
    control.click();
    expect(heard).toEqual(["script", "editor"]);
    expect(sceneRange(state())).not.toBeNull();
    expect(control.getAttribute("aria-pressed")).toBe("true");
    expect(control.title).toBe("Show the full script");
    control.click();
    expect(sceneRange(state())).toBeNull();
    expect(control.getAttribute("aria-pressed")).toBe("false");
    expect(control.title).toBe("Focus the scene at the caret");
  });

  it("follows the caret out of every scene", () => {
    const { control, view, state } = controlOver([
      action("Lamp."),
      heading("INT. HALL - DAY"),
      action("La|mp."),
    ]);
    expect(control.disabled).toBe(false);
    view.dispatch(state().tr.setSelection(TextSelection.create(state().doc, 2)));
    expect(control.disabled).toBe(true);
  });

  it("stays on while the caret leaves the focused scene's text", () => {
    const { control, view, state } = controlOver([heading("INT. HALL - DAY"), action("La|mp.")]);
    control.click();
    view.dispatch(state().tr.setSelection(TextSelection.create(state().doc, 2)));
    expect(control.disabled).toBe(false);
    expect(control.getAttribute("aria-pressed")).toBe("true");
  });

  it("leaves the caret in the editor when pressed", () => {
    const { control } = controlOver([heading("INT. HALL - DAY"), action("La|mp.")]);
    const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    control.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
  });

  it("answers a press once after the editor makes its view again", () => {
    const { control, remount, state } = controlOver([heading("INT. HALL - DAY"), action("La|mp.")]);
    remount();
    control.click();
    expect(sceneRange(state())).not.toBeNull();
  });
});
