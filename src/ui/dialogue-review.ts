import { type Speaker, type Speech, speakersIn } from "../core/dialogue.ts";
import { capitals } from "../core/format.ts";
import type { Element } from "../core/model.ts";
import { button, el, icon } from "./dom.ts";
import type { Projection } from "./projection.ts";
import { scrollByKey } from "./scroll-by-key.ts";

function speechRow(elements: readonly Element[], speech: Speech): HTMLLIElement {
  const row = el("li", "speech");
  const place = el("div", "speech-place");
  if (speech.scene !== null) place.append(el("span", "", `Scene ${speech.scene}`));
  place.append(el("span", "pg", `p. ${speech.page}`));
  const text = el("div", "speech-text");
  text.append(el("strong", "", capitals((elements[speech.cue] as Element).text)));
  let body = "";
  for (let i = speech.cue + 1; i < speech.end; i++) body += `\n${(elements[i] as Element).text}`;
  text.append(body);
  row.append(place, text);
  if (speech.dualWith) row.append(el("div", "speech-dual", `dual with ${speech.dualWith}`));
  return row;
}

export class DialogueReview {
  readonly dom = el("div", "dialogue-review");
  private readonly list = el("ol", "dialogue-list");
  private readonly back = button("back-to-speakers");
  private readonly name = el("span");
  private readonly none = el("p", "scenes-none");
  private chosen: Pick<Speaker, "key" | "name"> | undefined;
  private readonly trigger: HTMLButtonElement;
  private readonly projection: Projection;
  private collapsed = false;
  private pending = false;

  constructor(sidebar: HTMLElement, trigger: HTMLButtonElement, projection: Projection) {
    this.trigger = trigger;
    this.projection = projection;
    this.back.innerHTML = icon("left", 16);
    this.back.append(this.name);
    this.back.addEventListener("click", () => this.leaveSpeaker());
    this.list.tabIndex = -1;
    this.dom.append(this.back, this.none, this.list);
    this.dom.addEventListener("keydown", (event) => scrollByKey(this.list, event));
    new ResizeObserver(([size]) => {
      this.collapsed = size?.contentRect.width === 0;
      if (!this.collapsed && this.pending) this.show();
    }).observe(sidebar);
  }

  get reading(): boolean {
    return !!this.chosen;
  }

  hide(): void {
    this.dom.hidden = true;
    this.pending = false;
    this.list.replaceChildren();
  }

  update(): void {
    if (this.dom.hidden || this.pending) return;
    if (this.collapsed) {
      this.pending = true;
      this.list.replaceChildren();
    } else {
      this.show();
    }
  }

  show(focus?: string): void {
    this.dom.hidden = false;
    this.pending = false;
    const { map } = this.projection;
    const speakers = speakersIn(map);
    this.none.textContent = speakers.length
      ? "No speeches for this speaker"
      : "No dialogue in this draft";
    this.back.hidden = !this.chosen;
    const active = document.activeElement;
    if (active instanceof HTMLButtonElement && this.list.contains(active)) {
      focus = active.dataset.speaker;
    }
    this.list.replaceChildren();
    if (this.chosen) {
      const speaker = speakers.find(({ key }) => key === this.chosen?.key);
      if (speaker) this.chosen = { key: speaker.key, name: speaker.name };
      this.name.textContent = this.chosen.name;
      this.back.title = `Back to speakers from ${this.chosen.name}`;
      this.back.setAttribute("aria-label", this.back.title);
      this.none.hidden = !!speaker;
      if (speaker) {
        for (const speech of speaker.speeches) this.list.append(speechRow(map.elements, speech));
      }
      return;
    }
    this.none.hidden = speakers.length > 0;
    let target: HTMLButtonElement | undefined;
    for (const speaker of speakers) {
      const item = el("li");
      const row = button("speaker");
      row.dataset.speaker = speaker.key;
      const count = speaker.speeches.length;
      const unit = count === 1 ? "speech" : "speeches";
      row.setAttribute("aria-label", `${speaker.name}, ${count} ${unit}`);
      row.append(el("span", "", speaker.name), el("span", "", String(count)));
      row.addEventListener("click", () => {
        this.chosen = { key: speaker.key, name: speaker.name };
        this.show();
        this.list.scrollTop = 0;
        this.back.focus();
      });
      if (speaker.key === focus) target = row;
      item.append(row);
      this.list.append(item);
    }
    if (focus) (target ?? this.trigger).focus();
  }

  leaveSpeaker(): void {
    const previous = this.chosen?.key;
    this.chosen = undefined;
    this.show(previous);
  }
}
