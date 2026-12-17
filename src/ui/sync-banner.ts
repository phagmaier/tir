import { button, el } from "./dom.ts";
import { scrollByKey } from "./scroll-by-key.ts";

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
    words.addEventListener("keydown", (event) => scrollByKey(words, event));
    new ResizeObserver(() => this.updateTabStop()).observe(words);
    load.addEventListener("click", () => side.load());
    element.append(words, load);
    document.body.append(element);
  }

  show(words: string | null): void {
    if (words === null) this.hide();
    else this.say(words);
  }

  private say(words: string): void {
    if (this.words.textContent === words && !this.element.hidden) return;
    this.words.textContent = words;
    this.words.scrollTop = 0;
    this.element.hidden = false;
    this.updateTabStop();
  }

  private updateTabStop(): void {
    const { words, load } = this;
    if (words.scrollHeight > words.clientHeight) {
      if (words.tabIndex !== 0) words.tabIndex = 0;
    } else if (words === document.activeElement && load.disabled) {
      words.tabIndex = -1;
    } else {
      if (words === document.activeElement) load.focus();
      words.removeAttribute("tabindex");
    }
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
    if (!on && this.words.getAttribute("tabindex") === "-1") this.updateTabStop();
  }
}
