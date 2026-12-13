import type { LeftOutKind } from "../core/import-report.ts";
import { type ImportSummary, importSummary } from "../core/import-summary.ts";
import type { TitleField } from "../core/model.ts";
import { draftName } from "../core/project-file.ts";
import type { Dialog } from "./dialog.ts";
import { el, icon } from "./dom.ts";
import { counted } from "./messages.ts";
import type { ScriptImport } from "./projects.ts";
import { importTarget, inFolder, pagesText, repeated } from "./projects-list.ts";
import type { Place } from "./saving.ts";

const LEFT_OUT: Record<LeftOutKind, string> = {
  note: "Note",
  boneyard: "Boneyard",
  section: "Section",
  synopsis: "Synopsis",
  sceneNumber: "Scene number",
  titlePageField: "Title page field",
  scriptNote: "Script note",
  revision: "Revision marks (text kept)",
  elementType: "Element type (text kept as Action)",
  layout: "Layout",
  formatting: "Formatting",
};

const TITLE_PAGE: Record<TitleField, string> = {
  title: "Title",
  credit: "Credit",
  authors: "Author",
  source: "Source",
  contact: "Contact",
  draftDate: "Draft date",
};

function choice(title: string, detail: string) {
  const radio = el("input");
  radio.type = "radio";
  radio.name = "import-destination";
  const label = el("label");
  const text = el("span");
  text.append(el("b", "", title), el("small", "", detail));
  label.append(radio, text);
  return { label, radio };
}

function pickedFile(source: ScriptImport): HTMLElement {
  const file = el("div", "import-file");
  file.innerHTML = icon("file", 15);
  const fileName = el("div", "", source.fileName);
  fileName.append(el("small", "", source.format === "fdx" ? "Final Draft file" : "Fountain file"));
  file.append(fileName);
  return file;
}

function addingChoice(source: ScriptImport, open: string | null) {
  const { label, radio } = choice(
    "As a new draft of a project",
    `Draft name: “${source.draftName}”`,
  );
  const target = el("select");
  target.setAttribute("aria-label", "Project");
  target.disabled = true;
  const shared = repeated(source.targets.map((project) => project.info.name));
  source.targets.forEach((project, i) => {
    const { name } = project.info;
    const option = el("option", "", shared[i] ? `${name} (${inFolder(project.folder)})` : name);
    option.value = project.folder;
    target.append(option);
  });
  target.value = importTarget(source.targets, open);
  const field = el("div", "import-target");
  field.innerHTML = icon("down", 14);
  field.prepend(target);
  const card = el("div");
  card.append(label, field);
  return { card, radio, target };
}

export function askWhereItGoes(
  dialog: Dialog,
  source: ScriptImport,
  open: string | null,
  chosen: (folder: string | null) => void,
): void {
  const choices = el("div", "import-choices");
  choices.setAttribute("role", "radiogroup");
  choices.setAttribute("aria-label", "Where it goes");
  const create = choice("As a new project", `“${source.projectName}”`);
  create.radio.checked = true;
  const newProjectCard = el("div");
  newProjectCard.append(create.label);
  choices.append(newProjectCard);
  const adding = source.targets.length > 0 ? addingChoice(source, open) : null;
  if (adding) {
    choices.append(adding.card);
    choices.addEventListener("change", () => {
      adding.target.disabled = !adding.radio.checked;
    });
  }

  const note = el("div", "import-note");
  note.innerHTML = icon("info", 15);
  note.append(
    "Tir makes its own copy in your library. The file you picked is never changed, moved or deleted.",
  );
  dialog.ask({
    title: "Import a script",
    content: [pickedFile(source), choices, note],
    confirm: "Import",
    focus: () => create.radio,
    submitted: () => {
      dialog.close();
      chosen(adding?.radio.checked ? adding.target.value : null);
    },
  });
}

function summaryList({ pages, scenes, characters, titlePage }: ImportSummary): HTMLElement {
  const summary = el("dl", "import-summary");
  summary.append(
    el("dt", "", "Script"),
    el(
      "dd",
      "",
      `${pagesText(pages)}, ${counted(scenes, "scene")}, ${counted(characters, "character")}`,
    ),
    el("dt", "", "Title page"),
    el("dd", "", titlePage.map((field) => TITLE_PAGE[field]).join(", ") || "None"),
  );
  return summary;
}

function leftOutList({ leftOut }: ImportSummary): HTMLElement {
  if (leftOut.length === 0) return el("p", "", "Nothing was left out.");
  const omissions = el("div", "import-omissions");
  const list = el("ul");
  for (const { kind, text, page } of leftOut) {
    const li = el("li");
    li.append(el("b", "", LEFT_OUT[kind]));
    if (text) li.append(": ", el("span", "import-omission-text", text));
    if (page !== null) li.append(` (on page ${page})`);
    list.append(li);
  }
  omissions.append(
    el("div", "import-omission-heading", "Left out, because Tir doesn't keep them:"),
    list,
  );
  return omissions;
}

export function reportImport(
  dialog: Dialog,
  source: ScriptImport,
  { project, file }: Place,
  folder: string | null,
  openIt: () => void,
): void {
  const name = draftName(project.info, file) ?? file;
  const destination =
    folder === null
      ? `a new project, “${project.info.name}”`
      : `a new draft, “${name}”, in “${project.info.name}”`;
  const summary = importSummary(source);
  dialog.ask({
    title: "Imported",
    content: [
      el("p", "", `${source.fileName} is now ${destination}.`),
      summaryList(summary),
      leftOutList(summary),
    ],
    confirm: "Open it",
    dismiss: "Done",
    focus: ({ confirm }) => confirm,
    submitted: () => {
      dialog.close();
      openIt();
    },
  });
}
