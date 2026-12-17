import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readDraft, writeDraft } from "../../src/core/draft-file.ts";
import { bookmarked } from "./bookmarked.ts";
import { runFolder } from "./capture.ts";
import { BEFORE_EXPORTS } from "./flows/drafts.ts";

function capturedFiles(run: string): Set<string> {
  const files = new Set<string>();
  function visit(folder: string) {
    for (const entry of readdirSync(join(run, folder), { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) visit(path);
      else files.add(path);
    }
  }
  for (const step of readdirSync(run, { withFileTypes: true })) {
    if (step.isDirectory()) visit(join(step.name, "files"));
  }
  return files;
}

export function compareBookmarked(plainName: string, markedName: string): number {
  const plain = runFolder(plainName);
  const marked = runFolder(markedName);
  const files = capturedFiles(plain);
  const remaining = capturedFiles(marked);
  for (const path of files) {
    if (!remaining.delete(path)) throw new Error(`Missing from ${markedName}: ${path}`);
  }
  for (const path of remaining) throw new Error(`Unexpected in ${markedName}: ${path}`);

  let drafts = 0;
  for (const path of files) {
    const before = join(plain, path);
    const after = join(marked, path);
    if (!path.endsWith(".tir")) {
      if (!readFileSync(before).equals(readFileSync(after)))
        throw new Error(`Changed file: ${path}`);
      continue;
    }
    const read = readDraft(readFileSync(before, "utf8"));
    if (!read.ok) throw new Error(`${path}: ${read.error}`);
    if (read.script.annotations) throw new Error(`Expected a plain draft: ${path}`);
    const prefix = read.script.elements[0]?.text.startsWith(BEFORE_EXPORTS)
      ? BEFORE_EXPORTS.length
      : 0;
    const expected = bookmarked(read.script, prefix);
    if (readFileSync(after, "utf8") !== writeDraft(expected)) {
      throw new Error(`Draft or annotations differ from expected: ${path}`);
    }
    if (expected.annotations) drafts++;
  }
  if (!drafts) throw new Error("No drafts with words to check.");
  return drafts;
}
