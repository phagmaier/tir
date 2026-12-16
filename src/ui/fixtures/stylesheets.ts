import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

interface Rule {
  readonly selector: string;
  readonly declarations: ReadonlyMap<string, string>;
}

export type Shown = "shown" | "hidden in its place" | "gone";

const COMMENT = /\/\*[\s\S]*?\*\//g;
const UI = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function endOfBlock(css: string, open: number): number {
  let depth = 0;
  for (let at = open; at < css.length; at++) {
    if (css[at] === "{") depth++;
    else if (css[at] === "}" && --depth === 0) return at;
  }
  return css.length;
}

function declarationsOf(block: string): Map<string, string> {
  const declarations = new Map<string, string>();
  for (const declaration of block.split(";")) {
    const colon = declaration.indexOf(":");
    if (colon < 0) continue;
    const property = declaration.slice(0, colon).trim();
    declarations.set(
      property,
      declaration
        .slice(colon + 1)
        .trim()
        .replace(/\s+/g, " "),
    );
  }
  return declarations;
}

function topLevelRulesOf(css: string): Rule[] {
  const text = css.replace(COMMENT, "");
  const rules: Rule[] = [];
  let at = 0;
  for (let open = text.indexOf("{"); open >= 0; open = text.indexOf("{", at)) {
    const selector = text.slice(at, open).trim();
    const close = endOfBlock(text, open);
    if (!selector.startsWith("@")) {
      rules.push({ selector, declarations: declarationsOf(text.slice(open + 1, close)) });
    }
    at = close + 1;
  }
  return rules;
}

export function appStyles(...files: readonly string[]) {
  const rules = files.flatMap((file) => topLevelRulesOf(readFileSync(resolve(UI, file), "utf8")));
  const declared = (element: Element, property: string): string[] =>
    rules.flatMap(({ selector, declarations }) => {
      const value = declarations.get(property);
      const matched = value !== undefined && !selector.includes("::");
      return matched && [...element.ownerDocument.querySelectorAll(selector)].includes(element)
        ? [value]
        : [];
    });
  const onItOrAbove = (element: Element, property: string, value: string): boolean => {
    for (let at: Element | null = element; at; at = at.parentElement) {
      if (declared(at, property).includes(value)) return true;
    }
    return false;
  };
  return {
    declared,
    shown(element: Element): Shown {
      if (onItOrAbove(element, "display", "none")) return "gone";
      if (onItOrAbove(element, "visibility", "hidden")) return "hidden in its place";
      return "shown";
    },
  };
}
