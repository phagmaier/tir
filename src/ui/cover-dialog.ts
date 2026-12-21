import { COVERS, type Cover, coverOf } from "../core/covers.ts";
import { choice, choiceGroup } from "./choices.ts";
import { largeCover, showLargeArtwork, thumbnail } from "./cover.ts";
import type { Dialog } from "./dialog.ts";
import { el } from "./dom.ts";
import type { Project } from "./library.ts";

const COVER_NAMES: Readonly<Record<Cover, string>> = {
  road: "Road",
  lighthouse: "Lighthouse",
  cinema: "Cinema",
  desert: "Desert",
  bridge: "Bridge",
  mountain: "Mountain",
  fairground: "Fairground",
  forest: "Forest",
};

export function askForCover(
  dialog: Dialog,
  { info, folder }: Project,
  confirmed: (cover: Cover) => void,
): void {
  const current = coverOf(info, folder);
  let chosen = current;
  const explanation = el(
    "p",
    "",
    `Choose the illustration for “${info.name}” in Projects. It never appears on the title page or in exports.`,
  );
  explanation.id = "cover-explanation";
  const preview = largeCover(current, info.name);
  const choices = choiceGroup("Cover");
  for (const cover of COVERS) {
    const { label, radio } = choice(
      "cover",
      COVER_NAMES[cover],
      cover === current ? "Current" : "",
    );
    radio.after(thumbnail(cover));
    radio.checked = cover === current;
    radio.addEventListener("change", () => {
      chosen = cover;
      showLargeArtwork(preview, cover);
      confirm.disabled = cover === current;
    });
    choices.append(label);
  }
  const picker = el("div", "cover-picker");
  picker.append(preview, choices);
  const { confirm } = dialog.ask({
    title: "Change cover",
    describedBy: explanation.id,
    content: [explanation, picker],
    confirm: "Change cover",
    focus: () => choices.querySelector("input:checked") as HTMLInputElement,
    submitted: () => {
      dialog.close();
      confirmed(chosen);
    },
  });
  confirm.disabled = true;
}
