import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readDraft, writeDraft } from "../../src/core/draft-file.ts";
import type { Script } from "../../src/core/model.ts";
import { setFileTimes } from "./trial.ts";

const TRIAL_BOOKMARK = "trial-bookmark";
const TRIAL_NOTE = "trial-note";
const WORD = /\p{L}[\p{L}\p{N}'’]*/u;

export function bookmarked(script: Script): Script {
  const at = script.elements.findIndex(({ text }) => WORD.test(text));
  const word = at < 0 ? null : (script.elements[at]?.text.match(WORD) ?? null);
  if (!word || word.index === undefined) return script;
  const start = word.index;
  return {
    ...script,
    annotations: {
      list: [
        { id: TRIAL_BOOKMARK, kind: "bookmark" },
        { id: TRIAL_NOTE, kind: "note", text: "Quartz private" },
      ],
      anchors: script.elements.map((_, i) =>
        i === at
          ? [
              [start, start + word[0].length, TRIAL_BOOKMARK],
              [start, start + word[0].length, TRIAL_NOTE],
            ]
          : [],
      ),
    },
  };
}

export function bookmarkEveryDraft(library: string): void {
  for (const project of readdirSync(library, { withFileTypes: true })) {
    if (!project.isDirectory() || project.name.startsWith(".")) continue;
    const drafts = join(library, project.name, "drafts");
    for (const file of readdirSync(drafts).filter((name) => name.endsWith(".tir"))) {
      const read = readDraft(readFileSync(join(drafts, file), "utf8"));
      if (!read.ok) throw new Error(`${project.name}/${file}: ${read.error}`);
      writeFileSync(join(drafts, file), writeDraft(bookmarked(read.script)));
    }
    setFileTimes(join(library, project.name));
  }
}
