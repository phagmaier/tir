// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { SyncBanner } from "./sync-banner.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const WORDS = "Your other computer changed “First Draft”.";

function bannerOverScript() {
  const script = document.createElement("textarea");
  document.body.append(script);
  const heard: string[] = [];
  const banner = new SyncBanner({
    load: () => heard.push("load"),
    hiddenWithFocus: () => heard.push("hidden with focus"),
  });
  const load = banner.element.querySelector("button") as HTMLButtonElement;
  const status = banner.element.querySelector("[role=status]") as HTMLElement;
  return { banner, script, load, status, heard };
}

it("is a region of its own, hidden until there are words to show", () => {
  const { banner } = bannerOverScript();
  expect(banner.element.parentElement).toBe(document.body);
  expect(banner.element.id).toBe("sync-banner");
  expect(banner.element.getAttribute("role")).toBe("region");
  expect(banner.element.getAttribute("aria-label")).toBe("Changes from your other computer");
  expect(banner.element.hidden).toBe(true);
});

it("says its words as a status, leaving focus in the script", () => {
  const { banner, script, status } = bannerOverScript();
  script.focus();
  banner.show(WORDS);
  expect(banner.element.hidden).toBe(false);
  expect(status.textContent).toBe(WORDS);
  expect(document.activeElement).toBe(script);
  const said = status.firstChild;
  banner.show(WORDS);
  expect(status.firstChild).toBe(said);
});

it("puts only a clipped message before Load in the Tab order and hands focus on when it fits", () => {
  const resized = new Map<Element, () => void>();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      private readonly notify: () => void;
      constructor(notify: () => void) {
        this.notify = notify;
      }
      observe(element: Element) {
        resized.set(element, this.notify);
      }
    },
  );
  const { banner, load, status } = bannerOverScript();
  let height = 80;
  Object.defineProperties(status, {
    clientHeight: { get: () => height },
    scrollHeight: { value: 80 },
  });
  banner.show(WORDS);
  expect(status.tabIndex).toBe(-1);
  height = 40;
  resized.get(status)?.();
  expect(status.tabIndex).toBe(0);
  expect(status.nextElementSibling).toBe(load);
  status.focus();
  height = 80;
  resized.get(status)?.();
  expect(document.activeElement).toBe(load);
  expect(status.tabIndex).toBe(-1);
});

it.each(["ready", "waiting", "left"] as const)(
  "checks new words in the same box and hands focus on only when possible (%s)",
  (state) => {
    const { banner, status, load, script } = bannerOverScript();
    Object.defineProperties(status, {
      clientHeight: { value: 40 },
      scrollHeight: { get: () => (status.textContent === WORDS ? 40 : 80) },
    });
    banner.show("Your other computer changed “The long way home”.");
    expect(status.tabIndex).toBe(0);
    status.focus();
    banner.waiting = state !== "ready";
    banner.show(WORDS);
    expect(status.tabIndex).toBe(-1);
    if (state !== "ready") {
      expect(document.activeElement).toBe(status);
      if (state === "left") script.focus();
      banner.waiting = false;
    }
    expect(document.activeElement).toBe(state === "left" ? script : load);
  },
);

it("brings the changes in with Load, which waits while they come", () => {
  const { banner, load, heard } = bannerOverScript();
  banner.show(WORDS);
  expect(load.textContent).toBe("Load");
  expect(load.className).toBe("btn primary");
  expect(load.type).toBe("button");
  load.click();
  expect(heard).toEqual(["load"]);
  banner.waiting = true;
  expect(load.disabled).toBe(true);
  banner.waiting = false;
  expect(load.disabled).toBe(false);
});

it("gives focus back when it hides while Load has it", () => {
  const { banner, load, status, heard } = bannerOverScript();
  banner.show(WORDS);
  load.focus();
  banner.show(null);
  expect(banner.element.hidden).toBe(true);
  expect(status.textContent).toBe("");
  expect(heard).toEqual(["hidden with focus"]);
  banner.show(null);
  expect(heard).toEqual(["hidden with focus"]);
});

it("hides without taking focus from elsewhere", () => {
  const { banner, script, heard } = bannerOverScript();
  banner.show(WORDS);
  script.focus();
  banner.show(null);
  expect(banner.element.hidden).toBe(true);
  expect(heard).toEqual([]);
});
