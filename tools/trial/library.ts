import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newTitlePage, type ProjectInfo, type Script } from "../../src/core/model.ts";
import { copyOf, writeProject } from "../../src/core/project-file.ts";
import { DEFAULT_SETTINGS, type Theme, writeSettings } from "../../src/core/settings.ts";
import { draftTexts } from "../../src/ui/draft-texts.ts";

export const LIBRARY = "Screenplays";
export const SETTINGS = "settings.json";

export interface TrialProject {
  readonly folder: string;
  readonly info: ProjectInfo;
  readonly scripts: Readonly<Record<string, Script>>;
}

export function scene(heading: string, action: string): Script {
  return {
    titlePage: newTitlePage(),
    elements: [
      { type: "sceneHeading", text: heading },
      { type: "action", text: action },
      { type: "character", text: "MARA" },
      { type: "dialogue", text: "The tide is wrong tonight." },
    ],
  };
}

export const SALT_LINE: TrialProject = {
  folder: "Salt Line",
  info: {
    name: "Salt Line",
    id: "trial-salt-line",
    activeDraft: "First Draft.tir",
    drafts: [
      { name: "First Draft", file: "First Draft.tir", id: "trial-salt-line-first" },
      { name: "Second Draft", file: "Second Draft.tir", id: "trial-salt-line-second" },
    ],
  },
  scripts: {
    "First Draft.tir": scene("INT. HARBOUR OFFICE - NIGHT", "The bell rings."),
    "Second Draft.tir": scene("EXT. PLATFORM - DAY", "Rain on the rails."),
  },
};

export const TIDE_LINE: TrialProject = {
  folder: "Tide Line",
  info: {
    name: "Tide Line",
    activeDraft: "First Draft.tir",
    drafts: [{ name: "First Draft", file: "First Draft.tir" }],
  },
  scripts: { "First Draft.tir": scene("INT. CELLAR - DAY", "Dust.") },
};

export function writeProjectFolder(library: string, project: TrialProject): void {
  const folder = join(library, project.folder);
  const drafts = join(folder, "drafts");
  mkdirSync(drafts, { recursive: true });
  writeFileSync(join(folder, "project.json"), writeProject(project.info));
  for (const [file, script] of Object.entries(project.scripts)) {
    const { draft, copy } = draftTexts(script);
    writeFileSync(join(drafts, file), draft);
    writeFileSync(join(drafts, copyOf(file)), copy);
  }
}

export function writeTrialSettings(trial: string, project: string): void {
  writeFileSync(join(trial, SETTINGS), writeSettings({ ...DEFAULT_SETTINGS, project }));
}

export function setTrialTheme(trial: string, theme: Theme): void {
  const file = join(trial, SETTINGS);
  const settings = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  writeFileSync(file, `${JSON.stringify({ ...settings, theme }, null, 2)}\n`);
}
