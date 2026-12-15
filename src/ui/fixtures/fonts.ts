import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { vi } from "vitest";

export function loadFontsWith(load: () => Promise<unknown[]>): void {
  Object.defineProperty(document, "fonts", { value: { load }, configurable: true });
}

export function forgetFonts(): void {
  Reflect.deleteProperty(document, "fonts");
}

export function servingFonts(): void {
  vi.stubGlobal(
    "fetch",
    async (url: string) =>
      new Response(readFileSync(new URL(`../fonts/${basename(url)}`, import.meta.url))),
  );
}
