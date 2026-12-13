// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newProject } from "../core/project-file.ts";
import { blankCover, largeCoverOf, thumbnailOf } from "./cover.ts";
import { listedProject } from "./fixtures/projects.ts";
import { flush } from "./fixtures/waits.ts";
import { FIRST_DRAFT } from "./opening.ts";

const named = (name: string) => listedProject("A folder", { info: newProject(name, FIRST_DRAFT) });

let loadFace: () => Promise<unknown[]>;

beforeEach(() => {
  loadFace = async () => [{}];
  Object.defineProperty(document, "fonts", {
    value: { load: () => loadFace() },
    configurable: true,
  });
});

afterEach(() => {
  Reflect.deleteProperty(document, "fonts");
});

describe("a project's cover", () => {
  it.each([
    ["road", "Salt Line"],
    ["lighthouse", "Afterimage"],
    ["cinema", "Tide Line"],
    ["desert", "Night Ferry"],
    ["bridge", "Low Tide"],
    ["mountain", "Солярис"],
    ["fairground", "Κάθαρσις"],
    ["forest", "Rain Dogs"],
  ])(
    "draws %s small and large for a project without an identity in the folder %s",
    (key, folder) => {
      const project = listedProject(folder, { info: newProject("Renamed", FIRST_DRAFT) });
      expect(thumbnailOf(project).style.backgroundImage).toContain(
        `/covers/thumbnails/${key}.webp`,
      );
      expect(largeCoverOf(project).style.backgroundImage).toContain(`/covers/${key}.webp`);
    },
  );

  it("follows the project's identity rather than its folder", () => {
    const unidentified = listedProject("Salt Line");
    const project = { ...unidentified, info: { ...unidentified.info, id: "f".repeat(32) } };
    expect(thumbnailOf(project).style.backgroundImage).toContain("/forest.webp");
  });

  it.each([
    ["with artwork", thumbnailOf(named("Salt Line"))],
    ["left blank", blankCover()],
  ])("is hidden from assistive technology %s", (_, cover) => {
    expect(cover.getAttribute("aria-hidden")).toBe("true");
    expect(cover.textContent).toBe("");
  });
});

describe("the lettering on a large cover", () => {
  const COVER_WIDTH = 337;
  let letterWidthEm: number;
  let resized: () => void;

  function heightAsLaidOut(this: HTMLElement): number {
    if (!this.classList.contains("lettering")) return COVER_WIDTH * 1.25;
    const em = (Number(this.style.getPropertyValue("--lettering-size")) / 100) * COVER_WIDTH;
    const lettersInALine = Math.floor((COVER_WIDTH * 0.84) / (em * letterWidthEm));
    return Math.ceil((this.textContent?.length ?? 0) / lettersInALine) * em * 1.03;
  }

  beforeEach(() => {
    letterWidthEm = 0.45;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        observe() {
          resized();
        }
      },
    );
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(heightAsLaidOut);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function coverNamed(name: string): Promise<HTMLElement> {
    const cover = largeCoverOf(named(name));
    await flush();
    return cover;
  }

  function shownOn(cover: HTMLElement): { text: string | null; size: string } | null {
    const lettering = cover.querySelector<HTMLElement>(".lettering");
    if (!lettering || lettering.hidden) return null;
    return {
      text: lettering.textContent,
      size: lettering.style.getPropertyValue("--lettering-size"),
    };
  }

  it.each([
    ["a short name on one line", "Salt Line", "10"],
    ["a longer name wrapped at the same size", "The Long Way Back to the Harbour", "10"],
    [
      "a long name at the second size",
      "The Unbearable Lightness of Being a Night Ferry Captain",
      "8",
    ],
    [
      "a longer one at the third",
      "The Unbearable Lightness of Being a Night Ferry Captain in the Cold Harbour",
      "7",
    ],
    [
      "one that fits only at the smallest",
      "The Unbearable Lightness of Being a Night Ferry Captain in the Cold Harbour Between the Salt Line and the Sea",
      "6",
    ],
    ["plain text", "Salt <b>Line</b>", "10"],
  ])("shows %s", async (_, name, size) => {
    const cover = await coverNamed(name);
    expect(shownOn(cover)).toEqual({ text: name, size });
    expect(cover.getAttribute("aria-hidden")).toBe("true");
  });

  it.each([
    ["does not fit at the smallest size", "The Night Ferry ".repeat(9).trim()],
    ["is Cyrillic", "Солярис"],
    ["is Greek", "Κάθαρσις"],
    ["has one character outside the cover face", "Salt Line 海"],
  ])("is omitted when the name %s", async (_, name) => {
    expect(shownOn(await coverNamed(name))).toBeNull();
  });

  it.each([
    ["fails to load", () => Promise.reject(new Error("NetworkError"))],
    ["is not declared", async () => []],
  ])("is omitted when the cover face %s", async (_, load) => {
    loadFace = load;
    expect(shownOn(await coverNamed("Salt Line"))).toBeNull();
  });

  it("is fitted again when the cover changes size", async () => {
    letterWidthEm = 2;
    const cover = await coverNamed("The Long Way Back to the Harbour");
    expect(shownOn(cover)).toBeNull();
    letterWidthEm = 0.45;
    resized();
    expect(shownOn(cover)?.size).toBe("10");
  });
});
