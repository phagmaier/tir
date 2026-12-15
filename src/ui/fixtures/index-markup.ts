import { readFileSync } from "node:fs";
import { join } from "node:path";

const INDEX = readFileSync(join(import.meta.dirname, "..", "..", "..", "index.html"), "utf8");

export function fromIndex(selector: string): HTMLElement {
  const markup = document.createElement("template");
  markup.innerHTML = INDEX.slice(INDEX.indexOf("<body"), INDEX.indexOf("</body>"));
  const found = markup.content.querySelector(selector);
  if (!found) throw new Error(`index.html has no ${selector}`);
  return document.importNode(found, true) as HTMLElement;
}
