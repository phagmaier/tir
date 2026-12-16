import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ProjectInfo } from "../../src/core/model.ts";
import {
  copyOf,
  renameCheckpoint,
  withActiveDraft,
  withDraftRenamed,
  withNewDraft,
  withoutDraft,
  writeProject,
} from "../../src/core/project-file.ts";
import type { VersionList } from "../../src/ui/draft-menu.ts";
import { draftTexts } from "../../src/ui/draft-texts.ts";
import type { Page } from "../inspector.ts";
import { LIBRARY, SALT_LINE, scene, TIDE_LINE } from "./library.ts";
import { FILE_TIME, TRIAL } from "./trial.ts";

type Outcome =
  | { readonly ok: unknown }
  | { readonly failed: string; readonly kind: unknown; readonly type: string };

interface Listing {
  readonly projects: readonly { readonly folder: string; readonly version: string }[];
}

interface Recorded {
  readonly step: string;
  readonly command: string;
  readonly outcome: unknown;
}

const HARBOUR: ProjectInfo = {
  name: "Harbour",
  id: "trial-harbour",
  activeDraft: "First Draft.tir",
  drafts: [{ name: "First Draft", file: "First Draft.tir", id: "trial-harbour-first" }],
};
const HARBOUR_SCRIPT = scene("EXT. HARBOUR WALL - DAWN", "Gulls.");
const TIDE_EDIT = scene("INT. CELLAR - DAY", "Dust settles.");
const TIDE_ELSEWHERE = scene("INT. CELLAR - NIGHT", "Someone else wrote this.");
const TIDE_DRAFT = TIDE_LINE.info.activeDraft;

function masked(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(masked);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => {
      if (key === "edited" && typeof inner === "object" && inner !== null) {
        return [
          key,
          Object.fromEntries(
            Object.entries(inner).map(([file, time]) => [
              file,
              time === FILE_TIME.getTime() ? "at reset" : "since reset",
            ]),
          ),
        ];
      }
      if ((key === "version" || key === "backedUp") && inner) return [key, "varies"];
      if (key === "listing" || key === "date") return [key, "varies"];
      return [key, masked(inner)];
    }),
  );
}

class Probe {
  readonly outcomes: Recorded[] = [];
  private readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  async run<T>(step: string, command: string, args?: object): Promise<T | undefined> {
    const outcome = await this.page.evaluate<Outcome>(`(async () => {
      const { call } = await import("/src/ui/ipc.ts");
      const { errorMessage } = await import("/src/ui/messages.ts");
      try {
        return { ok: (await call(${JSON.stringify(command)}, ${JSON.stringify(args)})) ?? null };
      } catch (error) {
        return {
          failed: errorMessage(error),
          kind: error?.kind ?? null,
          type: error?.constructor?.name ?? typeof error,
        };
      }
    })()`);
    this.outcomes.push({ step, command, outcome: masked(outcome) });
    return "ok" in outcome ? (outcome.ok as T) : undefined;
  }
}

