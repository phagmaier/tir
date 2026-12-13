// @vitest-environment happy-dom
import { afterEach, describe, expect, it, onTestFinished } from "vitest";
import { el } from "./dom.ts";
import { fitTopBar, topBarCover } from "./top-bar.ts";

afterEach(() => {
  document.body.replaceChildren();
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
  const namesWidth = () => (bar.classList.contains("measuring") ? NAMES_SET_WIDTH : names);
  widthOf(left, "clientWidth", () => laid.column);
  widthOf(left, "scrollWidth", () => Math.max(laid.column, controls + namesWidth()));
  widthOf(right, "offsetWidth", () => rightWidth);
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
    const { parts } = laidOut({ column: 200, names: 900 });
    fitTopBar(parts);
    expect([...parts.bar.classList]).toEqual([]);
  });

  it("folds them when the left controls and a set width for the names need more than their column", () => {
    const { parts } = laidOut({ column: 199, names: 10 });
    fitTopBar(parts);
    expect([...parts.bar.classList]).toEqual(["fold-formats"]);
  });

  it("folds them when the right controls need more than their column", () => {
    const { parts } = laidOut({ column: 200, right: 201 });
    fitTopBar(parts);
    expect([...parts.bar.classList]).toEqual(["fold-formats"]);
  });

  it("leaves the bar as it is while the title page shows its own button in the tools' place", () => {
    const { parts, laid } = laidOut({ column: 199 });
    laid.toolsShown = false;
    fitTopBar(parts);
    expect([...parts.bar.classList]).toEqual([]);
  });

  it("folds and unfolds as the window resizes", () => {
    const { parts, laid } = laidOut({ column: 200 });
    fitTopBar(parts);
    laid.column = 199;
    window.dispatchEvent(new Event("resize"));
    expect([...parts.bar.classList]).toEqual(["fold-formats"]);
    laid.column = 200;
    window.dispatchEvent(new Event("resize"));
    expect([...parts.bar.classList]).toEqual([]);
  });

  it.each<[string, (shown: ReturnType<typeof laidOut>) => void]>([
    ["the draft menu comes or goes", ({ draft }) => draft.toggleAttribute("hidden")],
    [
      "the document's classes change, as for the title page",
      () => document.documentElement.classList.add("title-page-shown"),
    ],
  ])("fits again before the next frame when %s", async (_what, change) => {
    const shown = laidOut({ column: 200 });
    fitTopBar(shown.parts);
    shown.laid.column = 199;
    change(shown);
    await Promise.resolve();
    expect([...shown.parts.bar.classList]).toEqual(["fold-formats"]);
  });

  it("fits again once the fonts, which set the widths, have loaded", async () => {
    const { parts, laid, fontsLoaded } = laidOut({ column: 200 });
    fitTopBar(parts);
    laid.column = 199;
    fontsLoaded();
    await Promise.resolve();
    expect([...parts.bar.classList]).toEqual(["fold-formats"]);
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
