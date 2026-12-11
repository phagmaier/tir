// @vitest-environment happy-dom
import { afterEach, expect, it } from "vitest";
import { SyncBanner } from "./sync-banner.ts";

afterEach(() => document.body.replaceChildren());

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
