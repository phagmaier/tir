import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Theme } from "../../src/core/settings.ts";
import { load, navigate, Page, usingPage } from "../inspector.ts";
import { sleep } from "../waits.ts";
import { changeSettings, puttingSettingsBack } from "../window-settings.ts";
import { KIT, TRIAL } from "./trial.ts";
import { TirWindow } from "./window.ts";

type Side = "app" | "study";

export interface Comparison {
  readonly screen: "projects" | "writing";
  readonly studyOptions?: Readonly<Record<string, string>>;
  readonly widths: readonly number[];
  readonly parts: Readonly<Record<string, Readonly<Record<Side, string>>>>;
}

interface Part {
  readonly bounds: readonly number[];
  readonly style: string;
}

type Measured = Readonly<Record<string, Part | null>>;

const STUDY = "docs/redesign/index.html";
const PICTURES = join(KIT, "study");
const HEIGHT = 900;
const WIDE_ENOUGH_FOR_THE_STUDY_TO_OPEN_AT_100_PERCENT = 1440;
const THEMES: readonly Theme[] = ["light", "dark"];
const LAYOUT_SETTLED_MS = 300;
const STYLES = [
  "color",
  "background-color",
  "opacity",
  "border-top-width",
  "border-top-color",
  "border-radius",
  "font-size",
  "font-weight",
];

function partsShown(selectors: Readonly<Record<string, string>>): string {
  return `JSON.stringify(Object.fromEntries(Object.entries(${JSON.stringify(selectors)}).map(([name, selector]) => {
    const part = document.querySelector(selector);
    if (!part) throw new Error("Nothing matches " + selector);
    if (part.getClientRects().length === 0) return [name, null];
    const box = part.getBoundingClientRect();
    const style = getComputedStyle(part);
    return [name, {
      bounds: [box.left, box.top, box.width, box.height].map((px) => Math.round(px * 10) / 10),
      style: [
        ...${JSON.stringify(STYLES)}.map((name) => style.getPropertyValue(name)),
        style.fontFamily.split(",")[0].replaceAll('"', ""),
      ].join(" | "),
    }];
  })))`;
}

async function measure(
  page: Page,
  window: TirWindow,
  side: Side,
  theme: Theme,
  { parts, widths, studyOptions }: Comparison,
): Promise<Map<string, Measured>> {
  const selectors = Object.fromEntries(
    Object.entries(parts).map(([name, selector]) => [name, selector[side]]),
  );
  const measured = new Map<string, Measured>();
  try {
    for (const width of widths) {
      await window.resize(page, width, HEIGHT);
      window.pointAt(1, 1);
      await sleep(LAYOUT_SETTLED_MS);
      const shown = await page.evaluate<string>(partsShown(selectors));
      measured.set(`${width} ${theme}`, JSON.parse(shown) as Measured);
      const picture = [...Object.values(studyOptions ?? {}), width, theme, side].join("-");
      writeFileSync(join(PICTURES, `${picture}.png`), await page.picture());
    }
  } finally {
    await window.resize(page, WIDE_ENOUGH_FOR_THE_STUDY_TO_OPEN_AT_100_PERCENT, HEIGHT);
  }
  return measured;
}

function studyPath({ screen, studyOptions }: Comparison, theme: Theme): string {
  const query = new URLSearchParams({ theme, ...studyOptions });
  return `${STUDY}?${query}${screen === "writing" ? "#writing" : ""}`;
}

function partReport(name: string, app: Part | null, study: Part | null): string[] {
  return (["bounds", "style"] as const).flatMap((measure) => {
    const [inApp, inStudy] = [app, study].map((part) => part?.[measure].toString() ?? "hidden");
    return inApp === inStudy
      ? [`= ${name} ${measure}: ${inApp}`]
      : [`! ${name} ${measure}`, `    study ${inStudy}`, `    app   ${inApp}`];
  });
}

export async function compareWithStudy(comparison: Comparison): Promise<string> {
  mkdirSync(PICTURES, { recursive: true });
  const window = new TirWindow();
  const app = new Map<string, Measured>();
  const study = new Map<string, Measured>();
  await puttingSettingsBack(TRIAL, async () => {
    await usingPage(Page.open(TRIAL), async (page) => {
      for (const theme of THEMES) {
        await changeSettings(page, { theme });
        const measured = await measure(page, window, "app", theme, comparison);
        for (const [view, parts] of measured) app.set(view, parts);
      }
    });
    try {
      for (const theme of THEMES) {
        const path = studyPath(comparison, theme);
        const loaded = `location.href.endsWith(${JSON.stringify(path)}) && document.readyState === "complete" && document.fonts.ready.then(() => true)`;
        await usingPage(navigate(TRIAL, path, loaded), async (page) => {
          const measured = await measure(page, window, "study", theme, comparison);
          for (const [view, parts] of measured) study.set(view, parts);
        });
      }
    } finally {
      (await load(TRIAL, "")).close();
    }
  });
  const report = [...app].flatMap(([view, parts]) => [
    "",
    `== ${view}`,
    ...Object.keys(parts).flatMap((name) =>
      partReport(name, parts[name] ?? null, study.get(view)?.[name] ?? null),
    ),
  ]);
  return [`Pictures are in ${PICTURES}.`, ...report].join("\n");
}
