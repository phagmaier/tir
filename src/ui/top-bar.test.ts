// @vitest-environment happy-dom
import { afterEach, describe, expect, it, onTestFinished } from "vitest";
import { el } from "./dom.ts";
import { fitTopBar, toolsStart, topBarCover } from "./top-bar.ts";

describe("toolsStart", () => {
  const widths = { left: 300, tools: 600, right: 100 };

  it("centres the tools on the page's centre when both sides leave room", () => {
    expect(toolsStart(widths, { room: 1400, pageCentre: 840, leastGap: 16 })).toBe(540);
  });

  it("stops a gap short of the title when the page's centre is further left", () => {
    expect(toolsStart(widths, { room: 1400, pageCentre: 500, leastGap: 16 })).toBe(316);
  });

  it("stops a gap short of the right end when the page's centre is further right", () => {
    expect(toolsStart(widths, { room: 1400, pageCentre: 1200, leastGap: 16 })).toBe(684);
  });

  it("fits exactly when the parts and two gaps fill the room", () => {
    expect(toolsStart(widths, { room: 1032, pageCentre: 516, leastGap: 16 })).toBe(316);
  });

  it("is null when the parts and their gaps are wider than the room", () => {
    expect(toolsStart(widths, { room: 1031, pageCentre: 516, leastGap: 16 })).toBeNull();
  });
});

afterEach(() => {
  document.body.replaceChildren();
  document.body.className = "";
});

const widthOf = (dom: HTMLElement, width: () => number) =>
  Object.defineProperty(dom, "offsetWidth", { get: width, configurable: true });

interface Laid {
  readonly barWidth: number;
  readonly windowWidth?: number;
  readonly left?: number;
  readonly tools?: (folds: number) => number;
  readonly right?: number;
  readonly sidebar?: number;
}

function laidOut({
  barWidth,
  windowWidth = barWidth,
  left: leftWidth = 100,
  tools: toolsWidth = () => 400,
  right: rightWidth = 100,
  sidebar: sidebarWidth = 0,
}: Laid) {
  const bar = el("div");
  const left = el("div");
  const tools = el("div");
  const right = el("div");
  const sidebar = el("div");
  bar.append(left, tools, right);
  bar.style.padding = "0px";
  document.body.append(bar, sidebar);
  const laid = { barWidth, toolsShown: true };
  Object.defineProperty(bar, "clientWidth", { get: () => laid.barWidth, configurable: true });
  Object.defineProperty(document.documentElement, "clientWidth", {
    get: () => windowWidth,
    configurable: true,
  });
  onTestFinished(() => {
    Reflect.deleteProperty(document.documentElement, "clientWidth");
  });
  widthOf(left, () => leftWidth);
  widthOf(tools, () => toolsWidth(bar.classList.length));
  widthOf(right, () => rightWidth);
  widthOf(sidebar, () => sidebarWidth);
  tools.getClientRects = () => (laid.toolsShown ? [{}] : []) as unknown as DOMRectList;
  let fontsLoaded = () => {};
  Object.defineProperty(document, "fonts", {
    value: { ready: new Promise<void>((resolve) => (fontsLoaded = resolve)) },
    configurable: true,
  });
  onTestFinished(() => {
    Reflect.deleteProperty(document, "fonts");
  });
  return { parts: { bar, left, tools, right, sidebar }, laid, fontsLoaded: () => fontsLoaded() };
}

