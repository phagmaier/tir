// @vitest-environment happy-dom
import type { Node as Doc } from "prosemirror-model";
import { EditorState, type PluginView, TextSelection, type Transaction } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Element } from "../core/model.ts";
import { action, heading, stateOf } from "./editor-harness.ts";
import { toDocument } from "./editor-model.ts";
import { PITCH_PX, Projection, ROW_PX } from "./projection.ts";
import { sceneRange, toggleSceneFocus } from "./scene-focus.ts";
import { sceneSidebar } from "./sidebar.ts";

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function changesIn(target: Node): () => string[] {
  const records: MutationRecord[] = [];
  const observer = new MutationObserver((found) => records.push(...found));
  observer.observe(target, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  const where = (node: Node) => {
    const element = node instanceof Element ? node : node.parentElement;
    const row = element?.closest("li");
    const place = row ? `row ${[...(row.parentElement?.children ?? [])].indexOf(row) + 1}` : "head";
    return `${place} ${element?.className}`;
  };
  return () => {
    records.push(...observer.takeRecords());
    observer.disconnect();
    return records.map((record) =>
      record.type === "attributes"
        ? `${where(record.target)} ${record.attributeName}`
        : `${where(record.target)} ${record.type}`,
    );
  };
}

const painted = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve)));

const PAGE_OF_RAIN = "Rain on the harbour wall. ".repeat(160);

function sidebarOver(elements: readonly Element[], { zoom = 1 } = {}) {
  const sidebar = document.createElement("nav");
  const titlePageRow = document.createElement("button");
  sidebar.append(titlePageRow);
  document.body.append(sidebar);
  let resized = () => {};
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        resized = callback;
      }
      observe() {}
    },
  );
  let state = stateOf(elements);
  const projection = new Projection(state.doc);
  const heard: string[] = [];
  const plugin = sceneSidebar(
    sidebar,
    projection,
    () => zoom,
    () => heard.push("script"),
  );
  const views = new Set<PluginView>();
  const view = {
    get state() {
      return state;
    },
    dispatch(tr: Transaction) {
      const { state: next, transactions } = state.applyTransaction(tr);
      const changes = transactions.filter((each) => each.docChanged);
      const before = sceneRange(state);
      const scope = sceneRange(next);
      for (const change of changes) projection.apply(change);
      if (changes.length > 0 || before !== scope) {
        projection.setScene(scope ? projection.indexAt(scope.from) : undefined);
      }
      const previous = state;
      state = next;
      for (const each of views) each.update?.(editor, previous);
    },
    focus: () => heard.push("editor"),
  };
  const editor = view as unknown as EditorView;
  const mount = () => {
    const made: PluginView = plugin.spec.view?.(editor) ?? {};
    views.add(made);
    return made;
  };
  let mounted = mount();
  const list = sidebar.querySelector("ol") as HTMLOListElement;
  const buttons = () => [...list.querySelectorAll("button")];
  const row = (number: number) => buttons()[number - 1] as HTMLButtonElement;
  return {
    sidebar,
    titlePageRow,
    list,
    projection,
    heard,
    row,
    buttons,
    state: () => state,
    count: () => sidebar.querySelector(".scenes-head span:last-child")?.textContent,
    rows: () =>
      buttons().map((button) => ({
        number: button.querySelector(".no")?.textContent,
        heading: button.querySelector(".hd")?.textContent,
        page: button.querySelector(".pg")?.textContent,
        title: button.title,
        label: button.getAttribute("aria-label"),
      })),
    current: () =>
      buttons().flatMap((button, i) => (button.hasAttribute("aria-current") ? [i + 1] : [])),
    currentMark: () => list.querySelector("[aria-current]")?.getAttribute("aria-current"),
    enabled: () => buttons().flatMap((button, i) => (button.disabled ? [] : [i + 1])),
    caretAt(pos: number) {
      view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, pos)));
    },
    rewrite(next: readonly Element[], caretIn?: number) {
      const tr = state.tr.replaceWith(0, state.doc.content.size, toDocument(next).content);
      if (caretIn !== undefined) {
        tr.setSelection(TextSelection.create(tr.doc, startOf(tr.doc, caretIn) + 1));
      }
      view.dispatch(tr);
    },
    insertText(text: string, pos: number) {
      view.dispatch(state.tr.insertText(text, pos));
    },
    makeHeading(index: number) {
      view.dispatch(state.tr.setNodeAttribute(startOf(state, index), "type", "sceneHeading"));
    },
    toggleFocus() {
      toggleSceneFocus(state, (tr) => view.dispatch(tr));
    },
    open(next: readonly Element[]) {
      state = stateOf(next);
      projection.rebuild(state.doc);
      projection.setScene();
      mounted.destroy?.();
      views.delete(mounted);
      mounted = mount();
    },
    measure({ rowHeight, listHeight }: { rowHeight: number; listHeight: number }) {
      const fixed = (value: number) => ({ value, configurable: true });
      Object.defineProperty(list, "clientHeight", fixed(listHeight));
      buttons().forEach((button, i) => {
        Object.defineProperty(button, "offsetHeight", fixed(rowHeight));
        Object.defineProperty(button.parentElement, "offsetTop", fixed(i * rowHeight));
      });
    },
    resized: () => resized(),
  };
}

