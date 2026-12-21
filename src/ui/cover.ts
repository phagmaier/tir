import { type Cover, coverOf } from "../core/covers.ts";
import { LARGE_ARTWORK, THUMBNAIL_ARTWORK } from "./cover-artwork.ts";
import { coverFaceHolds } from "./cover-face.ts";
import { el, icon } from "./dom.ts";
import type { Project } from "./library.ts";

const COVER_FACE = '460 16px "Newsreader"';
const LETTERING_SIZES_AS_PERCENT_OF_WIDTH = [10, 8, 7, 6];
const LETTERING_SHARE_OF_HEIGHT = 0.22;

export function unreadableCover(): HTMLElement {
  const dom = coverFrame("cover unreadable");
  dom.innerHTML = icon("file", 16);
  return dom;
}

export function thumbnailOf({ info, folder }: Project): HTMLElement {
  return thumbnail(coverOf(info, folder));
}

export function largeCoverOf({ info, folder }: Project): HTMLElement {
  return largeCover(coverOf(info, folder), info.name);
}

export function thumbnail(cover: Cover): HTMLElement {
  const dom = coverFrame();
  dom.style.backgroundImage = `url("${THUMBNAIL_ARTWORK[cover]}")`;
  return dom;
}

export function largeCover(cover: Cover, name: string): HTMLElement {
  const dom = coverFrame();
  showLargeArtwork(dom, cover);
  if (coverFaceHolds(name)) void letter(dom, name);
  return dom;
}

export function showLargeArtwork(dom: HTMLElement, cover: Cover): void {
  dom.style.backgroundImage = `url("${LARGE_ARTWORK[cover]}")`;
}

function coverFrame(className = "cover"): HTMLElement {
  const dom = el("div", className);
  dom.setAttribute("aria-hidden", "true");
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
