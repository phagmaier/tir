import { button, el } from "./dom.ts";

export interface SyncBannerSide {
  load(): void;
  hiddenWithFocus(): void;
}

export class SyncBanner {
  readonly element = el("div");
  private readonly words = el("p");
  private readonly load = button("btn primary", "Load");
  private readonly side: SyncBannerSide;

  constructor(side: SyncBannerSide) {
    const { element, words, load } = this;
    this.side = side;
    element.id = "sync-banner";
    element.setAttribute("role", "region");
    element.setAttribute("aria-label", "Changes from your other computer");
    element.hidden = true;
    words.setAttribute("role", "status");
    load.addEventListener("click", () => side.load());
    element.append(words, load);
    document.body.append(element);
  }

  show(words: string | null): void {
    if (words === null) this.hide();
    else this.say(words);
  }

  private say(words: string): void {
    if (this.words.textContent !== words) this.words.textContent = words;
    this.element.hidden = false;
  }

  private hide(): void {
    const { element, words } = this;
    if (element.hidden) return;
    const hadFocus = element.contains(document.activeElement);
    element.hidden = true;
    words.textContent = "";
    if (hadFocus) this.side.hiddenWithFocus();
  }

  set waiting(on: boolean) {
    this.load.disabled = on;
  }
}