export async function runCommands(page: Page): Promise<readonly Recorded[]> {
  const probe = new Probe(page);
  const tide = { folder: TIDE_LINE.folder, draft: TIDE_DRAFT };
  const harbour = { folder: HARBOUR.name };
  const tideProject = writeProject(TIDE_LINE.info);
  const harbourTexts = draftTexts(HARBOUR_SCRIPT);
  const tideTexts = draftTexts(TIDE_EDIT);

  await probe.run("settings", "read_settings");
  await probe.run("listing", "list_library");
  await probe.run("place", "library_place");
  await probe.run("count pages", "read_draft", tide);
  await probe.run("open", "open_draft", tide);
  await probe.run("save", "write_draft", { ...tide, text: tideTexts.draft, copy: tideTexts.copy });
  await probe.run("same copy", "reconcile_copy", { ...tide, copy: tideTexts.copy });

  const created = writeProject(HARBOUR);
  await probe.run("create project", "create_project", {
    ...harbour,
    project: created,
    draft: HARBOUR.activeDraft,
    text: harbourTexts.draft,
    copy: harbourTexts.copy,
  });
  const firstFiles = [HARBOUR.activeDraft, copyOf(HARBOUR.activeDraft)];
  const added = withNewDraft(
    HARBOUR,
    { name: "Second Draft", id: "trial-harbour-second" },
    firstFiles,
  );
  const withSecond = writeProject(added.project);
  await probe.run("add draft", "create_draft", {
    ...harbour,
    draft: added.file,
    text: harbourTexts.draft,
    copy: harbourTexts.copy,
    was: created,
    project: withSecond,
  });
  const files = [...firstFiles, added.file, copyOf(added.file)];
  const activated = withActiveDraft(added.project, added.file);
  const withActive = writeProject(activated);
  await probe.run("activate draft", "write_project", {
    ...harbour,
    was: withSecond,
    project: withActive,
  });
  const renamed = withDraftRenamed(activated, added.file, "Rewrite", files);
  const checkpoint = renameCheckpoint(activated, added.file, renamed.file, files);
  const withRenamed = writeProject(renamed.project);
  await probe.run("rename draft", "rename_draft", {
    ...harbour,
    draft: added.file,
    to: renamed.file,
    was: withActive,
    project: withRenamed,
    checkpoint: { file: checkpoint.file, project: writeProject(checkpoint.project) },
  });
  const withoutRewrite = writeProject(withoutDraft(renamed.project, renamed.file));
  await probe.run("delete draft", "delete_draft", {
    ...harbour,
    draft: renamed.file,
    was: withRenamed,
    project: withoutRewrite,
  });
  await probe.run("rename project", "rename_project", {
    ...harbour,
    to: "Harbour Lights",
    was: withoutRewrite,
    project: writeProject({
      ...withoutDraft(renamed.project, renamed.file),
      name: "Harbour Lights",
    }),
  });
  const listing = await probe.run<Listing>("listing again", "list_library");
  const lights = listing?.projects.find((project) => project.folder === "Harbour Lights");
  await probe.run("delete project", "delete_project", {
    folder: "Harbour Lights",
    version: lights?.version ?? "",
  });
  await probe.run("add word", "add_to_dictionary", { word: "Quinn" });
  await probe.run("dictionary", "read_dictionary");
  await probe.run("backup", "backup_status");
  await probe.run("coverage", "backup_of", tide);

  await probe.run("record locally", "back_up_now");
  const recorded = await probe.run<VersionList>("earlier versions", "list_versions", {
    folder: SALT_LINE.folder,
    draft: SALT_LINE.info.activeDraft,
  });
  if (!recorded?.versions.length) throw new Error("No First Draft recording to read.");
  await probe.run("latest version", "read_version", { listing: recorded.listing, index: 0 });

  await probe.run("library in settings", "write_settings", {
    text: JSON.stringify({ format: "tir-settings", version: 1, library: join(TRIAL, "elsewhere") }),
  });
  await probe.run("folder outside", "read_draft", { folder: "..", draft: TIDE_DRAFT });
  await probe.run("missing draft", "read_draft", { ...tide, draft: "Gone.tir" });
  await probe.run("taken folder", "create_project", {
    folder: TIDE_LINE.folder,
    project: tideProject,
    draft: TIDE_DRAFT,
    text: tideTexts.draft,
    copy: tideTexts.copy,
  });
  await probe.run("stale project", "write_project", {
    folder: TIDE_LINE.folder,
    was: "{}",
    project: tideProject,
  });
  await probe.run("unopened copy", "reconcile_copy", {
    folder: SALT_LINE.folder,
    draft: "Second Draft.tir",
    copy: tideTexts.copy,
  });
  await probe.run("stale version", "delete_project", { folder: TIDE_LINE.folder, version: "0" });
  writeFileSync(
    join(TRIAL, LIBRARY, TIDE_LINE.folder, "drafts", TIDE_DRAFT),
    draftTexts(TIDE_ELSEWHERE).draft,
  );
  await probe.run("changed draft", "write_draft", {
    ...tide,
    text: tideTexts.draft,
    copy: tideTexts.copy,
  });
  return probe.outcomes;
}
