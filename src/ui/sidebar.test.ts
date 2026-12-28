// @vitest-environment happy-dom

import { undo } from "prosemirror-history";
import { TextSelection } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dialogueScript } from "../core/fixtures/dialogue.ts";
import {
  action,
  cue,
  dialogue,
  heading,
  REVISITED_SCENES,
  revisitedPlaces,
} from "../core/fixtures/scripts.ts";
import type { Element } from "../core/model.ts";
import type { Scene } from "../core/script-map.ts";
import { elementStart, stateOf, textStart } from "./editor-harness.ts";
import { toDocument } from "./editor-model.ts";
import { releaseEscape, takeEscape } from "./escape.ts";
import {
  pressEscape,
  pressKey,
  pressOnAButton,
  SHIFT_TAB_AS_WEBKITGTK_REPORTS_IT,
  TAB,
} from "./fixtures/keys.ts";
import { type PluginViewHost, pluginViewHost } from "./fixtures/views.ts";
import { painted } from "./fixtures/waits.ts";
import { jumpTo } from "./jump.ts";
import { moveScene } from "./move-scene.ts";
import { PITCH_PX, Projection, ROW_PX, rowTop, spotTop } from "./projection.ts";
import { HOVER_MS } from "./scene-preview.ts";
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
  const initial = stateOf(elements);
  const projection = new Projection(initial.doc);
  const heard: string[] = [];
  const toasts: string[] = [];
  const { plugin } = sceneSidebar(
    sidebar,
    projection,
    (spot) => jumpTo(host.view, projection, spot, zoom),
    () => heard.push("script"),
    (text) => toasts.push(text),
    () => undefined,
  );
  const host: PluginViewHost = pluginViewHost(initial, plugin, {
    focus: () => heard.push("editor"),
    beforeSwap(transactions) {
      for (const each of transactions) if (each.docChanged) projection.apply(each);
    },
  });
  const { view } = host;
  const list = sidebar.querySelector("ol") as HTMLOListElement;
  const buttons = () => [...list.querySelectorAll("button")];
  const row = (number: number) => buttons()[number - 1] as HTMLButtonElement;
  const field = sidebar.querySelector(".scenes-filter input") as HTMLInputElement;
  const clearButton = sidebar.querySelector(".scenes-filter button") as HTMLButtonElement;
  const none = sidebar.querySelector(".scenes-none") as HTMLElement;
  const count = sidebar.querySelector(".scene-count") as HTMLElement;
  return {
    sidebar,
    view,
    titlePageRow,
    list,
    projection,
    heard,
    toasts,
    row,
    buttons,
    state: () => host.state,
    count,
    countShown: () => (count.hidden ? null : count.textContent),
    described: () =>
      document.getElementById(field.getAttribute("aria-describedby") ?? "")?.textContent,
    rows: () =>
      buttons().map((button) => ({
        number: button.querySelector(".no")?.textContent,
        heading: asWritten(button.querySelector(".hd")?.textContent),
        page: button.querySelector(".pg")?.textContent,
        label: button.getAttribute("aria-label"),
      })),
    current: () =>
      buttons().flatMap((button, i) => (button.hasAttribute("aria-current") ? [i + 1] : [])),
    currentMark: () => list.querySelector("[aria-current]")?.getAttribute("aria-current"),
    caretAt(pos: number) {
      view.dispatch(host.state.tr.setSelection(TextSelection.create(host.state.doc, pos)));
    },
    rewrite(next: readonly Element[], caretIn?: number) {
      const tr = host.state.tr.replaceWith(
        0,
        host.state.doc.content.size,
        toDocument(next).content,
      );
      if (caretIn !== undefined) {
        tr.setSelection(TextSelection.create(tr.doc, textStart(tr.doc, caretIn)));
      }
      view.dispatch(tr);
    },
    insertText(text: string, pos: number) {
      view.dispatch(host.state.tr.insertText(text, pos));
    },
    makeHeading(index: number) {
      view.dispatch(
        host.state.tr.setNodeAttribute(elementStart(host.state.doc, index), "type", "sceneHeading"),
      );
    },
    open(next: readonly Element[]) {
      host.replaceState(stateOf(next));
      projection.rebuild(host.state.doc);
      host.remount();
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
    field,
    clearButton,
    none,
    filter(text: string) {
      field.value = text;
      field.dispatchEvent(new InputEvent("input", { bubbles: true }));
    },
    shown: () =>
      buttons().flatMap((button) =>
        (button.parentElement as HTMLElement).hidden
          ? []
          : [
              {
                number: button.querySelector(".no")?.textContent,
                heading: asWritten(button.querySelector(".hd")?.textContent),
                page: button.querySelector(".pg")?.textContent,
              },
            ],
      ),
  };
}

const asWritten = (text: string | null | undefined) =>
  text?.replaceAll("\u2060", "").replaceAll("\u00a0", " ");

