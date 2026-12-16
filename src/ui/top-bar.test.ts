// @vitest-environment happy-dom
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { el } from "./dom.ts";
import { flush } from "./fixtures/waits.ts";
import { clearWindow, stubWindow } from "./fixtures/window.ts";
import { Popover, placeWithinWindow } from "./popover.ts";
import { fitTopBar, topBarCover } from "./top-bar.ts";

afterEach(() => {
  clearWindow();
  document.documentElement.className = "";
});

const widthOf = (
  dom: HTMLElement,
  property: "clientWidth" | "offsetWidth" | "scrollWidth",
  width: () => number,
) => Object.defineProperty(dom, property, { get: width, configurable: true });

interface Laid {
  readonly column: number;
  readonly controls?: number;
  readonly names?: number;
  readonly right?: number;
}

const NAMES_SET_WIDTH = 120;

function laidOut({ column, controls = 80, names = 400, right: rightWidth = 100 }: Laid) {
  const bar = el("div");
  const left = el("div");
  const draft = el("button");
  const tools = el("div");
  const right = el("div");
  left.append(draft);
  bar.append(left, tools, right);
  document.body.append(bar);
  const laid = { column, toolsShown: true };
  widthOf(bar, "offsetWidth", () => laid.column * 2 + 215);
  const namesWidth = () => (bar.classList.contains("measuring") ? NAMES_SET_WIDTH : names);
  const labels = () => !bar.classList.contains("hide-labels");
  widthOf(left, "clientWidth", () => laid.column);
  widthOf(left, "scrollWidth", () =>
    Math.max(laid.column, controls + namesWidth() + (labels() ? 40 : 0)),
  );
  widthOf(right, "offsetWidth", () => rightWidth + (labels() ? 20 : 0));
  tools.getClientRects = () => (laid.toolsShown ? [{}] : []) as unknown as DOMRectList;
  let fontsLoaded = () => {};
  Object.defineProperty(document, "fonts", {
    value: { ready: new Promise<void>((resolve) => (fontsLoaded = resolve)) },
    configurable: true,
  });
  onTestFinished(() => {
    Reflect.deleteProperty(document, "fonts");
  });
  return { parts: { bar, left, tools, right }, draft, laid, fontsLoaded: () => fontsLoaded() };
}

