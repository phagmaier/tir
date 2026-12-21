import { isHistoryTransaction } from "prosemirror-history";
import type { Transaction } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import {
  reviewCue,
  type Speaker,
  type Speech,
  speakersIn,
  speechInScene,
  spokenBy,
  surroundingText,
} from "../core/dialogue.ts";
import { capitals, type SpeechRange } from "../core/format.ts";
import type { Element } from "../core/model.ts";
import type { ScriptMap } from "../core/script-map.ts";
import type { Dialog } from "./dialog.ts";
import { button, el, icon } from "./dom.ts";
import { cuesRenamedBy, type RenamedCues } from "./find.ts";
import type { Jump } from "./jump.ts";
import type { Projection } from "./projection.ts";
import { renameCharacterDialog } from "./rename-character-dialog.ts";
import { scrollByKey } from "./scroll-by-key.ts";
import type { Toast } from "./toast.ts";

function words(elements: readonly Element[], { cue, end }: SpeechRange): string {
  let body = "";
  for (let i = cue + 1; i < end; i++) {
    if (i > cue + 1) body += "\n";
    body += (elements[i] as Element).text;
  }
  return body;
}

function speechRow(
  elements: readonly Element[],
  speech: Speech,
  context: boolean,
): HTMLButtonElement {
  const row = button("speech");
  const place = el("span", "speech-place");
  if (speech.scene !== null) place.append(el("span", "", `Scene ${speech.scene}`));
  place.append(el("span", "pg", `p. ${speech.page}`));
  row.append(place);
  const near = context ? surroundingText(elements, speech) : undefined;
  if (near?.before) row.append(el("span", "speech-near", near.before));
  const text = el("span", "speech-text");
  text.append(el("strong", "", capitals((elements[speech.cue] as Element).text)));
  if (speech.end > speech.cue + 1) text.append("\n", words(elements, speech));
  row.append(text);
  if (speech.partner) {
    row.append(el("span", "speech-dual", `dual with ${speech.dualWith || "unnamed speaker"}`));
    if (context) row.append(el("span", "speech-partner", words(elements, speech.partner)));
  }
  if (near?.after) row.append(el("span", "speech-near", near.after));
  if (row.childElementCount > 2) {
    const id = `speech-${speech.cue}`;
    place.id = `${id}-place`;
    text.id = `${id}-text`;
    row.setAttribute("aria-labelledby", `${place.id} ${text.id}`);
    const details: string[] = [];
    for (const part of row.children) {
      if (part === place || part === text) continue;
      part.id = `${id}-${details.length}`;
      details.push(part.id);
    }
    row.setAttribute("aria-describedby", details.join(" "));
  }
  return row;
}

const NEAREST = { before: "Previous speech", after: "Next speech" } as const;

function nearestButton(
  speech: Speech,
  side: keyof typeof NEAREST,
  chosen: () => void,
): HTMLButtonElement {
  const where = speech.scene === null ? "Before scene 1" : `Scene ${speech.scene}`;
  const go = button("nearest-speech");
  go.addEventListener("click", chosen);
  const label = el("span", "", where);
  if (side === "before") {
    go.innerHTML = icon("left", 16);
    go.append(label);
  } else {
    go.append(label);
    go.insertAdjacentHTML("beforeend", icon("right", 16));
  }
  go.title = `${NEAREST[side]}: ${where.toLowerCase()}, page ${speech.page}`;
  go.setAttribute("aria-label", go.title);
  return go;
}

const absence = (name: string, scene: number | null): string =>
  `${name} doesn’t speak ${scene === null ? "before the first scene" : `in scene ${scene}`}.`;

export class DialogueReview {
  readonly dom = el("div", "dialogue-review");
  private readonly list = el("ol", "dialogue-list");
  private readonly head = el("div", "speech-head");
  private readonly context = button("speech-context", "Context");
  private readonly locate = button("locate-speech");
  private readonly back = button("back-to-speakers");
  private readonly rename = button("rename-character", "Rename character…");
  private readonly name = el("span");
  private readonly said = el("p", "speech-absent");
  private readonly nearest = el("div", "speech-nearest");
  private readonly none = el("p", "scenes-none");
  private chosen: Pick<Speaker, "key" | "name"> | undefined;
  private readonly trigger: HTMLButtonElement;
  private readonly projection: Projection;
  private readonly here: () => number | undefined;
  private readonly editor: () => EditorView | undefined;
  private readonly toast: Toast;
  private renaming: Dialog | undefined;
  private readonly renames: RenamedCues[] = [];
  private collapsed = false;
  private pending = false;

  private readonly jump: Jump;
  private current: number | undefined;
  private marked: HTMLButtonElement | undefined;
  private readonly unpainted: Transaction["mapping"][] = [];
  private drawn: ScriptMap | undefined;
  private speeches: readonly Speech[] = [];
  private notice: { readonly map: ScriptMap; readonly key: string } | undefined;