const numbersShown = (rows: readonly { number: string | null | undefined }[]) =>
  rows.map((row) => Number(row.number));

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
    const { sidebar, titlePageRow, list, rows, field, none } = sidebarOver(THREE_SCENES);
    expect(sidebar.firstChild).toBe(titlePageRow);
    const head = sidebar.children[1] as HTMLElement;
    expect(head.className).toBe("scenes-head");
    expect(head.querySelector('[aria-pressed="true"]')?.textContent).toBe("Scenes");
    expect(field.isConnected).toBe(true);
    expect(none.hidden).toBe(true);
    expect(list.isConnected).toBe(true);
    expect(list.className).toBe("scenes");
    expect(field.placeholder).toBe("Filter 3 scenes");
    expect(rows()).toEqual([
      {
        number: "1",
        heading: "INT. HALL - DAY",
        page: "p. 1",
        label: "Scene 1: INT. HALL - DAY, page 1",
      },
      { number: "2", heading: "", page: "p. 2", label: "Scene 2, page 2" },
      {
        number: "3",
        heading: "EXT. PIER - NIGHT",
        page: "p. 2",
        label: "Scene 3: EXT. PIER - NIGHT, page 2",
      },
    ]);
    const row = list.querySelector("li > button") as HTMLButtonElement;
    expect(row.type).toBe("button");
    expect(row.className).toBe("scene");
    expect([...row.children].map((part) => part.className)).toEqual(["no", "hd", "pg"]);
  });

  it("keeps only the final dash and time together, including after a heading changes", async () => {
    const sidebar = sidebarOver([heading("|INT. NORTH-WEST WING - OFFICE - LATE NIGHT")]);
    expect(asWritten(sidebar.row(1).querySelector(".hd .time")?.textContent)).toBe("- LATE NIGHT");
    expect(sidebar.row(1).getAttribute("aria-label")).toBe(
      "Scene 1: INT. NORTH-WEST WING - OFFICE - LATE NIGHT, page 1",
    );
    sidebar.rewrite([heading("INT. NORTH-WEST WING")]);
    await painted();
    expect(sidebar.row(1).querySelector(".hd .time")?.textContent).toBeFalsy();
    expect(sidebar.rows()[0]?.heading).toBe("INT. NORTH-WEST WING");
  });

  it("lets a heading break before its dash and time but nowhere inside them", () => {
    const { list } = sidebarOver([
      heading("|INT. NORTH-WEST WING - LATE  NIGHT "),
      heading("EXT. PIER - PRE-DAWN/DAY"),
      heading("INT. BOAT"),
    ]);
    const parts = [...list.querySelectorAll(".hd")].map((shown) =>
      [...shown.childNodes].map((part) => part.textContent),
    );
    expect(parts).toEqual([
      ["INT. NORTH-WEST WING ", "-\u2060\u00a0LATE\u00a0NIGHT"],
      ["EXT. PIER ", "-\u2060\u00a0PRE\u2060-\u2060DAWN\u2060/\u2060DAY"],
      ["INT. BOAT", ""],
    ]);
  });

  it("shows an empty list for a script with no scene heading", () => {
    const { field, countShown, described, rows } = sidebarOver([action("La|mp.")]);
    expect(field.placeholder).toBe("Filter scenes");
    expect([countShown(), described()]).toEqual([null, ""]);
    expect(rows()).toEqual([]);
  });

  it("marks the scene holding the caret as the current location, and none before the first scene", () => {
    const sidebar = sidebarOver(THREE_SCENES);
    expect(sidebar.current()).toEqual([]);
    sidebar.caretAt(textStart(sidebar.state().doc, 4));
    expect(sidebar.current()).toEqual([2]);
    expect(sidebar.currentMark()).toBe("location");
    sidebar.caretAt(textStart(sidebar.state().doc, 1));
    expect(sidebar.current()).toEqual([1]);
    sidebar.caretAt(1);
    expect(sidebar.current()).toEqual([]);
  });

  it("shows an edit's scenes only once the edit's frame is painted", async () => {
    const sidebar = sidebarOver(THREE_SCENES);
    const before = sidebar.rows();
    sidebar.insertText("BIG ", textStart(sidebar.state().doc, 5));
    expect(sidebar.rows()).toEqual(before);
    await painted();
    expect(sidebar.rows()[2]).toEqual({
      number: "3",
      heading: "BIG EXT. PIER - NIGHT",
      page: "p. 2",
      label: "Scene 3: BIG EXT. PIER - NIGHT, page 2",
    });
  });

  it("changes only the parts of the list an edit changed, keeping each text node", async () => {
    const sidebar = sidebarOver(THREE_SCENES);
    const changes = changesIn(sidebar.sidebar);
    sidebar.insertText("BIG ", textStart(sidebar.state().doc, 5));
    await painted();
    expect(changes()).toEqual(["row 3 hd characterData", "row 3 scene aria-label"]);
  });

  it("changes nothing in the list while the caret moves and types within a scene", async () => {
    const sidebar = sidebarOver(THREE_SCENES);
    sidebar.caretAt(textStart(sidebar.state().doc, 4));
    const changes = changesIn(sidebar.sidebar);
    sidebar.caretAt(elementStart(sidebar.state().doc, 4) + 3);
    sidebar.insertText("x", elementStart(sidebar.state().doc, 4) + 3);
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
    expect(sidebar.field.placeholder).toBe("Filter 4 scenes");
    expect(sidebar.rows()).toEqual([
      {
        number: "1",
        heading: "INT. HALL - DAY",
        page: "p. 1",
        label: "Scene 1: INT. HALL - DAY, page 1",
      },
      {
        number: "2",
        heading: "INT. CELLAR - DAY",
        page: "p. 1",
        label: "Scene 2: INT. CELLAR - DAY, page 1",
      },
      {
        number: "3",
        heading: "EXT. PIER - NIGHT",
        page: "p. 1",
        label: "Scene 3: EXT. PIER - NIGHT, page 1",
      },
      {
        number: "4",
        heading: "EXT. ROAD - DAWN",
        page: "p. 1",
        label: "Scene 4: EXT. ROAD - DAWN, page 1",
      },
    ]);
    sidebar.rewrite([action("Lamp."), heading("INT. HALL - DAY")]);
    await painted();
    expect(sidebar.field.placeholder).toBe("Filter 1 scene");
    expect(sidebar.described()).toBe("1 scene");
    expect(sidebar.list.children).toHaveLength(1);
    expect(sidebar.rows().map(({ label }) => label)).toEqual(["Scene 1: INT. HALL - DAY, page 1"]);
  });

  it("moves the current mark to where the caret is once a removed scene's row has gone", async () => {
    const sidebar = sidebarOver(THREE_SCENES);
    sidebar.caretAt(textStart(sidebar.state().doc, 6));
    expect(sidebar.current()).toEqual([3]);
    sidebar.rewrite([heading("INT. HALL - DAY"), action("Lamp.")], 0);
    await painted();
    expect(sidebar.current()).toEqual([1]);
    sidebar.rewrite(THREE_SCENES);
    await painted();
    sidebar.caretAt(textStart(sidebar.state().doc, 6));
    expect(sidebar.current()).toEqual([3]);
  });

  it("goes to a clicked scene: shows the script, focuses the editor and puts the caret on its heading", () => {
    const scrolled = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const sidebar = sidebarOver(THREE_SCENES, { zoom: 2 });
    const scene = sidebar.projection.map.scenes[2];
    if (!scene) throw new Error("no third scene");
    (sidebar.row(3).querySelector(".hd") as HTMLElement).click();
    expect(sidebar.heard).toEqual(["script", "editor"]);
    expect(sidebar.state().selection.head).toBe(textStart(sidebar.state().doc, 5));
    expect(sidebar.current()).toEqual([3]);
    expect(scrolled).toHaveBeenCalledWith(
      0,
      2 * ((scene.page - 1) * PITCH_PX + scene.row * ROW_PX),
    );
  });

  it("ignores a click on the list around the rows", () => {
    const sidebar = sidebarOver(THREE_SCENES);
    const head = sidebar.state().selection.head;
    sidebar.list.click();
    expect(sidebar.heard).toEqual([]);
    expect(sidebar.state().selection.head).toBe(head);
  });

  it("keeps the caret and focus in the editor when a scene is pressed", () => {
    const sidebar = sidebarOver(THREE_SCENES);
    const press = (target: EventTarget | null) => {
      const down = new PointerEvent("pointerdown", { bubbles: true, cancelable: true });
      target?.dispatchEvent(down);
      return down.defaultPrevented;
    };
    expect(press(sidebar.row(2).querySelector(".pg"))).toBe(true);
    expect(press(sidebar.list)).toBe(false);
  });

  it("goes to a scene once per click after a new script makes the plugin's view again", () => {
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const sidebar = sidebarOver(THREE_SCENES);
    sidebar.open(THREE_SCENES);
    sidebar.row(2).click();
    expect(sidebar.heard).toEqual(["script", "editor"]);
  });

  it("lists a script opened in place of another from its first scene", () => {
    const sidebar = sidebarOver(THREE_SCENES);
    sidebar.caretAt(textStart(sidebar.state().doc, 4));
    sidebar.open(SIX_SCENES);
    expect(sidebar.field.placeholder).toBe("Filter 6 scenes");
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
    sidebar.caretAt(textStart(sidebar.state().doc, 8));
    expect(sidebar.list.scrollTop).toBe(50);
    sidebar.caretAt(textStart(sidebar.state().doc, 6));
    expect(sidebar.list.scrollTop).toBe(50);
    sidebar.caretAt(textStart(sidebar.state().doc, 2));
    expect(sidebar.list.scrollTop).toBe(20);
  });

  it("scrolls by key from a scene row, keeping the keys from the script", () => {
    const sidebar = sidebarOver(SIX_SCENES);
    Object.defineProperty(sidebar.list, "scrollHeight", { value: 600 });
    Object.defineProperty(sidebar.list, "clientHeight", { value: 300 });
    const pressed = (key: string, on: HTMLElement = sidebar.row(2)) => {
      const event = pressKey({ key }, on);
      return { top: sidebar.list.scrollTop, kept: event.defaultPrevented };
    };

    expect(pressed("PageDown")).toEqual({ top: 150, kept: true });
    expect(pressed("PageUp")).toEqual({ top: 0, kept: true });
    expect(pressed("ArrowDown")).toEqual({ top: 40, kept: true });
    expect(pressed("ArrowUp")).toEqual({ top: 0, kept: true });
    expect(pressed("End")).toEqual({ top: 600, kept: true });
    expect(pressed("Enter")).toEqual({ top: 600, kept: false });
    expect(pressed("Home")).toEqual({ top: 0, kept: true });
    expect(pressed("End", sidebar.titlePageRow)).toEqual({ top: 0, kept: false });
  });

  it("keeps the current row in view as an edit wraps the heading onto a second line", async () => {
    const sidebar = sidebarOver(SIX_SCENES);
    sidebar.measure({ rowHeight: 35, listHeight: 70 });
    const pos = textStart(sidebar.state().doc, 2);
    sidebar.caretAt(pos);
    expect(sidebar.list.scrollTop).toBe(0);
    sidebar.insertText("THE FAR END OF THE ", pos);
    Object.defineProperty(sidebar.row(2), "offsetHeight", {
      get: () => (sidebar.row(2).textContent.includes("FAR END") ? 46 : 35),
    });
    await painted();
    expect(sidebar.list.scrollTop).toBe(11);
    sidebar.list.scrollTop = 100;
    sidebar.insertText("DARK ", pos);
    await painted();
    expect(sidebar.list.scrollTop).toBe(100);
  });

  it("keeps the current scene visible when earlier headings wrap past the list edge", async () => {
    const sidebar = sidebarOver(SIX_SCENES);
    sidebar.measure({ rowHeight: 35, listHeight: 105 });
    sidebar.caretAt(textStart(sidebar.state().doc, 4));
    Object.defineProperty(sidebar.row(3).parentElement, "offsetTop", {
      get: () => (sidebar.row(1).textContent.includes("LIGHTHOUSE") ? 110 : 70),
    });
    sidebar.rewrite(
      [
        heading("INT. LIGHTHOUSE KEEPER'S ROOM 1 - DAY"),
        action("Dust."),
        heading("INT. LIGHTHOUSE KEEPER'S ROOM 2 - DAY"),
        ...SIX_SCENES.slice(3),
      ],
      4,
    );
    await painted();
    expect(sidebar.current()).toEqual([3]);
    expect(sidebar.list.scrollTop).toBe(40);
  });

  it("leaves a partly scrolled row alone when an earlier edit does not move it", async () => {
    const sidebar = sidebarOver(SIX_SCENES);
    sidebar.measure({ rowHeight: 35, listHeight: 70 });
    sidebar.caretAt(textStart(sidebar.state().doc, 2));
    sidebar.list.scrollTop = 40;
    sidebar.insertText("A", textStart(sidebar.state().doc, 0));
    await painted();
    expect(sidebar.list.scrollTop).toBe(40);
  });

  it("leaves a list the writer scrolled while the caret stays in one scene", () => {
    const sidebar = sidebarOver(SIX_SCENES);
    sidebar.measure({ rowHeight: 20, listHeight: 50 });
    sidebar.caretAt(textStart(sidebar.state().doc, 8));
    sidebar.list.scrollTop = 0;
    sidebar.caretAt(elementStart(sidebar.state().doc, 8) + 3);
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
    sidebar.caretAt(textStart(sidebar.state().doc, 8));
    expect(sidebar.list.scrollTop).toBe(0);
    sidebar.measure({ rowHeight: 20, listHeight: 50 });
    sidebar.resized();
    expect(sidebar.list.scrollTop).toBe(50);
  });
});

