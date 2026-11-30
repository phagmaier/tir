/**
 * The banner over the draft on screen when the other computer changed it
 * while the writer is working in it here (brief, "Saving and backup";
 * `sync.ts`). It is not modal: the writer can keep writing, and Load brings
 * the other computer's version in. A region of its own for F6 while it
 * shows (`desk.ts`), from which Esc goes back to the script. Its words are
 * `backup.ts`'s.
 */
export class SyncBanner {
  readonly element = document.createElement("div");
  private readonly text = document.createElement("p");
  private readonly button = document.createElement("button");

  constructor(load: () => void) {
    const { element, text, button } = this;
    element.id = "sync-banner";
    element.setAttribute("role", "region");
    element.setAttribute("aria-label", "Changes from your other computer");
    element.hidden = true;
    // Said once as it appears, without taking focus from the script.
    text.setAttribute("role", "status");
    button.type = "button";
    button.className = "btn primary";
    button.textContent = "Load";
    button.addEventListener("click", load);
    element.append(text, button);
    document.body.append(element);
  }

  /** Shows `words`, or hides the banner with null. */
  show(words: string | null): void {
    const { element, text } = this;
    if (words === null) {
      if (element.hidden) return;
      // Focus on Load goes back to the script rather than to nowhere.
      const had = element.contains(document.activeElement);
      element.hidden = true;
      text.textContent = "";
      if (had) this.onHidden?.();
      return;
    }
    if (text.textContent !== words) text.textContent = words;
    element.hidden = false;
  }

  /** Called when the banner hides while it has focus. */
  onHidden: (() => void) | null = null;

  /** Load waits while Tir brings the changes in. */
  set waiting(on: boolean) {
    this.button.disabled = on;
  }
}