  constructor(
    sidebar: HTMLElement,
    trigger: HTMLButtonElement,
    projection: Projection,
    jump: Jump,
    here: () => number | undefined,
    editor: () => EditorView | undefined,
    toast: Toast,
  ) {
    this.jump = jump;
    this.here = here;
    this.editor = editor;
    this.toast = toast;
    projection.mapPositions = (mapping, tr) => {
      if (!mapping) {
        this.current = undefined;
        this.renames.length = 0;
        if (this.renaming?.open) this.renaming.close();
        this.forgetNotice();
        this.clearRows();
        return;
      }
      const renamed = tr && cuesRenamedBy(tr);
      if (renamed) this.renames.push(renamed);
      if (this.marked) this.unpainted.push(mapping);
      if (this.current === undefined || !this.chosen) return;
      const { pos, deletedAcross } = mapping.mapResult(this.current);
      const at = projection.indexAt(pos);
      const { elements } = projection.map;
      const { key } = this.chosen;
      let cue = reviewCue(elements, at, key);
      const ownCue = deletedAcross ? undefined : elements[at];
      const followsARename =
        renamed !== undefined || (tr !== undefined && isHistoryTransaction(tr));
      for (let i = this.renames.length - 1; cue === undefined && followsARename && i >= 0; i--) {
        const { from, to } = this.renames[i] as RenamedCues;
        const other = key === from.key ? to : key === to.key ? from : undefined;
        if (other === undefined || !ownCue || !spokenBy(ownCue, other.key)) continue;
        cue = at;
        this.chosen = other;
      }
      this.current = cue === undefined ? undefined : (projection.positionOf(cue) as number) + 1;
    };
    this.trigger = trigger;
    this.projection = projection;
    this.back.innerHTML = icon("left", 16);
    this.back.append(this.name);
    this.back.addEventListener("click", () => this.leaveSpeaker());
    this.context.setAttribute("aria-pressed", "false");
    this.context.addEventListener("click", () => {
      this.context.setAttribute(
        "aria-pressed",
        String(this.context.getAttribute("aria-pressed") !== "true"),
      );
      this.show();
    });
    this.locate.innerHTML = icon("locate", 16);
    this.locate.title = "Current scene";
    this.locate.setAttribute("aria-label", this.locate.title);
    this.locate.addEventListener("click", () => this.findInScene());
    this.head.append(this.back, this.locate, this.context);
    this.rename.addEventListener("click", () => this.renameCharacter());
    this.said.setAttribute("role", "status");
    this.nearest.hidden = true;
    this.list.tabIndex = -1;
    this.list.addEventListener("pointerdown", (event) => {
      if (event.target instanceof HTMLElement && event.target.closest(".speech"))
        event.preventDefault();
    });
    this.list.addEventListener("click", (event) => {
      const row =
        event.target instanceof HTMLElement && event.target.closest<HTMLButtonElement>(".speech");
      if (row) this.pick(row);
    });
    const body = el("div", "speech-body");
    body.append(this.rename, this.said, this.nearest, this.none, this.list);
    this.dom.append(this.head, body);
    sidebar.addEventListener("show-sidebar", () => {
      if (this.pending) this.show();
    });
    this.dom.addEventListener("keydown", (event) => scrollByKey(this.list, event));
    new ResizeObserver(([size]) => {
      this.collapsed = size?.contentRect.width === 0;
      if (!this.collapsed && this.pending) this.show();
      else if (!this.collapsed) this.keepInView();
    }).observe(sidebar);
  }

  get speakerChosen(): boolean {
    return !!this.chosen;
  }

  private clearRows(): void {
    this.marked = undefined;
    this.unpainted.length = 0;
    this.drawn = undefined;
    this.speeches = [];
    this.list.replaceChildren();
  }

  private renameCharacter(): void {
    const view = this.editor();
    if (!view?.editable || !this.chosen) return;
    if (this.drawn !== this.projection.map) this.show();
    if (this.rename.hidden) return;
    this.renaming = renameCharacterDialog(view, this.chosen, this.toast);
  }

  private forgetNotice(): void {
    this.notice = undefined;
    this.said.textContent = "";
    this.nearest.hidden = true;
    this.nearest.replaceChildren();
  }

  private findInScene(): void {
    const element = this.here();
    if (!this.chosen || element === undefined) return;
    if (this.drawn !== this.projection.map) this.show();
    const { map } = this.projection;
    const part = map.sceneAt(element);
    const scene = part < 0 ? null : part + 1;
    const { found, before, after } = speechInScene(this.speeches, scene);
    this.forgetNotice();
    if (found) {
      this.reveal(found.cue);
      return;
    }
    this.said.textContent = absence(this.chosen.name, scene);
    const notice = { map, key: this.chosen.key };
    const offer = (speech: Speech, side: keyof typeof NEAREST) =>
      nearestButton(speech, side, () => {
        if (this.notice === notice && notice.map === this.projection.map) this.reveal(speech.cue);
      });
    if (before) this.nearest.append(offer(before, "before"));
    if (after) this.nearest.append(offer(after, "after"));
    this.nearest.hidden = !before && !after;
    this.notice = notice;
  }

