import type { Node } from "prosemirror-model";
import { type EditorState, Plugin } from "prosemirror-state";
import {
  checkFormatting,
  type Finding,
  type Writing,
  whileWriting,
} from "../core/formatting-check.ts";
import type { ElementType } from "../core/model.ts";
import { button, el, icon } from "./dom.ts";
import { elementTypeOf, fromDocument } from "./editor-model.ts";
import { jumpTo } from "./jump.ts";
import { type Projection, spotTop } from "./projection.ts";
import type { Toast } from "./toast.ts";

export interface FormattingCheckOptions {
  readonly bar: HTMLElement;
  readonly script: HTMLElement;
  readonly projection: Projection;
  readonly zoom: () => number;
  readonly showScript: () => void;
  readonly canNavigate: () => boolean;
  readonly toast: Toast;
}

const NO_ELEMENT = -1;
const CHECK_ONCE_TYPING_PAUSES_MS = 150;

function explanation(finding: Finding, type: ElementType): string {
  switch (finding.kind) {
    case "cueWithoutDialogue":
      return "This character cue has no dialogue under it.";
    case "speechWithoutCue":
      return "This element has no character cue above it.";
    case "headingPrefix":
      return "Start a scene heading with INT., EXT., INT./EXT., EXT./INT., I/E. or EST., then a space.";
    case "emptyElement":
      return type === "parenthetical"
        ? "This parenthetical holds nothing between its parentheses."
        : "This empty element prints as a stray blank line.";
    case "emptyScene":
      return "This scene has nothing under its heading.";
    case "nearDuplicateName":
      return `“${finding.name}” appears in one cue. Did you mean “${finding.suggested}”?`;
  }
}

function caretElementUnlessSelecting({ selection }: EditorState): number {
  return selection.empty ? selection.$head.index(0) : NO_ELEMENT;
}

function sceneHeadingAt(projection: Projection, { selection }: EditorState): number {
  return projection.map.scenes[projection.sceneAt(selection.head)]?.element ?? NO_ELEMENT;
}

function isBlankNewDraft(doc: Node): boolean {
  const { firstChild } = doc;
  return (
    doc.childCount === 1 &&
    firstChild !== null &&
    elementTypeOf(firstChild) === "sceneHeading" &&
    firstChild.content.size === 0
  );
}

function writingAtOpening(projection: Projection, state: EditorState): Writing {
  return {
    element: isBlankNewDraft(state.doc) ? caretElementUnlessSelecting(state) : NO_ELEMENT,
    sceneHeading: sceneHeadingAt(projection, state),
  };
}

function keepFocusInTheScript(pressed: HTMLElement): void {
  pressed.addEventListener("mousedown", (event) => event.preventDefault());
}

function findingCount(bar: HTMLElement): { counter: HTMLButtonElement; count: Text } {
  const divider = el("span", "sep");
  const counter = button("formatting-count");
  counter.title = "Formatting findings · F8 next";
  counter.setAttribute("aria-keyshortcuts", "F8");
  counter.innerHTML = icon("alert", 15);
  const count = document.createTextNode("");
  counter.append(count);
  bar.append(divider, counter);
  keepFocusInTheScript(counter);
  return { counter, count };
}