function revisited(): Element[] {
  const [first, ...rest] = revisitedPlaces();
  if (!first) throw new Error("no scenes to revisit");
  return [{ ...first, text: `|${first.text}` }, ...rest];
}

const KITCHEN = [1, 5, 9, 13, 21, 25, 29, 33];
const NIGHT = [5, 6, 8, 21, 22, 23, 24, 38, 39, 40];
const EMPTY_HEADINGS = [7, 17, 27, 37];

describe("dialogue in the sidebar", () => {
  function reviewing() {
    const pane = sidebarOver([...dialogueScript.elements, action("|")]);
    const find = (selector: string) => pane.sidebar.querySelector(selector) as HTMLButtonElement;
    const speakers = () => [...pane.sidebar.querySelectorAll<HTMLButtonElement>(".speaker")];
    const speeches = () =>
      [...pane.sidebar.querySelectorAll(".speech-text")].map((row) => row.textContent);
    return { ...pane, speakers, speeches, find };
  }

  it("opens a speaker by pointer, returns to that speaker and keeps the scene filter separate", () => {
    const pane = reviewing();
    pane.filter("tower");
    pane.find(".show-dialogue").click();
    expect(pane.speakers()[1]?.textContent).toBe("MARA3");
    expect(pane.speakers()[1]?.getAttribute("aria-label")).toBe("MARA, 3 speeches");
    pane.speakers()[1]?.click();
    expect(pane.speeches()[0]).toBe("MARA\n(into the mic)\nOne, two.\n(closer)\nIs that me?");
    expect(pane.find(".speech").textContent).toContain("dual with JONAH");
    expect(pane.find(".speech-place").textContent).toBe("Scene 1p. 1");
    expect(pane.speeches()[2]).toContain("The one over our house.");
    pane.find(".back-to-speakers").click();
    expect(document.activeElement).toBe(pane.speakers()[1]);
    expect(pressEscape().defaultPrevented).toBe(false);
    pane.find(".show-scenes").click();
    expect(pane.field.value).toBe("tower");
    expect(pane.shown().map((row) => row.number)).toEqual(["2"]);
  });

  it("keeps context within the scene, outside a dual pair, and on for the next speaker", () => {
    const pane = reviewing();
    pane.find(".show-dialogue").click();
    pane.speakers()[1]?.click();
    const context = () =>
      [...pane.sidebar.querySelectorAll(".speech")].map((row) =>
        [...row.querySelectorAll(".speech-near, .speech-partner")].map((part) => part.textContent),
      );
    expect(context()).toEqual([[], [], []]);
    pane.find(".speech-context").click();
    const reply =
      "INÉS O’NEIL (CONT’D)\nNo, listen to the space between the words. That's where you can hear it.";
    expect(context()[0]).toEqual(["That's you.", reply]);
    pane.find(".back-to-speakers").click();
    pane.speakers()[2]?.click();
    expect(context()).toEqual([["(into the mic)\nOne, two.\n(closer)\nIs that me?", reply]]);
    pane.find(".back-to-speakers").click();
    pane.speakers()[0]?.click();
    expect(context()).toEqual([
      [],
      ["JONAH\nThat's you.", "Jonah lifts the needle."],
      ["MARA'S VOICE\nOne, two."],
      ["MARA\nWhich bell?", "MARA\nThe one over our house."],
    ]);
    pane.find(".speech-context").click();
    expect(context()).toEqual([[], [], [], []]);
  });

  it("starts another speaker at their first speech after a speech was chosen", () => {
    const pane = reviewing();
    const striped = () =>
      pane.sidebar.querySelector(".speech[aria-current] .speech-text")?.textContent;
    pane.find(".show-dialogue").click();
    pane.speakers()[1]?.click();
    pane.sidebar.querySelectorAll<HTMLButtonElement>(".speech")[2]?.click();
    expect(striped()).toBe(pane.speeches()[2]);
    pane.find(".back-to-speakers").click();
    pane.speakers()[0]?.click();
    expect(striped()).toBe(pane.speeches()[0]);
  });

  it("leaves a list the writer scrolled away from the stripe through edits, and follows a stripe in view", async () => {
    const pane = reviewing();
    const ROW = 40;
    const rows = () => [...pane.sidebar.querySelectorAll<HTMLElement>(".dialogue-list .speech")];
    vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return Math.max(rows().indexOf(this), 0) * ROW;
    });
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return rows().includes(this) ? ROW : 0;
    });
    pane.find(".show-dialogue").click();
    pane.speakers()[0]?.click();
    const list = pane.sidebar.querySelector(".dialogue-list") as HTMLElement;
    Object.defineProperty(list, "clientHeight", { value: 60, configurable: true });
    list.scrollTop = 100;
    pane.insertText("Hush. ", textStart(pane.state().doc, 1));
    await painted();
    expect(pane.speeches()[0]).toContain("Hush.");
    expect(list.scrollTop).toBe(100);
    list.scrollTop = 0;
    pane.view.dispatch(
      pane.state().tr.insert(0, toDocument([cue("INÉS O'NEIL"), dialogue("Before.")]).content),
    );
    await painted();
    expect(rows()[1]?.getAttribute("aria-current")).toBe("location");
    expect(list.scrollTop).toBe(2 * ROW - 60);
  });

  it("keeps the speech and its old row attached to a moved scene before and after redraw", async () => {
    const pane = reviewing();
    pane.open([
      heading("|A"),
      cue("ANA"),
      dialogue("First."),
      heading("B"),
      cue("ANA"),
      dialogue("Last."),
    ]);
    pane.find(".show-dialogue").click();
    pane.find(".speaker").click();
    const old = pane.find(".speech");
    moveScene(pane.projection, 0, 2)(pane.state(), pane.view.dispatch);
    old.click();
    expect(pane.state().selection.head).toBe(textStart(pane.state().doc, 4));
    await painted();
    expect(pane.find(".speech[aria-current]").textContent).toContain("First.");
  });

  it("identifies an unnamed dual partner on either side without listing another speaker", () => {
    const pane = reviewing();
    pane.open([
      cue("|MARA"),
      dialogue("One."),
      cue(" (O.S.)", { dual: true }),
      dialogue("Two."),
      cue(""),
      dialogue("Three."),
      cue("MARA", { dual: true }),
      dialogue("Four."),
    ]);
    pane.find(".show-dialogue").click();
    expect(pane.speakers().map((row) => row.textContent)).toEqual(["MARA2"]);
    pane.find(".speaker").click();
    pane.find(".speech-context").click();
    const parts = (selector: string) =>
      [...pane.sidebar.querySelectorAll(selector)].map((row) => row.textContent);
    expect(parts(".speech-dual")).toEqual([
      "dual with unnamed speaker",
      "dual with unnamed speaker",
    ]);
    expect(parts(".speech-partner")).toEqual(["Two.", "Three."]);
  });

  it("refreshes after paint and follows the same speaker through drafts without old rows", async () => {
    const pane = reviewing();
    pane.find(".show-dialogue").click();
    pane.speakers()[0]?.click();
    expect(pane.find(".speech-place").textContent).toBe("p. 1");
    expect(pane.speeches()[0]).toBe(
      "INÉS O'NEIL (V.O.)\nThe first thing we recorded was the silence.",
    );
    pane.insertText("Hush. ", textStart(pane.state().doc, 1));
    expect(pane.speeches()[0]).not.toContain("Hush.");
    await painted();
    expect(pane.speeches()[0]).toContain("Hush. The first");
    pane.rewrite([cue("INÉS O'NEIL"), dialogue("Wait.")]);
    pane.open([action("|Silence.")]);
    await painted();
    expect(pane.speeches()).toEqual([]);
    expect(pane.sidebar.textContent).toContain("No dialogue in this draft");
    pane.open([cue("|MARA"), dialogue("Hello.")]);
    expect(pane.speeches()).toEqual([]);
    expect(pane.sidebar.textContent).not.toContain("Hello.");
    pane.open([cue("|inés o'neil"), dialogue("Only here.")]);
    expect(pane.speeches()).toEqual(["INÉS O'NEIL\nOnly here."]);
    pressEscape();
    expect(pane.speakers().map((row) => row.textContent)).toEqual(["INÉS O'NEIL1"]);
  });
});

