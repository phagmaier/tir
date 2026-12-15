// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toaster } from "./toast.ts";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
  document.documentElement.className = "";
});

it("shows its words for a moment", () => {
  const element = document.createElement("div");
  const toast = toaster(element);
  toast("Up to date on GitHub.");
  expect(element.textContent).toBe("Up to date on GitHub.");
  expect(element.classList.contains("show")).toBe(true);
  vi.advanceTimersByTime(2199);
  expect(element.classList.contains("show")).toBe(true);
  vi.advanceTimersByTime(1);
  expect(element.classList.contains("show")).toBe(false);
});

it("shows a newer toast for its whole moment", () => {
  const element = document.createElement("div");
  const toast = toaster(element);
  toast("Spell check is off");
  vi.advanceTimersByTime(2000);
  toast("No misspellings");
  vi.advanceTimersByTime(2000);
  expect(element.textContent).toBe("No misspellings");
  expect(element.classList.contains("show")).toBe(true);
  vi.advanceTimersByTime(200);
  expect(element.classList.contains("show")).toBe(false);
});

describe("a toast with an action", () => {
  const SHOW = "Show in folder";

  function withAction() {
    const element = document.createElement("div");
    document.body.append(element);
    const toast = toaster(element);
    const runs: string[] = [];
    toast("Exported to ~/Downloads/Salt-Line_2.pdf", { label: SHOW, run: () => runs.push(SHOW) });
    const action = element.querySelector("button") as HTMLButtonElement;
    return { element, toast, runs, action, shown: () => element.classList.contains("show") };
  }

  it("shows its words and a button that runs it and hides the toast", () => {
    const { element, runs, action, shown } = withAction();
    expect(element.textContent).toBe(`Exported to ~/Downloads/Salt-Line_2.pdf${SHOW}`);
    expect(action.textContent).toBe(SHOW);
    action.click();
    expect(runs).toEqual([SHOW]);
    expect(shown()).toBe(false);
  });

  it("leaves focus where it was when clicked, since the keyboard reaches it elsewhere", () => {
    const { action } = withAction();
    expect(action.tabIndex).toBe(-1);
    expect(action.getAttribute("aria-hidden")).toBe("true");
    const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    action.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
  });

  it("stays long enough to reach, and while the pointer rests on its button", () => {
    const { action, shown } = withAction();
    vi.advanceTimersByTime(5999);
    action.dispatchEvent(new PointerEvent("pointerenter"));
    vi.advanceTimersByTime(60_000);
    expect(shown()).toBe(true);
    action.dispatchEvent(new PointerEvent("pointerleave"));
    vi.advanceTimersByTime(5999);
    expect(shown()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(shown()).toBe(false);
  });

  it("is gone from the next toast without one, which shows for the usual moment", () => {
    const { element, toast, shown } = withAction();
    toast("No misspellings");
    expect(element.textContent).toBe("No misspellings");
    expect(element.classList.contains("with-action")).toBe(false);
    vi.advanceTimersByTime(2200);
    expect(shown()).toBe(false);
  });
});

describe("where a toast shows", () => {
  const NEAR_THE_BOTTOM = new DOMRect(200, 800, 300, 40);

  function popup(className: string, box: DOMRect): HTMLElement {
    const dom = document.createElement("div");
    dom.className = className;
    dom.tabIndex = -1;
    dom.getBoundingClientRect = () => box;
    document.body.append(dom);
    return dom;
  }

  function shownToast(): HTMLElement {
    Object.defineProperty(document.documentElement, "clientHeight", {
      value: 900,
      configurable: true,
    });
    const element = document.createElement("div");
    element.getBoundingClientRect = () => NEAR_THE_BOTTOM;
    document.body.append(element);
    toaster(element)("Up to date on GitHub.");
    return element;
  }

  it.each(["pop", "completion"])("is 12 px above an open %s it would meet", (className) => {
    popup(className, new DOMRect(400, 500, 360, 340));
    expect(shownToast().style.bottom).toBe("412px");
  });

  it.each([
    ["closed", new DOMRect(400, 500, 360, 340), true],
    ["beside it", new DOMRect(501, 500, 360, 340), false],
    ["above it", new DOMRect(200, 60, 360, 340), false],
    ["too tall to leave room", new DOMRect(200, 40, 360, 800), false],
  ])("is near the bottom with a popup %s", (_, box, closed) => {
    popup("pop", box).hidden = closed;
    expect(shownToast().style.bottom).toBe("");
  });

  function bar(height: number, names: { id?: string; className?: string }): HTMLElement {
    const dom = Object.assign(document.createElement("header"), names);
    Object.defineProperty(dom, "offsetHeight", { value: height });
    document.body.append(dom);
    return dom;
  }

  const belowABarOf = (height: number, room: number) =>
    popup("pop", new DOMRect(400, height + room, 360, 750));

  it.each([52, 96])("moves above a popup only with room under a %d px header", (height) => {
    bar(height, { id: "topbar" });
    const menu = belowABarOf(height, 63);
    expect(shownToast().style.bottom).toBe("");
    menu.remove();
    belowABarOf(height, 64);
    expect(shownToast().style.bottom).toBe(`${900 - height - 64 + 12}px`);
  });

  it("needs no room for the header that focus mode has faded out", () => {
    bar(52, { id: "topbar" }).style.pointerEvents = "none";
    belowABarOf(0, 64);
    expect(shownToast().style.bottom).toBe("848px");
  });

  it("needs room under the Projects header, not the writing one, while Projects shows", () => {
    document.documentElement.className = "projects-shown";
    bar(96, { id: "topbar" });
    bar(60, { className: "projects-bar" });
    const menu = belowABarOf(60, 63);
    expect(shownToast().style.bottom).toBe("");
    menu.remove();
    belowABarOf(60, 64);
    expect(shownToast().style.bottom).toBe("788px");
  });

  it("moves above a popup that opens and takes focus, and back once it closes", () => {
    const anchor = popup("anchor", new DOMRect());
    const menu = popup("pop", new DOMRect(400, 500, 360, 340));
    menu.hidden = true;
    const toast = shownToast();
    menu.hidden = false;
    menu.focus();
    expect(toast.style.bottom).toBe("412px");
    menu.hidden = true;
    anchor.focus();
    expect(toast.style.bottom).toBe("");
  });
});