export function formattingCheck({
  bar,
  script,
  projection,
  zoom,
  showScript,
  canNavigate,
  toast,
}: FormattingCheckOptions): Plugin {
  const { counter, count } = findingCount(bar);
  let go: (() => boolean) | undefined;
  counter.addEventListener("click", () => go?.());
  return new Plugin({
    view(view) {
      const layer = el("div", "formatting-marks");
      keepFocusInTheScript(layer);
      script.append(layer);
      const marks = new Map<number, HTMLElement>();
      let current: HTMLElement | undefined;
      let waiting = 0;
      let all: readonly Finding[] = [];
      let shown: readonly Finding[] = [];
      let focused = projection.focusedScene?.element;
      let firstPage = projection.firstPage;
      let writing = writingAtOpening(projection, view.state);
      const indicateCaret = () => {
        const { selection } = view.state;
        const next = selection.empty ? marks.get(selection.$head.index(0)) : undefined;
        if (next === current) return;
        current?.classList.remove("at-caret");
        next?.classList.add("at-caret");
        current = next;
      };
      const draw = (findings: readonly Finding[]) => {
        shown = findings;
        const { doc } = view.state;
        const total = String(findings.length);
        if (count.data !== total) {
          count.data = total;
          counter.classList.toggle("has-findings", findings.length > 0);
          counter.setAttribute(
            "aria-label",
            `${total} formatting ${findings.length === 1 ? "finding" : "findings"} · Next finding`,
          );
        }
        const groups = new Map<number, string[]>();
        for (const finding of findings) {
          const message = explanation(finding, elementTypeOf(doc.child(finding.index)));
          const messages = groups.get(finding.index);
          if (messages) messages.push(message);
          else groups.set(finding.index, [message]);
        }
        const fragment = document.createDocumentFragment();
        marks.clear();
        for (const [index, messages] of groups) {
          const first = projection.map.firstSpot(index);
          if (!first) continue;
          const mark = el("span", "finding-mark");
          mark.classList.toggle("right", projection.block(index)?.column === "right");
          mark.style.top = `${spotTop(first, firstPage)}px`;
          mark.tabIndex = 0;
          mark.setAttribute("role", "img");
          mark.setAttribute("aria-label", messages.join(" "));
          const tip = el("span", "finding-tip", messages.join("\n"));
          tip.setAttribute("aria-hidden", "true");
          mark.append(tip);
          fragment.append(mark);
          marks.set(index, mark);
        }
        layer.replaceChildren(fragment);
        indicateCaret();
      };
      const refresh = () => {
        clearTimeout(waiting);
        waiting = 0;
        all = checkFormatting(fromDocument(view.state.doc));
        show(true);
      };
      const show = (redraw = false) => {
        let findings = whileWriting(all, writing);
        if (projection.focusedScene) {
          findings = findings.filter((finding) => projection.visibleBlock(finding.index));
        }
        if (
          redraw ||
          findings.length !== shown.length ||
          findings.some((finding, i) => finding !== shown[i])
        ) {
          draw(findings);
        }
      };
      go = () => {
        if (!view.editable || !canNavigate()) return false;
        if (waiting) refresh();
        const caret = view.state.selection.$head.index(0);
        let next: number | undefined;
        for (const index of marks.keys()) {
          next ??= index;
          if (index > caret) {
            next = index;
            break;
          }
        }
        const spot = next === undefined ? undefined : projection.map.firstSpot(next);
        if (spot) {
          showScript();
          jumpTo(view, projection, spot, zoom());
        } else {
          toast("No formatting findings");
        }
        return true;
      };
      const onKey = (event: KeyboardEvent) => {
        if (
          event.key === "F8" &&
          !event.defaultPrevented &&
          !event.isComposing &&
          !event.ctrlKey &&
          !event.altKey &&
          !event.metaKey &&
          !event.shiftKey &&
          go?.()
        ) {
          event.preventDefault();
        }
      };
      window.addEventListener("keydown", onKey);
      refresh();
      return {
        update(next, previous) {
          const { state } = next;
          const scene = projection.focusedScene?.element;
          const page = projection.firstPage;
          const displayChanged = scene !== focused || page !== firstPage;
          focused = scene;
          firstPage = page;
          if (state.doc !== previous.doc) {
            clearTimeout(waiting);
            current?.classList.remove("at-caret");
            current = undefined;
            writing = {
              element: caretElementUnlessSelecting(state),
              sceneHeading: sceneHeadingAt(projection, state),
            };
            waiting = window.setTimeout(refresh, CHECK_ONCE_TYPING_PAUSES_MS);
          } else {
            const element =
              caretElementUnlessSelecting(state) === writing.element ? writing.element : NO_ELEMENT;
            const sceneHeading = sceneHeadingAt(projection, state);
            const sceneChanged = sceneHeading !== writing.sceneHeading;
            const writingChanged = element !== writing.element || sceneChanged;
            if (writingChanged) writing = { element, sceneHeading };
            if (waiting && sceneChanged) refresh();
            else if (!waiting && (writingChanged || displayChanged)) show(displayChanged);
          }
          if (waiting && displayChanged) draw([]);
          if (!waiting && !state.selection.eq(previous.selection)) indicateCaret();
        },
        destroy() {
          clearTimeout(waiting);
          window.removeEventListener("keydown", onKey);
          layer.remove();
          go = undefined;
        },
      };
    },
  });
}