describe("finding a speaker's speech in the current scene (brief, Dialogue review)", () => {
  function locating(elements: readonly Element[], speaker = "ELIN") {
    const pane = sidebarOver(elements);
    const find = (selector: string) => pane.sidebar.querySelector(selector) as HTMLButtonElement;
    const speeches = () => [...pane.sidebar.querySelectorAll<HTMLButtonElement>(".speech")];
    const text = (row: unknown) =>
      row instanceof HTMLElement ? row.querySelector(".speech-text")?.textContent : undefined;
    const nearest = () =>
      [...pane.sidebar.querySelectorAll<HTMLButtonElement>(".nearest-speech")].map((go) => [
        go.textContent,
        go.getAttribute("aria-label"),
      ]);
    const choose = (name: string) => {
      const row = [...pane.sidebar.querySelectorAll<HTMLButtonElement>(".speaker")].find(
        (each) => each.firstChild?.textContent === name,
      );
      row?.click();
    };
    find(".show-dialogue").click();
    choose(speaker);
    return {
      ...pane,
      find,
      speeches,
      choose,
      nearest,
      locate: () => pressOnAButton(find(".locate-speech"), "Enter"),
      striped: () => text(pane.sidebar.querySelector(".speech[aria-current]")),
      focused: () => text(document.activeElement),
      said: () => find(".speech-absent").textContent,
      caretIn(index: number) {
        pane.caretAt(textStart(pane.state().doc, index));
      },
    };
  }

  const MID_SCRIPT = [
    heading("INT. ONE"),
    cue("ELIN"),
    dialogue("One."),
    heading("INT. TWO"),
    cue("JONAH"),
    dialogue("Two."),
    heading("INT. THREE"),
    action("|Rain."),
    cue("ELIN (V.O.)"),
    dialogue("Three."),
    cue("ELIN"),
    dialogue("Again."),
  ];

  it("starts at the first speech, then moves only the review to the caret's scene until a speech is chosen", () => {
    const ROW = 40;
    const pane = sidebarOver(MID_SCRIPT);
    pane.filter("three");
    const rows = () => [...pane.sidebar.querySelectorAll<HTMLElement>(".dialogue-list .speech")];
    vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return Math.max(rows().indexOf(this), 0) * ROW;
    });
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return rows().includes(this) ? ROW : 0;
    });
    const button = (selector: string) => pane.sidebar.querySelector(selector) as HTMLButtonElement;
    button(".show-dialogue").click();
    (pane.sidebar.querySelector(".speaker") as HTMLButtonElement).click();
    const list = pane.sidebar.querySelector(".dialogue-list") as HTMLElement;
    Object.defineProperty(list, "clientHeight", { value: 60, configurable: true });
    const striped = () =>
      pane.sidebar.querySelector(".speech[aria-current] .speech-text")?.textContent;
    expect(striped()).toBe("ELIN\nOne.");
    expect(list.scrollTop).toBe(0);
    button(".speech-context").click();
    const caret = pane.state().selection.head;
    const locate = button(".locate-speech");
    expect([locate.title, locate.getAttribute("aria-label")]).toEqual([
      "Current scene",
      "Current scene",
    ]);
    Object.defineProperty(list, "clientHeight", { value: 100, configurable: true });
    locate.click();
    expect(striped()).toBe("ELIN (V.O.)\nThree.");
    expect(list.scrollTop).toBe(0);
    Object.defineProperty(list, "clientHeight", { value: 60, configurable: true });
    locate.click();
    expect(striped()).toBe("ELIN (V.O.)\nThree.");
    expect(document.activeElement).toBe(rows()[1]);
    expect(list.scrollTop).toBe(ROW);
    expect(pane.state().selection.head).toBe(caret);
    expect(pane.heard).toEqual([]);
    expect(button(".speech-context").getAttribute("aria-pressed")).toBe("true");
    expect(rows()[1]?.querySelector(".speech-near")?.textContent).toBe("Rain.");
    expect(button(".speech-absent").textContent).toBe("");
    (document.activeElement as HTMLButtonElement).click();
    expect(pane.state().selection.head).toBe(textStart(pane.state().doc, 8));
    expect(pane.heard).toEqual(["script", "editor"]);
    button(".show-scenes").click();
    expect(pane.field.value).toBe("three");
    expect(pane.shown().map((row) => row.number)).toEqual(["3"]);
  });

  it("finds a speech before the first heading, or offers the next one", () => {
    const pane = locating([
      cue("ELIN"),
      dialogue("Before."),
      action("|Dusk."),
      heading("INT. ONE"),
      cue("JONAH"),
      dialogue("One."),
    ]);
    pane.locate();
    expect(pane.striped()).toBe("ELIN\nBefore.");
    expect(pane.focused()).toBe("ELIN\nBefore.");
    pane.find(".back-to-speakers").click();
    pane.choose("JONAH");
    pane.locate();
    expect(pane.said()).toBe("JONAH doesn’t speak before the first scene.");
    expect(pane.nearest()).toEqual([["Scene 1", "Next speech: scene 1, page 1"]]);
    expect(document.activeElement).toBe(pane.find(".locate-speech"));
  });

  it("finds the first speech in a script without headings", () => {
    const pane = locating([
      action("Dusk."),
      cue("ELIN"),
      dialogue("First."),
      action("|Rain."),
      cue("ELIN"),
      dialogue("Second."),
    ]);
    pane.speeches()[1]?.click();
    pane.caretIn(3);
    pane.locate();
    expect(pane.striped()).toBe("ELIN\nFirst.");
  });

  it("says when the speaker misses the scene and offers the nearest speech on either side that exists", () => {
    const pane = locating([
      cue("ELIN"),
      dialogue("Before."),
      heading("INT. ONE"),
      cue("JONAH"),
      dialogue("One."),
      heading("INT. TWO"),
      cue("ELIN"),
      dialogue("Two."),
      heading("INT. THREE"),
      action("|Rain."),
      heading("INT. FOUR"),
      action("Wind."),
      cue("ELIN"),
      dialogue("Four."),
      heading("INT. FIVE"),
      action("Fog."),
    ]);
    const caret = pane.state().selection.head;
    pane.locate();
    expect(pane.said()).toBe("ELIN doesn’t speak in scene 3.");
    expect(pane.find(".speech-absent").getAttribute("role")).toBe("status");
    expect(pane.nearest()).toEqual([
      ["Scene 2", "Previous speech: scene 2, page 1"],
      ["Scene 4", "Next speech: scene 4, page 1"],
    ]);
    expect(pane.striped()).toBe("ELIN\nBefore.");
    expect(document.activeElement).toBe(pane.find(".locate-speech"));
    (pane.sidebar.querySelectorAll(".nearest-speech")[1] as HTMLButtonElement).click();
    expect(pane.striped()).toBe("ELIN\nFour.");
    expect(pane.focused()).toBe("ELIN\nFour.");
    (pane.sidebar.querySelector(".nearest-speech") as HTMLButtonElement).click();
    expect(pane.focused()).toBe("ELIN\nTwo.");
    expect(pane.state().selection.head).toBe(caret);
    expect(pane.heard).toEqual([]);
    pane.caretIn(15);
    pane.locate();
    expect(pane.said()).toBe("ELIN doesn’t speak in scene 5.");
    expect(pane.nearest()).toEqual([["Scene 4", "Previous speech: scene 4, page 1"]]);
    pane.caretIn(4);
    pane.locate();
    expect(pane.nearest()).toEqual([
      ["Before scene 1", "Previous speech: before scene 1, page 1"],
      ["Scene 2", "Next speech: scene 2, page 1"],
    ]);
    pane.find(".back-to-speakers").click();
    expect(pane.said()).toBe("");
    expect(pane.nearest()).toEqual([]);
    pane.choose("JONAH");
    pane.caretIn(9);
    pane.locate();
    expect(pane.nearest()).toEqual([["Scene 1", "Previous speech: scene 1, page 1"]]);
    pane.find(".show-scenes").click();
    pane.find(".show-dialogue").click();
    expect(pane.striped()).toBe("JONAH\nOne.");
    expect([pane.said(), pane.nearest()]).toEqual(["", []]);
  });

  it("finds either side of a dual pair and a speech continued onto the next page", () => {
    const pane = locating([
      heading("INT. ONE"),
      cue("JONAH"),
      dialogue("|Now."),
      cue("ELIN", { dual: true }),
      dialogue("Now?"),
      heading("INT. TWO"),
      action("Rain."),
      cue("ELIN"),
      dialogue("Rain on the roof, and on the road. ".repeat(80)),
      action("Later."),
      cue("ELIN (CONT’D)"),
      dialogue("Still raining."),
    ]);
    pane.locate();
    expect(pane.striped()).toBe("ELIN\nNow?");
    const continued = pane.state().doc.child(8).textContent.length;
    pane.caretAt(textStart(pane.state().doc, 8) + continued);
    expect(pane.projection.pageAt(pane.state().selection.head)).toBeGreaterThan(
      pane.projection.map.pageAt(7, 0),
    );
    pane.locate();
    expect(pane.striped()).toContain("Rain on the roof");
    pane.find(".back-to-speakers").click();
    pane.choose("JONAH");
    pane.caretIn(4);
    pane.locate();
    expect(pane.striped()).toBe("JONAH\nNow.");
  });

  it("keeps the located speech and numbers scenes afresh through a move, its Undo and an edit", async () => {
    const pane = locating([
      heading("INT. A"),
      cue("ELIN"),
      dialogue("In A."),
      heading("INT. B"),
      action("|Quiet."),
      heading("INT. C"),
      cue("ELIN"),
      dialogue("In C."),
    ]);
    pane.locate();
    expect(pane.said()).toBe("ELIN doesn’t speak in scene 2.");
    expect(pane.nearest().map(([label]) => label)).toEqual(["Scene 1", "Scene 3"]);
    const stale = pane.sidebar.querySelectorAll<HTMLButtonElement>(".nearest-speech")[1];
    stale?.focus();
    moveScene(pane.projection, 2, 0)(pane.state(), pane.view.dispatch);
    stale?.click();
    expect(pane.striped()).toBe("ELIN\nIn A.");
    expect(document.activeElement).toBe(stale);
    await painted();
    expect([pane.said(), pane.nearest()]).toEqual(["", []]);
    expect(document.activeElement).toBe(pane.find(".locate-speech"));
    pane.caretIn(4 + 3);
    pane.locate();
    expect(pane.said()).toBe("ELIN doesn’t speak in scene 3.");
    expect(pane.nearest().map(([label]) => label)).toEqual(["Scene 2"]);
    pane.caretIn(1);
    pane.locate();
    expect(pane.striped()).toBe("ELIN\nIn C.");
    expect(pane.speeches()[0]?.getAttribute("aria-current")).toBe("location");
    undo(pane.state(), pane.view.dispatch);
    await painted();
    expect(pane.striped()).toBe("ELIN\nIn C.");
    expect(pane.speeches()[1]?.getAttribute("aria-current")).toBe("location");
    pane.caretIn(4);
    pane.locate();
    expect(pane.nearest().map(([label]) => label)).toEqual(["Scene 1", "Scene 3"]);
    pane.insertText("Very ", textStart(pane.state().doc, 4));
    await painted();
    expect([pane.said(), pane.nearest()]).toEqual(["", []]);
  });

  it("hides Current scene while the speaker has no speeches in the draft on screen", async () => {
    const pane = locating(MID_SCRIPT);
    pane.locate();
    expect(pane.striped()).toBe("ELIN (V.O.)\nThree.");
    pane.find(".locate-speech").focus();
    pane.open([heading("INT. ELSEWHERE"), cue("|JONAH"), dialogue("Alone.")]);
    await painted();
    expect(pane.find(".locate-speech").hidden).toBe(true);
    expect(document.activeElement).toBe(pane.find(".back-to-speakers"));
    expect(pane.speeches()).toEqual([]);
    expect(pane.sidebar.textContent).toContain("No speeches for this speaker");
    pane.open(MID_SCRIPT);
    await painted();
    expect(pane.find(".locate-speech").hidden).toBe(false);
    expect(pane.striped()).toBe("ELIN\nOne.");
  });
});