function startOf(state: EditorState | Doc, index: number): number {
  const doc = state instanceof EditorState ? state.doc : state;
  let start = 0;
  for (let i = 0; i < index; i++) start += doc.child(i).nodeSize;
  return start;
}

const SIX_SCENES = [1, 2, 3, 4, 5, 6].flatMap((n) => [
  heading(n === 1 ? "|INT. ROOM 1 - DAY" : `INT. ROOM ${n} - DAY`),
  action("Dust."),
]);

const THREE_SCENES = [
  action("|Before any scene."),
  heading("INT. HALL - DAY"),
  action(PAGE_OF_RAIN),
  heading(""),
  action("Gulls."),
  heading("EXT. PIER - NIGHT"),
  action("Wind."),
];

describe("the scene sidebar", () => {
  it("lists each scene's number, heading and starting page after the sidebar's own rows", () => {
    const { sidebar, titlePageRow, list, count, rows } = sidebarOver(THREE_SCENES);
    expect(sidebar.firstChild).toBe(titlePageRow);
    const head = sidebar.children[1] as HTMLElement;
    expect(head.className).toBe("scenes-head");
    expect(head.textContent).toBe("Scenes3");
    expect(sidebar.children[2]).toBe(list);
    expect(list.className).toBe("scenes");
    expect(count()).toBe("3");
    expect(rows()).toEqual([
      {
        number: "1",
        heading: "INT. HALL - DAY",
        page: "1",
        title: "INT. HALL - DAY",
        label: "Scene 1: INT. HALL - DAY, page 1",
      },
      { number: "2", heading: "", page: "2", title: "", label: "Scene 2, page 2" },
      {
        number: "3",
        heading: "EXT. PIER - NIGHT",
        page: "2",
        title: "EXT. PIER - NIGHT",
        label: "Scene 3: EXT. PIER - NIGHT, page 2",
      },
    ]);
    const row = list.querySelector("li > button") as HTMLButtonElement;
    expect(row.type).toBe("button");
    expect(row.className).toBe("scene");
    expect([...row.children].map((part) => part.className)).toEqual(["no", "hd", "pg"]);
  });

  it("shows an empty list for a script with no scene heading", () => {
    const { count, rows } = sidebarOver([action("La|mp.")]);
    expect(count()).toBe("0");
    expect(rows()).toEqual([]);
  });

  it("marks the scene holding the caret as the current location, and none before the first scene", () => {
    const sidebar = sidebarOver(THREE_SCENES);
    expect(sidebar.current()).toEqual([]);
    sidebar.caretAt(startOf(sidebar.state(), 4) + 1);
    expect(sidebar.current()).toEqual([2]);
    expect(sidebar.currentMark()).toBe("location");
    sidebar.caretAt(startOf(sidebar.state(), 1) + 1);
    expect(sidebar.current()).toEqual([1]);
    sidebar.caretAt(1);
    expect(sidebar.current()).toEqual([]);
  });

  it("shows an edit's scenes only once the edit's frame is painted", async () => {
    const sidebar = sidebarOver(THREE_SCENES);
    const before = sidebar.rows();
    sidebar.insertText("BIG ", startOf(sidebar.state(), 5) + 1);
    expect(sidebar.rows()).toEqual(before);
    await painted();
    expect(sidebar.rows()[2]).toEqual({
      number: "3",
      heading: "BIG EXT. PIER - NIGHT",
      page: "2",
      title: "BIG EXT. PIER - NIGHT",
      label: "Scene 3: BIG EXT. PIER - NIGHT, page 2",
    });
  });

  it("changes only the parts of the list an edit changed, keeping each text node", async () => {
    const sidebar = sidebarOver(THREE_SCENES);
    const changes = changesIn(sidebar.sidebar);
    sidebar.insertText("BIG ", startOf(sidebar.state(), 5) + 1);
    await painted();
    expect(changes()).toEqual([
      "row 3 hd characterData",
      "row 3 scene title",
      "row 3 scene aria-label",
    ]);
  });

  it("changes nothing in the list while the caret moves and types within a focused scene", async () => {
    const sidebar = sidebarOver(THREE_SCENES);
    sidebar.caretAt(startOf(sidebar.state(), 4) + 1);
    sidebar.toggleFocus();
    await painted();
    const changes = changesIn(sidebar.sidebar);
    sidebar.caretAt(startOf(sidebar.state(), 4) + 3);
    sidebar.insertText("x", startOf(sidebar.state(), 4) + 3);
    await painted();
    expect(changes()).toEqual([]);
  });

  it("renumbers pages, names a heading that was empty and adds and removes rows as scenes change", async () => {
    const sidebar = sidebarOver(THREE_SCENES);
    sidebar.rewrite([
      heading("INT. HALL - DAY"),
      action("Short now."),
      heading("INT. CELLAR - DAY"),
      action("Gulls."),
      heading("EXT. PIER - NIGHT"),
      action("Wind."),
      heading("EXT. ROAD - DAWN"),
    ]);
    await painted();
    expect(sidebar.count()).toBe("4");
    expect(sidebar.rows()).toEqual([
      {
        number: "1",
        heading: "INT. HALL - DAY",
        page: "1",
        title: "INT. HALL - DAY",
        label: "Scene 1: INT. HALL - DAY, page 1",
      },
      {
        number: "2",
        heading: "INT. CELLAR - DAY",
        page: "1",
        title: "INT. CELLAR - DAY",
        label: "Scene 2: INT. CELLAR - DAY, page 1",
      },
      {
        number: "3",
        heading: "EXT. PIER - NIGHT",
        page: "1",
        title: "EXT. PIER - NIGHT",
        label: "Scene 3: EXT. PIER - NIGHT, page 1",
      },
      {
        number: "4",
        heading: "EXT. ROAD - DAWN",
        page: "1",
        title: "EXT. ROAD - DAWN",
        label: "Scene 4: EXT. ROAD - DAWN, page 1",
      },
    ]);
    sidebar.rewrite([action("Lamp."), heading("INT. HALL - DAY")]);
    await painted();
    expect(sidebar.count()).toBe("1");
    expect(sidebar.list.children).toHaveLength(1);
    expect(sidebar.rows().map(({ label }) => label)).toEqual(["Scene 1: INT. HALL - DAY, page 1"]);
  });

  it("moves the current mark to where the caret is once a removed scene's row has gone", async () => {
    const sidebar = sidebarOver(THREE_SCENES);
    sidebar.caretAt(startOf(sidebar.state(), 6) + 1);
    expect(sidebar.current()).toEqual([3]);
    sidebar.rewrite([heading("INT. HALL - DAY"), action("Lamp.")], 0);
    await painted();
    expect(sidebar.current()).toEqual([1]);
    sidebar.rewrite(THREE_SCENES);
    await painted();
    sidebar.caretAt(startOf(sidebar.state(), 6) + 1);
    expect(sidebar.current()).toEqual([3]);
  });

  it("disables every other scene's row at once while a scene is focused", async () => {
    const sidebar = sidebarOver(THREE_SCENES);
    sidebar.caretAt(startOf(sidebar.state(), 4) + 1);
    sidebar.toggleFocus();
    expect(sidebar.enabled()).toEqual([2]);
    sidebar.toggleFocus();
    expect(sidebar.enabled()).toEqual([1, 2, 3]);
    await painted();
    expect(sidebar.enabled()).toEqual([1, 2, 3]);
  });

  it("disables the rows of scenes that an edit in a focused scene adds or moves", async () => {
    const sidebar = sidebarOver(THREE_SCENES);
    sidebar.caretAt(startOf(sidebar.state(), 3) + 1);
    sidebar.toggleFocus();
    sidebar.makeHeading(4);
    await painted();
    expect(sidebar.rows().map(({ heading }) => heading)).toEqual([
      "INT. HALL - DAY",
      "",
      "GULLS.",
      "EXT. PIER - NIGHT",
    ]);
    expect(sidebar.enabled()).toEqual([2]);
  });

  it("goes to a clicked scene: shows the script, focuses the editor and puts the caret on its heading", () => {
    const scrolled = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const sidebar = sidebarOver(THREE_SCENES, { zoom: 2 });
    const scene = sidebar.projection.map.scenes[2];
    if (!scene) throw new Error("no third scene");
    (sidebar.row(3).querySelector(".hd") as HTMLElement).click();
    expect(sidebar.heard).toEqual(["script", "editor"]);
    expect(sidebar.state().selection.head).toBe(startOf(sidebar.state(), 5) + 1);
    expect(sidebar.current()).toEqual([3]);
    expect(scrolled).toHaveBeenCalledWith(
      0,
      2 * ((scene.page - 1) * PITCH_PX + scene.row * ROW_PX),
    );
  });

  it("ignores a click on a disabled row, and on the list around the rows", () => {
    const sidebar = sidebarOver(THREE_SCENES);
    sidebar.caretAt(startOf(sidebar.state(), 4) + 1);
    sidebar.toggleFocus();
    const head = sidebar.state().selection.head;
    sidebar
      .row(1)
      .querySelector(".hd")
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    sidebar.list.click();
    expect(sidebar.heard).toEqual([]);
    expect(sidebar.state().selection.head).toBe(head);
  });

  it("keeps the caret and focus in the editor when a scene is pressed, even one outside a focused scene", () => {
    const sidebar = sidebarOver(THREE_SCENES);
    sidebar.caretAt(startOf(sidebar.state(), 4) + 1);
    sidebar.toggleFocus();
    const press = (target: EventTarget | null) => {
      const down = new PointerEvent("pointerdown", { bubbles: true, cancelable: true });
      target?.dispatchEvent(down);
      return down.defaultPrevented;
    };
    expect(press(sidebar.row(2).querySelector(".pg"))).toBe(true);
    expect(sidebar.row(1).disabled).toBe(true);
    expect(press(sidebar.row(1).querySelector(".hd"))).toBe(true);
    expect(press(sidebar.list)).toBe(false);
  });

  it("goes to a scene once per click after a new script makes the plugin's view again", () => {
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const sidebar = sidebarOver(THREE_SCENES);
    sidebar.open(THREE_SCENES);
    sidebar.row(2).click();
    expect(sidebar.heard).toEqual(["script", "editor"]);
  });

  it("lists a script opened while a scene was focused with every row enabled", () => {
    const sidebar = sidebarOver(THREE_SCENES);
    sidebar.caretAt(startOf(sidebar.state(), 4) + 1);
    sidebar.toggleFocus();
    sidebar.open(SIX_SCENES);
    expect(sidebar.count()).toBe("6");
    expect(sidebar.enabled()).toEqual([1, 2, 3, 4, 5, 6]);
    expect(sidebar.current()).toEqual([1]);
  });

  it("ignores a click on a row whose scene an edit removed before the list catches up", () => {
    const sidebar = sidebarOver(THREE_SCENES);
    sidebar.rewrite([action("Lamp."), heading("INT. HALL - DAY")]);
    expect(() => sidebar.row(3).click()).not.toThrow();
    expect(sidebar.heard).toEqual([]);
  });

  it("scrolls the list just enough to show the current scene", () => {
    const sidebar = sidebarOver(SIX_SCENES);
    sidebar.measure({ rowHeight: 20, listHeight: 50 });
    sidebar.caretAt(startOf(sidebar.state(), 8) + 1);
    expect(sidebar.list.scrollTop).toBe(50);
    sidebar.caretAt(startOf(sidebar.state(), 6) + 1);
    expect(sidebar.list.scrollTop).toBe(50);
    sidebar.caretAt(startOf(sidebar.state(), 2) + 1);
    expect(sidebar.list.scrollTop).toBe(20);
  });

  it("leaves a list the writer scrolled while the caret stays in one scene", () => {
    const sidebar = sidebarOver(SIX_SCENES);
    sidebar.measure({ rowHeight: 20, listHeight: 50 });
    sidebar.caretAt(startOf(sidebar.state(), 8) + 1);
    sidebar.list.scrollTop = 0;
    sidebar.caretAt(startOf(sidebar.state(), 8) + 3);
    expect(sidebar.list.scrollTop).toBe(0);
  });

  it("scrolls nothing when the list resizes with the caret before the first scene", () => {
    const sidebar = sidebarOver([action("La|mp."), ...SIX_SCENES.slice(1)]);
    sidebar.measure({ rowHeight: 20, listHeight: 50 });
    sidebar.list.scrollTop = 30;
    expect(() => sidebar.resized()).not.toThrow();
    expect(sidebar.list.scrollTop).toBe(30);
  });

  it("shows the current scene once a collapsed list can be measured again", () => {
    const sidebar = sidebarOver(SIX_SCENES);
    sidebar.measure({ rowHeight: 0, listHeight: 0 });
    sidebar.caretAt(startOf(sidebar.state(), 8) + 1);
    expect(sidebar.list.scrollTop).toBe(0);
    sidebar.measure({ rowHeight: 20, listHeight: 50 });
    sidebar.resized();
    expect(sidebar.list.scrollTop).toBe(50);
  });

  it("ignores a click on the focused scene's row that a scene added before the list catches up has moved", () => {
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const sidebar = sidebarOver(THREE_SCENES);
    sidebar.rewrite(
      [
        action("Before any scene."),
        heading("INT. HALL - DAY"),
        heading("INT. ATTIC - DAY"),
        heading("EXT. PIER - NIGHT"),
        action("Gulls."),
        heading("EXT. PIER - NIGHT"),
        action("Wind."),
      ],
      6,
    );
    sidebar.toggleFocus();
    expect(sidebar.enabled()).toEqual([3]);
    sidebar.row(3).click();
    expect(sidebar.heard).toEqual([]);
  });

  it("ignores a click in a focused scene until the list shows the scene's edited heading", async () => {
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const sidebar = sidebarOver(THREE_SCENES);
    sidebar.caretAt(startOf(sidebar.state(), 6) + 1);
    sidebar.toggleFocus();
    sidebar.insertText("BIG ", startOf(sidebar.state(), 5) + 1);
    sidebar.row(3).click();
    expect(sidebar.heard).toEqual([]);
    await painted();
    sidebar.row(3).click();
    expect(sidebar.heard).toEqual(["script", "editor"]);
  });
});
