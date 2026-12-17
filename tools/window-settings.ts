import type { Settings } from "../src/core/settings.ts";
import { Page, usingPage } from "./inspector.ts";

export function zoomAndMode({ zoom, focus }: Pick<Settings, "zoom" | "focus">): string {
  return `${Math.round(zoom * 100)}%${focus ? " in focus mode" : ""}`;
}

export async function changeSettings(page: Page, change: Partial<Settings>): Promise<void> {
  const settings = change.zoom === undefined ? change : { fit: null, ...change };
  await page.evaluate(`(tirDesk.set(${JSON.stringify(settings)}), true)`);
}

export async function puttingSettingsBack<T>(trial: string, use: () => Promise<T>): Promise<T> {
  const found = await usingPage(Page.open(trial), (page) =>
    page.evaluate<Settings>("tirDesk.settings"),
  );
  try {
    return await use();
  } finally {
    await usingPage(Page.open(trial), (page) => changeSettings(page, found));
  }
}