describe("filtering the scene sidebar", () => {
  const numbers = (rows: readonly { number: string | null | undefined }[]) =>
    rows.map((row) => Number(row.number));

  it("names the field and leaves it empty, every row shown and the clear button hidden", () => {
    const { field, clearButton, shown, countShown, described } = sidebarOver(revisited());
    expect(field.getAttribute("aria-label")).toBe("Filter scenes");
    expect(field.placeholder).toBe(`Filter ${REVISITED_SCENES} scenes`);
    expect(field.value).toBe("");
    expect(clearButton.hidden).toBe(true);
    expect(clearButton.getAttribute("aria-label")).toBe("Clear the filter");
    expect(clearButton.tabIndex).toBe(-1);
    expect(shown()).toHaveLength(REVISITED_SCENES);
    expect(countShown()).toBeNull();
    expect(described()).toBe(`${REVISITED_SCENES} scenes`);
  });

  it("shows only the scenes at a place, with their own numbers and pages", () => {
    const sidebar = sidebarOver(revisited());
    const every = sidebar.shown();
    expect(new Set(every.map(({ page }) => page)).size).toBeGreaterThan(5);
    sidebar.filter("kitchen");
    expect(sidebar.shown()).toEqual(KITCHEN.map((number) => every[number - 1]));
    expect(sidebar.countShown()).toBe(`${KITCHEN.length} of ${REVISITED_SCENES}`);
    expect(sidebar.described()).toBe(`${KITCHEN.length} of ${REVISITED_SCENES}`);
    expect(sidebar.field.getAttribute("aria-label")).toBe("Filter scenes");
    expect(sidebar.clearButton.hidden).toBe(false);
  });

  it("shows only the scenes at a time of day, wherever they are", () => {
    const sidebar = sidebarOver(revisited());
    const every = sidebar.shown();
    sidebar.filter("NIGHT");
    expect(sidebar.shown()).toEqual(NIGHT.map((number) => every[number - 1]));
    sidebar.filter("night kitchen");
    expect(numbers(sidebar.shown())).toEqual([5, 21]);
  });

  it("shows empty headings only once the filter is cleared", () => {
    const sidebar = sidebarOver(revisited());
    const empties = () =>
      numbers(sidebar.shown().filter(({ heading: shown }) => shown === "")).filter(Boolean);
    expect(empties()).toEqual(EMPTY_HEADINGS);
    sidebar.filter("-");
    expect(empties()).toEqual([]);
    expect(sidebar.shown()).toHaveLength(REVISITED_SCENES - EMPTY_HEADINGS.length);
    sidebar.filter(" ");
    expect(empties()).toEqual(EMPTY_HEADINGS);
    expect(sidebar.countShown()).toBeNull();
  });

  it("clears a field holding only spaces as it clears a filter", () => {
    const sidebar = sidebarOver(revisited());
    sidebar.field.focus();
    sidebar.filter("  ");
    expect(sidebar.clearButton.hidden).toBe(false);
    expect(pressEscape(sidebar.field).defaultPrevented).toBe(true);
    expect(sidebar.field.value).toBe("");
    expect(sidebar.clearButton.hidden).toBe(true);
    expect(pressEscape(sidebar.field).defaultPrevented).toBe(false);
  });

  it("says when no scene matches, and stops saying so once one does", () => {
    const sidebar = sidebarOver(revisited());
    sidebar.filter("attic");
    expect(sidebar.shown()).toEqual([]);
    expect(sidebar.none.hidden).toBe(false);
    expect(sidebar.none.textContent).toBe("No matching scenes");
    expect(sidebar.countShown()).toBe(`0 of ${REVISITED_SCENES}`);
    sidebar.filter("lamp");
    expect(sidebar.none.hidden).toBe(true);
    sidebar.filter("");
    expect(sidebar.none.hidden).toBe(true);
    expect(sidebar.countShown()).toBeNull();
    expect(sidebar.shown()).toHaveLength(REVISITED_SCENES);
  });

  it("focuses the field when its count is pressed", () => {
    const sidebar = sidebarOver(revisited());
    sidebar.filter("kitchen");
    const down = new PointerEvent("pointerdown", { bubbles: true, cancelable: true });
    sidebar.count.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(sidebar.field);
    expect(sidebar.field.value).toBe("kitchen");
  });

  it("keeps room for the widest count the list can show, whatever the query", async () => {
    const sidebar = sidebarOver(revisited());
    const widest = () => sidebar.count.dataset.widest;
    const every = `${REVISITED_SCENES} of ${REVISITED_SCENES}`;
    expect(widest()).toBe(every);
    sidebar.filter("kitchen");
    expect(widest()).toBe(every);
    sidebar.filter("attic");
    expect(widest()).toBe(every);
    sidebar.filter("");
    expect(widest()).toBe(every);
    sidebar.rewrite(THREE_SCENES);
    await painted();
    expect(widest()).toBe("3 of 3");
  });

  it("clears with the clear button, keeping focus where it was", () => {
    const sidebar = sidebarOver(revisited());
    sidebar.filter("kitchen");
    const down = new PointerEvent("pointerdown", { bubbles: true, cancelable: true });
    sidebar.clearButton.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    sidebar.clearButton.click();
    expect(sidebar.field.value).toBe("");
    expect(sidebar.shown()).toHaveLength(REVISITED_SCENES);
    expect(sidebar.clearButton.hidden).toBe(true);
  });

  it("undoes and redoes a clear and a no-match query without moving the script caret", () => {
    const sidebar = sidebarOver(THREE_SCENES);
    const before = sidebar.state();
    sidebar.field.focus();
    sidebar.filter("pier");
    sidebar.filter("pierx");
    sidebar.clearButton.click();
    pressKey({ key: "z", ctrlKey: true });
    expect(sidebar.field.value).toBe("pierx");
    expect(sidebar.countShown()).toBe("0 of 3");
    expect(sidebar.none.hidden).toBe(false);
    pressKey({ key: "z", ctrlKey: true });
    expect(numbers(sidebar.shown())).toEqual([3]);
    expect(sidebar.countShown()).toBe("1 of 3");
    expect(sidebar.none.hidden).toBe(true);
    pressKey({ key: "y", ctrlKey: true });
    expect(sidebar.shown()).toEqual([]);
    pressKey({ key: "y", ctrlKey: true });
    expect(sidebar.countShown()).toBeNull();
    expect(numbers(sidebar.shown())).toEqual([1, 2, 3]);
    expect(sidebar.state()).toBe(before);
  });

  it("goes to a filtered scene as a row does, and keeps the filter", () => {
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const sidebar = sidebarOver(revisited());
    sidebar.filter("kitchen");
    sidebar.row(21).click();
    expect(sidebar.heard).toEqual(["script", "editor"]);
    expect(sidebar.state().selection.head).toBe(textStart(sidebar.state().doc, 40));
    expect(sidebar.current()).toEqual([21]);
    expect(numbers(sidebar.shown())).toEqual(KITCHEN);
  });

  it("leaves the caret and the draft alone while filtering, finding nothing and clearing", () => {
    const sidebar = sidebarOver(revisited());
    sidebar.caretAt(textStart(sidebar.state().doc, 10) + 3);
    const before = sidebar.state();
    sidebar.field.focus();
    sidebar.filter("kitchen");
    sidebar.filter("attic");
    expect(pressEscape(sidebar.field).defaultPrevented).toBe(true);
    sidebar.filter("lamp");
    sidebar.clearButton.click();
    expect(sidebar.state()).toBe(before);
    expect(sidebar.heard).toEqual([]);
  });

  it("clears with Escape in the field or on a row, then leaves Escape to the window", () => {
    const sidebar = sidebarOver(revisited());
    sidebar.field.focus();
    sidebar.filter("kitchen");
    expect(pressEscape(sidebar.field).defaultPrevented).toBe(true);
    expect(sidebar.field.value).toBe("");
    expect(sidebar.shown()).toHaveLength(REVISITED_SCENES);
    expect(document.activeElement).toBe(sidebar.field);
    expect(pressEscape(sidebar.field).defaultPrevented).toBe(false);

    sidebar.filter("kitchen");
    sidebar.row(9).focus();
    expect(pressEscape(sidebar.row(9)).defaultPrevented).toBe(true);
    expect(sidebar.field.value).toBe("");
    expect(document.activeElement).toBe(sidebar.row(9));
  });

  it("keeps a filter through Escape pressed outside the sidebar", () => {
    const sidebar = sidebarOver(revisited());
    sidebar.filter("kitchen");
    const outside = document.createElement("button");
    document.body.append(outside);
    outside.focus();
    expect(pressEscape(outside).defaultPrevented).toBe(false);
    expect(sidebar.field.value).toBe("kitchen");
  });

  it("clears before a later Escape taker, such as the scene overlay, once the sidebar has focus", () => {
    const sidebar = sidebarOver(revisited());
    sidebar.filter("kitchen");
    const overlay: string[] = [];
    const dismiss = () => overlay.push("dismissed") > 0;
    takeEscape(dismiss);
    try {
      sidebar.row(1).focus();
      pressEscape(sidebar.row(1));
      expect([sidebar.field.value, overlay]).toEqual(["", []]);
      pressEscape(sidebar.row(1));
      expect(overlay).toEqual(["dismissed"]);
    } finally {
      releaseEscape(dismiss);
    }
  });

  it("stops following the caret while filtering, and follows it again once cleared", () => {
    const sidebar = sidebarOver(revisited());
    sidebar.measure({ rowHeight: 20, listHeight: 50 });
    sidebar.filter("kitchen");
    sidebar.list.scrollTop = 0;
    sidebar.caretAt(textStart(sidebar.state().doc, 2 * 28));
    expect(sidebar.current()).toEqual([29]);
    expect(sidebar.list.scrollTop).toBe(0);
    sidebar.resized();
    expect(sidebar.list.scrollTop).toBe(0);
    sidebar.filter("");
    expect(sidebar.list.scrollTop).toBe(29 * 20 - 50);
  });

  it("starts the filtered list at its top", () => {
    const sidebar = sidebarOver(revisited());
    sidebar.list.scrollTop = 300;
    sidebar.filter("salt");
    expect(sidebar.list.scrollTop).toBe(0);
  });

  it("keeps the row Escape was pressed on in view as every row returns", () => {
    const sidebar = sidebarOver(revisited());
    sidebar.measure({ rowHeight: 20, listHeight: 50 });
    sidebar.filter("kitchen");
    sidebar.row(33).focus();
    pressEscape(sidebar.row(33));
    expect(sidebar.list.scrollTop).toBe(33 * 20 - 50);
  });

  it("filters headings an edit changes once the edit is painted", async () => {
    const sidebar = sidebarOver(revisited());
    sidebar.filter("kitchen");
    const edited = revisitedPlaces();
    edited[0] = heading("INT. ATTIC - DAY");
    edited[2] = heading("INT. KITCHEN - LATER");
    sidebar.rewrite(edited);
    await painted();
    expect(numbers(sidebar.shown())).toEqual([2, ...KITCHEN.slice(1)]);
    expect(sidebar.countShown()).toBe(`${KITCHEN.length} of ${REVISITED_SCENES}`);
  });

  it("keeps the filter for the next script opened in this window", () => {
    const sidebar = sidebarOver(revisited());
    sidebar.filter("pier");
    expect(sidebar.none.hidden).toBe(false);
    sidebar.open(THREE_SCENES);
    expect(sidebar.field.value).toBe("pier");
    expect(numbers(sidebar.shown())).toEqual([3]);
    expect(sidebar.countShown()).toBe("1 of 3");
    expect(sidebar.none.hidden).toBe(true);
  });

  it("changes nothing in the filtered list while the caret moves and types within a scene", async () => {
    const sidebar = sidebarOver(revisited());
    sidebar.filter("kitchen");
    sidebar.caretAt(textStart(sidebar.state().doc, 1));
    const changes = changesIn(sidebar.sidebar);
    sidebar.insertText("x", textStart(sidebar.state().doc, 1) + 3);
    await painted();
    expect(changes()).toEqual([]);
  });
});

