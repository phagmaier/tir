import type { Settings } from "../src/core/settings.ts";
import { Page, usingPage } from "./inspector.ts";

export async function changeSettings(page: Page, change: Partial<Settings>): Promise<void> {
  await page.evaluate(`(tirDesk.set(${JSON.stringify(change)}), true)`);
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