describe("the top bar fitted to the window", () => {
  const EVERY_FOLD = [
    "fold-names",
    "fold-draft",
    "fold-tight",
    "fold-formats",
    "fold-elements",
    "fold-title",
  ];
  const eachFoldSavesAHundred = (folds: number) => 1000 - 100 * folds;

  it.each([0, 1, 2, 3, 4, 5, 6])(
    "gives up, as the window narrows, the elements' long names, the draft's name, the buttons' padding, the format buttons, the element buttons, then more of the title: %i of them",
    (folds) => {
      const { parts } = laidOut({ barWidth: 1232 - 100 * folds, tools: eachFoldSavesAHundred });
      fitTopBar(parts);
      expect([...parts.bar.classList]).toEqual(EVERY_FOLD.slice(0, folds));
      expect(parts.tools.style.marginLeft).toBe("16px");
    },
  );

  it("puts the tools straight after the title when even every fold leaves no room", () => {
    const { parts } = laidOut({ barWidth: 600, tools: eachFoldSavesAHundred });
    fitTopBar(parts);
    expect([...parts.bar.classList]).toEqual(EVERY_FOLD);
    expect(parts.tools.style.marginLeft).toBe("0px");
  });

  it("centres the tools on the page, which centres in what the sidebar leaves", () => {
    const { parts } = laidOut({ barWidth: 1400, sidebar: 200 });
    fitTopBar(parts);
    expect(parts.tools.style.marginLeft).toBe("500px");
  });

  it("centres them on the whole window in focus mode", () => {
    const { parts } = laidOut({ barWidth: 1400, sidebar: 200 });
    document.body.classList.add("focus");
    fitTopBar(parts);
    expect(parts.tools.style.marginLeft).toBe("400px");
  });

  it("places the tools from the inner edge of the bar's left padding", () => {
    const { parts } = laidOut({ barWidth: 1400, sidebar: 200 });
    parts.bar.style.paddingLeft = "20px";
    fitTopBar(parts);
    expect(parts.tools.style.marginLeft).toBe("480px");
  });

  it("keeps them a gap short of the right part, inside the bar's right padding", () => {
    const { parts } = laidOut({ barWidth: 1400, sidebar: 200 });
    parts.bar.style.paddingRight = "700px";
    fitTopBar(parts);
    expect(parts.tools.style.marginLeft).toBe("84px");
  });

  it("leaves the bar as it is while the title page shows its own line in the tools' place", () => {
    const { parts, laid } = laidOut({ barWidth: 600, tools: eachFoldSavesAHundred });
    laid.toolsShown = false;
    fitTopBar(parts);
    expect([...parts.bar.classList]).toEqual([]);
    expect(parts.tools.style.marginLeft).toBe("");
  });

  it("fits again when the window resizes", () => {
    const { parts, laid } = laidOut({ barWidth: 1232, tools: eachFoldSavesAHundred });
    fitTopBar(parts);
    laid.barWidth = 1032;
    window.dispatchEvent(new Event("resize"));
    expect([...parts.bar.classList]).toEqual(["fold-names", "fold-draft"]);
  });

  it.each<[string, (parts: ReturnType<typeof laidOut>["parts"]) => void]>([
    ["the title changes", ({ left }) => left.append("Salt Line")],
    ["a part of the title hides", ({ left }) => left.setAttribute("hidden", "")],
    ["a tool's text changes", ({ tools }) => tools.append("Scene")],
    ["focus mode starts", () => document.body.classList.add("focus")],
    [
      "the document's classes change, as for the title page",
      () => document.documentElement.classList.add("title-page-shown"),
    ],
  ])("fits again before the next frame when %s", async (_what, change) => {
    const { parts, laid } = laidOut({ barWidth: 1232, tools: eachFoldSavesAHundred });
    onTestFinished(() => {
      document.documentElement.className = "";
    });
    fitTopBar(parts);
    laid.barWidth = 1132;
    change(parts);
    await Promise.resolve();
    expect([...parts.bar.classList]).toEqual(["fold-names"]);
  });

  it("fits again once the fonts, which set the widths, have loaded", async () => {
    const { parts, laid, fontsLoaded } = laidOut({ barWidth: 1232, tools: eachFoldSavesAHundred });
    fitTopBar(parts);
    laid.barWidth = 1132;
    fontsLoaded();
    await Promise.resolve();
    expect([...parts.bar.classList]).toEqual(["fold-names"]);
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