const ALT_UP: KeyboardEventInit = { key: "ArrowUp", code: "ArrowUp", keyCode: 38, altKey: true };
const ALT_DOWN: KeyboardEventInit = {
  key: "ArrowDown",
  code: "ArrowDown",
  keyCode: 40,
  altKey: true,
};

describe("previewing a scene (brief, Scene sidebar)", () => {
  const rects = new Map<HTMLElement, Partial<DOMRect>>();
  let previewHeight = 0;

  beforeEach(() => {
    vi.useFakeTimers();
    rects.clear();
    previewHeight = 0;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      const height = this.className === "scene-preview" ? previewHeight : 0;
      return { ...new DOMRect(), top: 0, bottom: 0, left: 0, right: 0, height, ...rects.get(this) };
    });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const TERMINALS = [
    action("|Before any scene."),
    heading("INT. FERRY TERMINAL - NIGHT"),
    action("Elin counts the last coins."),
    cue("ELIN"),
    dialogue("One short."),
    heading("EXT. QUAY - DAY"),
    heading("INT. FERRY TERMINAL - NIGHT", { pageBreakBefore: true }),
    action("The shutters are down."),
    cue("JONAH"),
    dialogue("Closed."),
    cue("ELIN (O.S.)"),
    dialogue("Since when?"),
    heading(""),
    cue("JONAH"),
    dialogue("Since the storm."),
  ];
  const FIRST_TERMINAL = [
    "Scene 1 / p. 1",
    "INT. FERRY TERMINAL - NIGHT",
    "Elin counts the last coins.",
    "ELIN",
  ];
  const SECOND_TERMINAL = [
    "Scene 3 / p. 2",
    "INT. FERRY TERMINAL - NIGHT",
    "The shutters are down.",
    "JONAH, ELIN",
  ];

  const preview = () => {
    const dom = document.querySelector(".scene-preview");
    if (!dom) return null;
    return Array.from(dom.querySelectorAll("p"), (line) =>
      line.childElementCount > 0
        ? Array.from(line.children, (part) => part.textContent).join(" / ")
        : line.textContent,
    );
  };
  let pointerX = 0;
  const pointer = (type: string, target: HTMLElement, init: PointerEventInit = {}) => {
    const screenX = type === "pointermove" ? ++pointerX : pointerX;
    target.dispatchEvent(
      new PointerEvent(type, { bubbles: type !== "pointerleave", screenX, ...init }),
    );
  };
  const pointAt = (row: HTMLButtonElement) =>
    pointer("pointermove", row.querySelector<HTMLElement>(".hd") ?? row);
  const reportWhereThePointerWas = (row: HTMLButtonElement) =>
    pointer("pointermove", row, { screenX: pointerX });
  const restOn = (row: HTMLButtonElement) => {
    pointAt(row);
    vi.advanceTimersByTime(HOVER_MS);
  };
  const FRAME_MS = 20;
  const tabTo = (target: HTMLElement) => {
    pressKey(TAB);
    target.focus();
    vi.advanceTimersByTime(FRAME_MS);
  };
  const rect = (dom: HTMLElement, at: Partial<DOMRect>) => rects.set(dom, at);

  it("shows nothing until the pointer has rested on a row, then that scene's own details", () => {
    const sidebar = sidebarOver(TERMINALS);
    sidebar.filter("terminal");
    expect(numbersShown(sidebar.shown())).toEqual([1, 3]);
    pointAt(sidebar.row(1));
    vi.advanceTimersByTime(HOVER_MS - 1);
    expect(preview()).toBeNull();
    pointAt(sidebar.row(1));
    vi.advanceTimersByTime(1);
    expect(preview()).toEqual(FIRST_TERMINAL);
    restOn(sidebar.row(3));
    expect(preview()).toEqual(SECOND_TERMINAL);
    expect(document.querySelectorAll(".scene-preview")).toHaveLength(1);
    expect(sidebar.buttons().map((button) => button.title)).toEqual(["", "", "", ""]);
  });

  it("shows a row focused by key at once, described by its Action and speakers, and not one focused by pointer", () => {
    const sidebar = sidebarOver(TERMINALS);
    sidebar.filter("terminal");
    tabTo(sidebar.row(1));
    expect(preview()).toEqual(FIRST_TERMINAL);
    const described = sidebar.row(1).getAttribute("aria-describedby") as string;
    expect(document.getElementById(described)?.textContent).toBe("Elin counts the last coins.ELIN");
    expect(document.querySelector(".scene-preview")?.getAttribute("role")).toBe("tooltip");
    tabTo(sidebar.row(3));
    expect(preview()).toEqual(SECOND_TERMINAL);
    expect(sidebar.row(1).hasAttribute("aria-describedby")).toBe(false);
    expect(document.activeElement).toBe(sidebar.row(3));
    tabTo(sidebar.titlePageRow);
    expect(preview()).toBeNull();
    expect(sidebar.row(3).hasAttribute("aria-describedby")).toBe(false);

    pointer("pointerdown", sidebar.field);
    sidebar.row(1).focus();
    vi.advanceTimersByTime(HOVER_MS);
    expect(preview()).toBeNull();
  });

  it("shows a row reached by Tab, Shift+Tab or F6, not one focus returns to after another key", () => {
    const sidebar = sidebarOver(TERMINALS);
    const focusAfter = (key: KeyboardEventInit, row: HTMLButtonElement) => {
      sidebar.titlePageRow.focus();
      pressKey(key);
      row.focus();
      vi.advanceTimersByTime(FRAME_MS);
      return preview();
    };
    expect(focusAfter(SHIFT_TAB_AS_WEBKITGTK_REPORTS_IT, sidebar.row(1))).toEqual(FIRST_TERMINAL);
    expect(focusAfter({ key: "F6" }, sidebar.row(3))).toEqual(SECOND_TERMINAL);
    expect(focusAfter({ key: "F6", shiftKey: true }, sidebar.row(1))).toEqual(FIRST_TERMINAL);
    expect(focusAfter({ key: "Escape" }, sidebar.row(3))).toBeNull();
    expect(focusAfter({ key: "Enter" }, sidebar.row(3))).toBeNull();
  });

  it("goes when the pane is resized or hidden under a focused row", () => {
    const sidebar = sidebarOver(TERMINALS);
    tabTo(sidebar.row(1));
    expect(preview()).toEqual(FIRST_TERMINAL);
    sidebar.resized();
    expect(preview()).toBeNull();
    restOn(sidebar.row(3));
    window.dispatchEvent(new Event("blur"));
    expect(preview()).toBeNull();
  });

  it("leaves out what a scene lacks and names a blank heading", () => {
    const sidebar = sidebarOver(TERMINALS);
    restOn(sidebar.row(2));
    expect(preview()).toEqual(["Scene 2 / p. 1", "EXT. QUAY - DAY"]);
    expect(sidebar.row(2).hasAttribute("aria-describedby")).toBe(false);
    restOn(sidebar.row(4));
    expect(preview()).toEqual(["Scene 4 / p. 2", "Empty heading", "JONAH"]);
    expect(document.querySelector(".scene-preview-heading")?.className).toContain("blank");
  });

  it("counts the speakers it doesn't name", () => {
    const crowd = ["ADA", "BEA", "CY", "DOT", "EVE", "FAY", "GUS"];
    const sidebar = sidebarOver([
      heading("|INT. HALL - DAY"),
      ...crowd.flatMap((name) => [cue(name), dialogue("Here.")]),
    ]);
    restOn(sidebar.row(1));
    expect(preview()?.at(-1)).toBe("ADA, BEA, CY, DOT, EVE and 2 more");
  });

  it("shows nothing for rows crossed quickly, a touch, or a row the pointer left", () => {
    const sidebar = sidebarOver(TERMINALS);
    for (const number of [1, 2, 3, 4, 3]) {
      pointAt(sidebar.row(number));
      vi.advanceTimersByTime(HOVER_MS - 100);
      expect(preview()).toBeNull();
    }
    vi.advanceTimersByTime(100);
    expect(preview()).toEqual(SECOND_TERMINAL);
    pointer("pointermove", sidebar.list);
    expect(preview()).toBeNull();
    restOn(sidebar.row(1));
    pointer("pointerleave", sidebar.list);
    expect(preview()).toBeNull();
    pointer("pointermove", sidebar.row(2), { pointerType: "touch" });
    vi.advanceTimersByTime(HOVER_MS);
    expect(preview()).toBeNull();
  });

  it("takes a move that reports the pointer where it was, as WebKit sends after a scroll or new layout, for no move", () => {
    const sidebar = sidebarOver(TERMINALS);
    restOn(sidebar.row(1));
    sidebar.insertText("x", textStart(sidebar.state().doc, 0));
    reportWhereThePointerWas(sidebar.row(1));
    vi.advanceTimersByTime(HOVER_MS);
    expect(preview()).toBeNull();

    restOn(sidebar.row(1));
    expect(preview()).toEqual(FIRST_TERMINAL);
    reportWhereThePointerWas(sidebar.row(3));
    expect(preview()).toBeNull();
    vi.advanceTimersByTime(HOVER_MS);
    expect(preview()).toBeNull();
    restOn(sidebar.row(3));
    expect(preview()).toEqual(SECOND_TERMINAL);

    pointer("pointermove", document.body);
    pointer("pointerleave", sidebar.list);
    pointer("pointermove", sidebar.row(3), { screenX: pointerX - 1 });
    vi.advanceTimersByTime(HOVER_MS);
    expect(preview()).toEqual(SECOND_TERMINAL);
  });

  it("goes on Escape without coming back, then leaves Escape to the filter and the window", () => {
    const sidebar = sidebarOver(TERMINALS);
    sidebar.filter("terminal");
    tabTo(sidebar.row(3));
    expect(pressEscape(sidebar.row(3)).defaultPrevented).toBe(true);
    vi.advanceTimersByTime(HOVER_MS);
    expect([preview(), sidebar.field.value, document.activeElement]).toEqual([
      null,
      "terminal",
      sidebar.row(3),
    ]);
    expect(pressEscape(sidebar.row(3)).defaultPrevented).toBe(true);
    expect([sidebar.field.value, document.activeElement]).toEqual(["", sidebar.row(3)]);
    expect(pressEscape(sidebar.row(3)).defaultPrevented).toBe(false);

    restOn(sidebar.row(1));
    expect(preview()).toEqual(FIRST_TERMINAL);
    expect(pressEscape(sidebar.row(3)).defaultPrevented).toBe(true);
    restOn(sidebar.row(1));
    expect(preview()).toBeNull();
    pointer("pointerleave", sidebar.list);
    restOn(sidebar.row(1));
    expect(preview()).toEqual(FIRST_TERMINAL);
  });

  it("goes when the row is pressed or a key is, keeping the row's click and Enter", () => {
    const sidebar = sidebarOver(TERMINALS);
    restOn(sidebar.row(3));
    pointer("pointerdown", sidebar.row(3));
    expect(preview()).toBeNull();
    sidebar.row(3).click();
    expect(sidebar.state().selection.head).toBe(textStart(sidebar.state().doc, 6));
    restOn(sidebar.row(3));
    expect(preview()).toBeNull();

    restOn(sidebar.row(1));
    pressKey({ key: "Shift", shiftKey: true }, sidebar.view.dom);
    expect(preview()).toEqual(FIRST_TERMINAL);
    pressKey({ key: "ArrowDown" }, sidebar.view.dom);
    expect(preview()).toBeNull();

    tabTo(sidebar.row(1));
    expect(preview()).toEqual(FIRST_TERMINAL);
    pressKey({ key: "Enter" }, sidebar.row(1));
    expect(preview()).toBeNull();
    sidebar.row(1).click();
    expect(sidebar.state().selection.head).toBe(textStart(sidebar.state().doc, 1));
  });

  it("goes when the list scrolls its row away, not for a scroll that came before it was placed", () => {
    const sidebar = sidebarOver(TERMINALS);
    rect(sidebar.row(3), { top: 120 });
    tabTo(sidebar.row(3));
    sidebar.list.dispatchEvent(new Event("scroll"));
    expect(preview()).toEqual(SECOND_TERMINAL);
    rect(sidebar.row(3), { top: 80 });
    sidebar.list.dispatchEvent(new Event("scroll"));
    expect(preview()).toBeNull();

    pointAt(sidebar.row(1));
    sidebar.list.dispatchEvent(new Event("scroll"));
    vi.advanceTimersByTime(HOVER_MS);
    expect(preview()).toBeNull();
    restOn(sidebar.row(1));
    expect(preview()).toEqual(FIRST_TERMINAL);
  });

  it("goes at once with an edit, a filter, another pane, a resize and another script", () => {
    const sidebar = sidebarOver(TERMINALS);
    const shownThenGoneAfter = (change: () => void) => {
      pointer("pointerleave", sidebar.list);
      restOn(sidebar.row(1));
      expect(preview()).toEqual(FIRST_TERMINAL);
      change();
      expect(preview()).toBeNull();
    };
    shownThenGoneAfter(() => sidebar.filter("terminal"));
    shownThenGoneAfter(() => sidebar.filter(""));
    shownThenGoneAfter(() => window.dispatchEvent(new Event("resize")));
    shownThenGoneAfter(() => {
      const other = document.createElement("button");
      document.body.append(other);
      other.focus();
    });
    shownThenGoneAfter(() => {
      (sidebar.sidebar.querySelector(".show-dialogue") as HTMLButtonElement).click();
    });
    (sidebar.sidebar.querySelector(".show-scenes") as HTMLButtonElement).click();
    shownThenGoneAfter(() => sidebar.insertText("x", textStart(sidebar.state().doc, 2)));
    tabTo(sidebar.row(3));
    expect(preview()).toEqual(SECOND_TERMINAL);
    pointer("pointerleave", sidebar.list);
    pointAt(sidebar.row(1));
    sidebar.open([heading("|EXT. SEA"), action("Nothing but water.")]);
    vi.advanceTimersByTime(HOVER_MS);
    expect(preview()).toBeNull();
    restOn(sidebar.row(1));
    expect(preview()).toEqual(["Scene 1 / p. 1", "EXT. SEA", "Nothing but water."]);
  });

  it("shows nothing over a list that hasn't caught up with an edit", () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const sidebar = sidebarOver(TERMINALS);
    sidebar.insertText("LATE ", textStart(sidebar.state().doc, 5));
    restOn(sidebar.row(2));
    expect(sidebar.rows()[1]?.heading).toBe("EXT. QUAY - DAY");
    expect(preview()).toBeNull();
  });

  it("sits beside the pane level with its row, kept inside the window's top and foot", () => {
    const sidebar = sidebarOver(TERMINALS);
    vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(1440);
    vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(900);
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(280);
    previewHeight = 120.5;
    rect(sidebar.sidebar, { right: 280 });
    const placed = (row: HTMLButtonElement, at: Partial<DOMRect>) => {
      rect(row, at);
      pointer("pointerleave", sidebar.list);
      restOn(row);
      const { top, bottom, left, maxHeight } = (
        document.querySelector(".scene-preview") as HTMLElement
      ).style;
      return { top, bottom, left, maxHeight };
    };
    const beside = { bottom: "", left: "286px", maxHeight: "884px" };
    expect(placed(sidebar.row(1), { top: 300 })).toEqual({ top: "300px", ...beside });
    expect(placed(sidebar.row(2), { top: 860 })).toEqual({ top: "771.5px", ...beside });
    expect(placed(sidebar.row(3), { top: -10 })).toEqual({ top: "8px", ...beside });
  });

  it("goes under or over its row where the window has no room beside the pane", () => {
    const sidebar = sidebarOver(TERMINALS);
    vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(390);
    vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(700);
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(280);
    rect(sidebar.sidebar, { right: 280 });
    const style = () => {
      const { top, bottom, left, maxHeight } = (
        document.querySelector(".scene-preview") as HTMLElement
      ).style;
      return { top, bottom, left, maxHeight };
    };
    rect(sidebar.row(1), { top: 200, bottom: 235, left: 10 });
    restOn(sidebar.row(1));
    expect(style()).toEqual({ top: "241px", bottom: "", left: "10px", maxHeight: "451px" });
    rect(sidebar.row(3), { top: 500, bottom: 535, left: 10 });
    restOn(sidebar.row(3));
    expect(style()).toEqual({ top: "", bottom: "206px", left: "10px", maxHeight: "486px" });
    rect(sidebar.row(2), { top: 300, bottom: 335, left: 10 });
    vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(1440);
    restOn(sidebar.row(2));
    expect(style()).toEqual({ top: "300px", bottom: "", left: "286px", maxHeight: "684px" });
  });
});