describe("the top bar fitted to the window", () => {
  it("keeps the format buttons while each side has room, however long the names are", () => {
    const { parts } = laidOut({ column: 240, names: 900 });
    fitTopBar(parts);
    expect([...parts.bar.classList]).toEqual([]);
  });

  it("folds them when the left controls and a set width for the names need more than their column", () => {
    const { parts } = laidOut({ column: 199, names: 10 });
    fitTopBar(parts);
    expect([...parts.bar.classList]).toEqual(["hide-labels", "fold-formats"]);
  });

  it("drops labels instead of folding formats when only the right side is crowded", () => {
    const { parts } = laidOut({ column: 240, right: 230 });
    fitTopBar(parts);
    expect([...parts.bar.classList]).toEqual(["hide-labels"]);
  });

  it("folds them when the right controls need more than their column", () => {
    const { parts } = laidOut({ column: 200, right: 201 });
    fitTopBar(parts);
    expect([...parts.bar.classList]).toEqual(["hide-labels", "fold-formats"]);
  });

  it("clears the script fit on the title page and fits again on return", async () => {
    const { parts, laid } = laidOut({ column: 220 });
    fitTopBar(parts);
    expect([...parts.bar.classList]).toEqual(["hide-labels"]);
    laid.toolsShown = false;
    document.documentElement.classList.add("title-page-shown");
    await Promise.resolve();
    expect([...parts.bar.classList]).toEqual([]);
    laid.column = 190;
    laid.toolsShown = true;
    document.documentElement.classList.remove("title-page-shown");
    await Promise.resolve();
    expect([...parts.bar.classList]).toEqual(["hide-labels", "fold-formats"]);
  });

  it("aligns a menu opened before or during a scrollbar refit without a window resize", async () => {
    const { parts, laid, draft } = laidOut({ column: 240 });
    stubWindow();
    draft.getBoundingClientRect = () =>
      new DOMRect(parts.bar.classList.contains("hide-labels") ? 165 : 272, 10, 120, 32);
    const menu = new Popover(el("div"), {
      closesOn: [],
      onResize: "place",
      place: placeWithinWindow,
    });
    draft.after(menu.element);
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
    onTestFinished(() => {
      menu.close(false);
      vi.unstubAllGlobals();
    });
    fitTopBar(parts);
    menu.open(draft);
    await flush();
    expect(menu.element.style.left).toBe("272px");
    laid.column -= 6;
    resized();
    expect(menu.element.style.left).toBe("165px");

    menu.close(false);
    await flush();
    laid.column += 6;
    menu.open(draft);
    await flush();
    resized();
    expect(menu.element.style.left).toBe("272px");
  });

  it.each([10, 900])(
    "drops labels before formats and restores them in reverse for names %i px wide",
    (names) => {
      const { parts, laid } = laidOut({ column: 240, names });
      fitTopBar(parts);
      const resize = (width: number) => {
        laid.column = width;
        window.dispatchEvent(new Event("resize"));
        return [...parts.bar.classList];
      };
      expect(resize(239)).toEqual(["hide-labels"]);
      expect(resize(200)).toEqual(["hide-labels"]);
      expect(resize(199)).toEqual(["hide-labels", "fold-formats"]);
      expect(resize(200)).toEqual(["hide-labels"]);
      expect(resize(240)).toEqual([]);
    },
  );

  it("keeps focus on visible formatting controls as they fold and unfold", () => {
    const { parts, laid } = laidOut({ column: 240 });
    const formats = el("div", "formats");
    const bold = el("button", "format");
    const fold = el("button", "fold");
    formats.append(bold, fold);
    parts.tools.append(formats);
    fitTopBar(parts);
    bold.focus();
    laid.column = 190;
    window.dispatchEvent(new Event("resize"));
    expect(document.activeElement).toBe(fold);
    laid.column = 240;
    window.dispatchEvent(new Event("resize"));
    expect(document.activeElement).toBe(bold);
  });

  it("stays folded at 586 px of window and below, whatever room the second row has", () => {
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    const { parts } = laidOut({ column: 900 });
    fitTopBar(parts);
    const resize = (width: number) => {
      vi.stubGlobal("innerWidth", width);
      window.dispatchEvent(new Event("resize"));
      return [...parts.bar.classList];
    };
    expect(resize(587)).toEqual([]);
    expect(resize(586)).toEqual(["hide-labels", "fold-formats"]);
    expect(resize(390)).toEqual(["hide-labels", "fold-formats"]);
    expect(resize(587)).toEqual([]);
  });

  it("fits again before the next frame when the draft menu comes or goes", async () => {
    const { parts, laid, draft } = laidOut({ column: 200 });
    fitTopBar(parts);
    laid.column = 199;
    draft.toggleAttribute("hidden");
    await Promise.resolve();
    expect([...parts.bar.classList]).toEqual(["hide-labels", "fold-formats"]);
  });

  it("fits again once the fonts, which set the widths, have loaded", async () => {
    const { parts, laid, fontsLoaded } = laidOut({ column: 200 });
    fitTopBar(parts);
    laid.column = 199;
    fontsLoaded();
    await Promise.resolve();
    expect([...parts.bar.classList]).toEqual(["hide-labels", "fold-formats"]);
  });
});

describe("what the top bar covers of the script", () => {
  const barOfHeight = (height: number) => {
    const bar = el("div");
    Object.defineProperty(bar, "offsetHeight", { value: height });
    document.body.append(bar);
    return bar;
  };

  it("is its height while it takes the pointer", () => {
    expect(topBarCover(barOfHeight(44))).toBe(44);
  });

  it("is nothing while the pointer passes through it, as when focus mode has faded it out", () => {
    const bar = barOfHeight(44);
    bar.style.pointerEvents = "none";
    expect(topBarCover(bar)).toBe(0);
  });
});
