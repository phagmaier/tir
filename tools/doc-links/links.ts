import { dirname, join } from "node:path/posix";

export interface Docs {
  readonly read: (file: string) => string;
  readonly exists: (path: string) => boolean;
}

export interface BrokenLink {
  readonly file: string;
  readonly line: number;
  readonly target: string;
  readonly missing: "file" | "heading";
}

interface Line {
  readonly text: string;
  readonly line: number;
}

const FENCE = /^\s*```/;
const HEADING = /^#{1,6}\s+(.+?)(?:\s+#+)?\s*$/;
const LINK = /!?\[[^\]]*\]\(([^)\s]+)\)/g;
const CODE_SPAN = /`[^`]*`/g;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const DROPPED_FROM_ANCHORS = /[^\p{L}\p{M}\p{N}\p{Pc} -]/gu;

function linesOutsideFences(markdown: string): Line[] {
  const lines: Line[] = [];
  let fenced = false;
  for (const [index, text] of markdown.split("\n").entries()) {
    if (FENCE.test(text)) fenced = !fenced;
    else if (!fenced) lines.push({ text, line: index + 1 });
  }
  return lines;
}

export function headingAnchors(markdown: string): Set<string> {
  const repeats = new Map<string, number>();
  for (const { text } of linesOutsideFences(markdown)) {
    const heading = HEADING.exec(text)?.[1];
    if (heading === undefined) continue;
    const named = heading.toLowerCase().replace(DROPPED_FROM_ANCHORS, "").replaceAll(" ", "-");
    let anchor = named;
    while (repeats.has(anchor)) {
      const earlier = (repeats.get(named) ?? 0) + 1;
      repeats.set(named, earlier);
      anchor = `${named}-${earlier}`;
    }
    repeats.set(anchor, 0);
  }
  return new Set(repeats.keys());
}

export function linksIn(markdown: string): { line: number; target: string }[] {
  return linesOutsideFences(markdown).flatMap(({ text, line }) =>
    Array.from(text.replace(CODE_SPAN, "").matchAll(LINK), (match) => ({
      line,
      target: match[1] as string,
    })),
  );
}

export function brokenLinks(files: readonly string[], docs: Docs): BrokenLink[] {
  const anchorsByFile = new Map<string, Set<string>>();
  const anchorsOf = (file: string) => {
    const known = anchorsByFile.get(file);
    if (known !== undefined) return known;
    const anchors = headingAnchors(docs.read(file));
    anchorsByFile.set(file, anchors);
    return anchors;
  };
  return files.flatMap((file) =>
    linksIn(docs.read(file)).flatMap(({ line, target }): BrokenLink[] => {
      if (SCHEME.test(target)) return [];
      const [address = "", fragment] = target.split("#", 2);
      const path = address.split("?", 1)[0] as string;
      const destination = path === "" ? file : join(dirname(file), path);
      if (!docs.exists(destination)) return [{ file, line, target, missing: "file" }];
      if (fragment === undefined || !destination.endsWith(".md")) return [];
      return anchorsOf(destination).has(fragment)
        ? []
        : [{ file, line, target, missing: "heading" }];
    }),
  );
}