describe("the previous and next scene (brief, Page position)", () => {
  let views: EditorView[] = [];
  afterEach(() => {
    for (const view of views) view.destroy();
    views = [];
  });

  function steppingOver(elements: readonly Element[], { zoom = 1 } = {}) {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
      },
    );
    const sidebar = document.createElement("nav");
    const mount = document.createElement("div");
    document.body.append(sidebar, mount);
    const initial = stateOf(elements);
    const projection = new Projection(initial.doc);
    const heard: string[] = [];
    const scenes = sceneSidebar(
      sidebar,
      projection,
      (spot) => jumpTo(view, projection, spot, zoom),
      () => heard.push("script"),
      () => {},
      () => undefined,
    );
    const view: EditorView = new EditorView(mount, {
      state: initial.reconfigure({ plugins: [...initial.plugins, scenes.plugin] }),
      dispatchTransaction(tr) {
        const { state: after, transactions } = view.state.applyTransaction(tr);
        for (const each of transactions) if (each.docChanged) projection.apply(each);
        view.updateState(after);
      },
    });
    views.push(view);
    const scrolled = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const field = sidebar.querySelector(".scenes-filter input") as HTMLInputElement;
    return {
      view,
      scenes,
      heard,
      scrolled,
      scene: (number: number) => projection.map.scenes[number - 1] as Scene,
      head: () => view.state.selection.head,
      headingAt: (index: number) => textStart(view.state.doc, index),
      caretIn(index: number, offset = 0) {
        const pos = textStart(view.state.doc, index) + offset;
        view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));
      },
      press: (init: KeyboardEventInit, target: EventTarget = view.dom) => pressKey(init, target),
      filter(text: string) {
        field.value = text;
        field.dispatchEvent(new InputEvent("input", { bubbles: true }));
      },
    };
  }

  it("Alt+↓ goes from before the first heading to its start, as its row does, with focus in the script", () => {
    const stepping = steppingOver(THREE_SCENES, { zoom: 2 });
    expect(stepping.press(ALT_DOWN).defaultPrevented).toBe(true);
    expect(stepping.head()).toBe(stepping.headingAt(1));
    expect(document.activeElement).toBe(stepping.view.dom);
    expect(stepping.heard).toEqual(["script"]);
    expect(stepping.scrolled).toHaveBeenCalledWith(0, 2 * (spotTop(stepping.scene(1)) - rowTop(0)));
  });

  it("Alt+↑ goes to the start of the caret's own heading first, then to each heading before", () => {
    const stepping = steppingOver(THREE_SCENES);
    stepping.caretIn(4, 3);
    stepping.press(ALT_UP);
    expect(stepping.head()).toBe(stepping.headingAt(3));
    stepping.press(ALT_UP);
    expect(stepping.head()).toBe(stepping.headingAt(1));
    stepping.caretIn(5, 4);
    stepping.press(ALT_UP);
    expect(stepping.head()).toBe(stepping.headingAt(5));
    expect(stepping.scrolled).toHaveBeenLastCalledWith(0, spotTop(stepping.scene(3)) - rowTop(0));
  });

  it("Alt+↓ goes on to each next heading, an empty one included", () => {
    const stepping = steppingOver(THREE_SCENES);
    stepping.caretIn(2, 5);
    stepping.press(ALT_DOWN);
    expect(stepping.head()).toBe(stepping.headingAt(3));
    stepping.press(ALT_DOWN);
    expect(stepping.head()).toBe(stepping.headingAt(5));
  });

  it.each([
    ["Alt+↑ before the first heading", ALT_UP, 0, 4],
    ["Alt+↑ at the first heading's start", ALT_UP, 1, 0],
    ["Alt+↓ at the last heading", ALT_DOWN, 5, 0],
    ["Alt+↓ in the last scene", ALT_DOWN, 6, 2],
  ] as const)("%s takes the key and goes nowhere, without wrapping", (_, key, index, offset) => {
    const stepping = steppingOver(THREE_SCENES);
    stepping.caretIn(index, offset);
    const head = stepping.head();
    expect(stepping.press(key).defaultPrevented).toBe(true);
    expect(stepping.head()).toBe(head);
    expect(stepping.heard).toEqual([]);
    expect(stepping.scrolled).not.toHaveBeenCalled();
  });

  it("goes between two headings on one page, moving the caret and the view each time", () => {
    const stepping = steppingOver(SIX_SCENES);
    expect(stepping.scene(1).page).toBe(stepping.scene(2).page);
    stepping.press(ALT_DOWN);
    expect(stepping.head()).toBe(stepping.headingAt(2));
    expect(stepping.scrolled).toHaveBeenLastCalledWith(0, spotTop(stepping.scene(2)) - rowTop(0));
    stepping.press(ALT_UP);
    expect(stepping.head()).toBe(stepping.headingAt(0));
    expect(stepping.scrolled).toHaveBeenLastCalledWith(0, spotTop(stepping.scene(1)) - rowTop(0));
  });

  it("goes through the full script's scenes while the Scenes list is filtered", () => {
    const stepping = steppingOver(THREE_SCENES);
    stepping.filter("pier");
    stepping.press(ALT_DOWN);
    expect(stepping.head()).toBe(stepping.headingAt(1));
  });

  it("is what the desk calls for a bar's button, leaving the title page only to go somewhere", () => {
    const stepping = steppingOver(THREE_SCENES);
    stepping.scenes.previousScene();
    expect(stepping.heard).toEqual([]);
    stepping.scenes.nextScene();
    expect(stepping.heard).toEqual(["script"]);
    expect(stepping.head()).toBe(stepping.headingAt(1));
    expect(document.activeElement).toBe(stepping.view.dom);
    stepping.caretIn(4, 1);
    stepping.scenes.previousScene();
    expect(stepping.head()).toBe(stepping.headingAt(3));
  });

  it("goes from the scene a selection's caret is in, and leaves Alt+Shift+↑ and Alt+Shift+↓ to the selection", () => {
    const stepping = steppingOver(THREE_SCENES);
    const { doc } = stepping.view.state;
    const selection = TextSelection.create(doc, stepping.headingAt(5) + 3, textStart(doc, 2) + 4);
    stepping.view.dispatch(stepping.view.state.tr.setSelection(selection));
    for (const key of [ALT_UP, ALT_DOWN]) {
      expect(stepping.press({ ...key, shiftKey: true }).defaultPrevented).toBe(false);
    }
    expect(stepping.view.state.selection.eq(selection)).toBe(true);
    expect(stepping.scrolled).not.toHaveBeenCalled();
    stepping.press(ALT_UP);
    expect(stepping.view.state.selection.empty).toBe(true);
    expect(stepping.head()).toBe(stepping.headingAt(1));
  });
});
