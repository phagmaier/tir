import { COVERS, type Cover, coverFor } from "../core/covers.ts";
import { projectIdentity } from "../core/project-file.ts";
import { LARGE_ARTWORK, THUMBNAIL_ARTWORK } from "./cover-artwork.ts";
import { coverFaceHolds } from "./cover-face.ts";
import { el } from "./dom.ts";
import type { Project } from "./library.ts";

const COVER_FACE = '460 16px "Newsreader"';
const LETTERING_SIZES_AS_PERCENT_OF_WIDTH = [10, 8, 7, 6];
const LETTERING_SHARE_OF_HEIGHT = 0.22;

export function blankCover(): HTMLElement {
  const dom = el("div", "cover");
  dom.setAttribute("aria-hidden", "true");
  return dom;
}

export function thumbnailOf(project: Project): HTMLElement {
  return coverWith(THUMBNAIL_ARTWORK, project);
}

export function largeCoverOf(project: Project): HTMLElement {
  const dom = coverWith(LARGE_ARTWORK, project);
  if (coverFaceHolds(project.info.name)) void letter(dom, project.info.name);
  return dom;
}

function coverWith(
  artwork: Readonly<Record<Cover, string>>,
  { info, folder }: Project,
): HTMLElement {
  const dom = blankCover();
  const file = artwork[coverFor(projectIdentity(info, folder), COVERS)];
  dom.style.backgroundImage = `url("${file}")`;
  return dom;
}

async function letter(cover: HTMLElement, name: string): Promise<void> {
  const loaded = await document.fonts.load(COVER_FACE).catch(() => []);
  if (loaded.length === 0) return;
  const lettering = el("span", "lettering", name);
  cover.append(lettering);
  new ResizeObserver(() => fitLettering(lettering, cover)).observe(cover);
}

function fitLettering(lettering: HTMLElement, cover: HTMLElement): void {
  const room = cover.offsetHeight * LETTERING_SHARE_OF_HEIGHT;
  lettering.hidden = false;
  for (const size of LETTERING_SIZES_AS_PERCENT_OF_WIDTH) {
    lettering.style.setProperty("--lettering-size", String(size));
    if (lettering.offsetHeight <= room) return;
  }
  lettering.hidden = true;
}