  private reveal(cue: number): void {
    if (this.drawn !== this.projection.map) this.show();
    const position = (this.projection.positionOf(cue) as number) + 1;
    const row = this.list.querySelector<HTMLButtonElement>(`.speech[data-position="${position}"]`);
    if (!row) return;
    this.mark(row, position, false);
    if (!this.fullyVisible(row)) this.list.scrollTop = row.offsetTop;
    row.focus({ preventScroll: true });
  }

  private keepInView(): void {
    const row = this.marked;
    if (!row) return;
    const { clientHeight, scrollTop } = this.list;
    const top = row.offsetTop;
    const bottom = top + row.offsetHeight;
    if (top < scrollTop || row.offsetHeight > clientHeight) this.list.scrollTop = top;
    else if (bottom > scrollTop + clientHeight) this.list.scrollTop = bottom - clientHeight;
  }

  private fullyVisible(row: HTMLElement | undefined): boolean {
    if (!row) return true;
    const { clientHeight, scrollTop } = this.list;
    return (
      row.offsetTop >= scrollTop && row.offsetTop + row.offsetHeight <= scrollTop + clientHeight
    );
  }

  private mark(row: HTMLButtonElement, position: number, follow = true): void {
    this.marked?.removeAttribute("aria-current");
    this.marked = row;
    this.current = position;
    row.setAttribute("aria-current", "location");
    if (follow) this.keepInView();
  }

  private mappedCue(row: HTMLButtonElement): number | undefined {
    let position = Number(row.dataset.position);
    for (const mapping of this.unpainted) {
      const mapped = mapping.mapResult(position);
      if (mapped.deletedAcross) return;
      position = mapped.pos;
    }
    const cue = this.projection.indexAt(position);
    const element = this.projection.map.elements[cue] as Element;
    return this.chosen && spokenBy(element, this.chosen.key) ? cue : undefined;
  }

  private pick(row: HTMLButtonElement): void {
    const cue = this.mappedCue(row);
    if (cue === undefined) return;
    const spot = this.projection.map.firstSpot(cue);
    if (!spot) return;
    this.mark(row, (this.projection.positionOf(cue) as number) + 1);
    this.jump(spot);
  }

  hide(): void {
    this.dom.hidden = true;
    this.pending = false;
    this.forgetNotice();
    this.clearRows();
  }

  update(): void {
    if (this.dom.hidden || this.pending) return;
    if (this.collapsed) {
      this.pending = true;
      this.clearRows();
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
    this.head.hidden = !this.chosen;
    this.rename.hidden = !this.chosen;
    const active = document.activeElement;
    const focused =
      active instanceof HTMLButtonElement && this.list.contains(active) ? active : null;
    const finding =
      active instanceof HTMLButtonElement &&
      (active === this.locate || this.nearest.contains(active))
        ? active
        : null;
    focus ??= focused?.dataset.speaker;
    const focusedCue = focused?.dataset.position ? this.mappedCue(focused) : undefined;
    const follow = this.fullyVisible(this.marked);
    const { scrollTop } = this.list;
    if (this.notice && (this.notice.map !== map || this.notice.key !== this.chosen?.key))
      this.forgetNotice();
    this.clearRows();
    if (this.chosen) {
      const speaker = speakers.find(({ key }) => key === this.chosen?.key);
      if (speaker) this.chosen = { key: speaker.key, name: speaker.name };
      this.name.textContent = this.chosen.name;
      this.back.title = `Back to speakers from ${this.chosen.name}`;
      this.back.setAttribute("aria-label", this.back.title);
      this.none.hidden = !!speaker;
      this.locate.hidden = !speaker;
      this.rename.hidden = !speaker;
      const target = speaker && this.showSpeeches(speaker, focusedCue, follow);
      if (!follow) this.list.scrollTop = scrollTop;
      if (!speaker) this.current = undefined;
      this.drawn = map;
      if (focused) (target ?? this.marked ?? this.back).focus();
      else if (finding && (!finding.isConnected || finding.hidden))
        (this.locate.hidden ? this.back : this.locate).focus();
      else if (active === this.rename && this.rename.hidden) this.back.focus();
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

  private showSpeeches(
    { speeches }: Speaker,
    focusedCue: number | undefined,
    follow: boolean,
  ): HTMLButtonElement | undefined {
    const context = this.context.getAttribute("aria-pressed") === "true";
    const current =
      this.current === undefined ? speeches[0]?.cue : this.projection.indexAt(this.current);
    let target: HTMLButtonElement | undefined;
    let focused: HTMLButtonElement | undefined;
    for (const speech of speeches) {
      const item = el("li");
      const row = speechRow(this.projection.map.elements, speech, context);
      const position = (this.projection.positionOf(speech.cue) as number) + 1;
      row.dataset.position = String(position);
      if (speech.cue === current) target = row;
      if (speech.cue === focusedCue) focused = row;
      item.append(row);
      this.list.append(item);
    }
    if (target) this.mark(target, Number(target.dataset.position), follow);
    this.speeches = speeches;
    return focused;
  }

  leaveSpeaker(): void {
    const previous = this.chosen?.key;
    this.chosen = undefined;
    this.current = undefined;
    this.show(previous);
  }
}
