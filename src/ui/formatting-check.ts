import type { Node } from "prosemirror-model";
import { type EditorState, Plugin } from "prosemirror-state";
import {
  checkFormatting,
  type Finding,
  type Writing,
  whileEntering,
  whileWriting,
} from "../core/formatting-check.ts";
import type { ElementType } from "../core/model.ts";
import { button, el, icon, keepFocusInTheScript } from "./dom.ts";
import { elementTypeOf, fromDocument } from "./editor-model.ts";
import { enteringIn, stopEntering } from "./entering.ts";
import { jumpTo } from "./jump.ts";
import {
  ariaKeyShortcuts,
  keyLabel,
  NEXT_FORMATTING_FINDING,
  pressedUntaken,
} from "./key-records.ts";
import { LANDED_CLASS, landingIn, landOnFinding } from "./landing.ts";
import { type Projection, spotTop } from "./projection.ts";
import type { Toast } from "./toast.ts";

export interface FormattingCheck {
  readonly plugin: Plugin;
  goTo(index: number): boolean;
}

export interface FormattingCheckOptions {
  readonly bar: HTMLElement;
  readonly script: HTMLElement;
  readonly projection: Projection;
  readonly zoom: () => number;
  readonly showScript: () => void;
  readonly canNavigate: () => boolean;
  readonly toast: Toast;
  readonly announce: (text: string) => void;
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

function explanations(findings: readonly Finding[], doc: Node): Map<number, string[]> {
  const groups = new Map<number, string[]>();
  for (const finding of findings) {
    const message = explanation(finding, elementTypeOf(doc.child(finding.index)));
    const messages = groups.get(finding.index);
    if (messages) messages.push(message);
    else groups.set(finding.index, [message]);
  }
  return groups;
}

const sameFindings = (a: readonly Finding[], b: readonly Finding[]): boolean =>
  a.length === b.length && a.every((finding, i) => finding === b[i]);

function caretElementUnlessSelecting({ selection }: EditorState): number {
  return selection.empty ? selection.$head.index(0) : NO_ELEMENT;
}

function sceneHeadingAt(projection: Projection, { selection }: EditorState): number {
  return projection.map.scenes[projection.sceneAt(selection.head)]?.element ?? NO_ELEMENT;
}

type Marks = readonly HTMLElement[];

const NO_MARKS: Marks = [];

function moveClass(name: string, from: Marks, to: Marks): Marks {
  for (const mark of from) if (!to.includes(mark)) mark.classList.remove(name);
  for (const mark of to) if (!from.includes(mark)) mark.classList.add(name);
  return to;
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

function findingCount(bar: HTMLElement): { counter: HTMLButtonElement; count: Text } {
  const counter = button("formatting-count");
  counter.hidden = true;
  counter.title = `Formatting findings · ${keyLabel(NEXT_FORMATTING_FINDING.key)} next`;
  counter.setAttribute("aria-keyshortcuts", ariaKeyShortcuts(NEXT_FORMATTING_FINDING.key));
  counter.innerHTML = icon("findings", 16);
  const count = document.createTextNode("");
  counter.append(count);
  bar.append(counter);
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
  announce,
}: FormattingCheckOptions): FormattingCheck {
  const { counter, count } = findingCount(bar);
  let go: (() => boolean) | undefined;
  let goTo: ((index: number) => boolean) | undefined;
  counter.addEventListener("click", () => go?.());
  const plugin = new Plugin({
    view(view) {
      const layer = el("div", "formatting-marks");
      keepFocusInTheScript(layer);
      script.append(layer);
      const marks = new Map<number, HTMLElement[]>();
      let current = NO_MARKS;
      let landed = NO_MARKS;
      let waiting = 0;
      let all: readonly Finding[] = [];
      let counted: readonly Finding[] = [];
      let explainedWhereLanded: readonly Finding[] = [];
      let writing = writingAtOpening(projection, view.state);
      let entered = enteringIn(view.state);
      const presented = () => whileEntering(whileWriting(all, writing), entered);
      const caretElement = () => view.state.selection.$head.index(0);
      const allWhereLandedIfSomeSuppressed = (findings: readonly Finding[]): readonly Finding[] => {
        const { finding } = landingIn(view.state);
        const landing = finding && !finding.edited ? caretElement() : NO_ELEMENT;
        const there = all.filter(({ index }) => index === landing);
        return there.every((each) => findings.includes(each)) ? [] : there;
      };
      const marksAtCaret = () => marks.get(caretElement()) ?? NO_MARKS;
      const indicateCaret = () => {
        const next = view.state.selection.empty ? marksAtCaret() : NO_MARKS;
        current = moveClass("at-caret", current, next);
      };
      const hasLanded = () => landingIn(view.state).finding !== null;
      const indicateLanding = () => {
        const fullestMark = marksAtCaret().slice(-1);
        landed = moveClass(LANDED_CLASS, landed, hasLanded() ? fullestMark : NO_MARKS);
      };
      const mark = (findings: readonly Finding[], className: string) => {
        for (const [index, messages] of explanations(findings, view.state.doc)) {
          const first = projection.map.firstSpot(index);
          if (!first) continue;
          const dom = el("span", className);
          dom.classList.toggle("right", projection.block(index)?.column === "right");
          dom.style.top = `${spotTop(first)}px`;
          dom.tabIndex = 0;
          dom.setAttribute("role", "img");
          dom.setAttribute("aria-label", messages.join(" "));
          const tip = el("span", "finding-tip", messages.join("\n"));
          tip.setAttribute("aria-hidden", "true");
          dom.append(tip);
          marks.set(index, [...(marks.get(index) ?? []), dom]);
        }
      };
      const draw = () => {
        const findings = presented();
        const whereLanded = allWhereLandedIfSomeSuppressed(findings);
        counted = findings;
        explainedWhereLanded = whereLanded;
        const total = String(findings.length);
        if (count.data !== total) {
          count.data = total;
          counter.hidden = findings.length === 0;
          counter.setAttribute(
            "aria-label",
            `${total} formatting ${findings.length === 1 ? "finding" : "findings"} · Next finding`,
          );
        }
        marks.clear();
        mark(findings, "finding-mark");
        mark(whereLanded, "finding-mark suppressed");
        layer.replaceChildren(...[...marks.values()].flat());
        indicateCaret();
        indicateLanding();
      };
      const refresh = () => {
        clearTimeout(waiting);
        waiting = 0;
        all = checkFormatting(fromDocument(view.state.doc));
        draw();
      };
      const drawIfChanged = () => {
        const findings = presented();
        if (
          !sameFindings(findings, counted) ||
          !sameFindings(allWhereLandedIfSomeSuppressed(findings), explainedWhereLanded)
        ) {
          draw();
        }
      };
      const land = (index: number, explainedBeforeTheCaretHidesIt: string): boolean => {
        const spot = projection.map.firstSpot(index);
        if (!spot) return false;
        showScript();
        jumpTo(view, projection, spot, zoom());
        stopEntering(view);
        landOnFinding(view);
        announce(`Formatting finding: ${explainedBeforeTheCaretHidesIt}`);
        return true;
      };
      go = () => {
        if (!view.editable || !canNavigate()) return false;
        if (waiting) refresh();
        const stops = explanations(whileWriting(all, writing), view.state.doc);
        const landable = [...stops.keys()].filter((index) => projection.map.firstSpot(index));
        const caret = view.state.selection.$head.index(0);
        const next = landable.find((index) => index > caret) ?? landable[0];
        const explained = next === undefined ? undefined : stops.get(next);
        if (next === undefined || !explained || !land(next, explained.join(" "))) {
          toast("No formatting findings");
        }
        return true;
      };
      goTo = (index) => {
        if (waiting) refresh();
        const atIndex = all.filter((finding) => finding.index === index);
        const explained = explanations(atIndex, view.state.doc).get(index);
        return !!explained && land(index, explained.join(" "));
      };
      const onKey = (event: KeyboardEvent) => {
        if (pressedUntaken(event, NEXT_FORMATTING_FINDING) && go?.()) event.preventDefault();
      };
      window.addEventListener("keydown", onKey);
      refresh();
      return {
        update(next, previous) {
          const { state } = next;
          const nowEntered = enteringIn(state);
          if (state.doc !== previous.doc) {
            clearTimeout(waiting);
            current = moveClass("at-caret", current, NO_MARKS);
            writing = {
              element: caretElementUnlessSelecting(state),
              sceneHeading: sceneHeadingAt(projection, state),
            };
            entered = nowEntered;
            waiting = window.setTimeout(refresh, CHECK_ONCE_TYPING_PAUSES_MS);
          } else {
            const element =
              caretElementUnlessSelecting(state) === writing.element ? writing.element : NO_ELEMENT;
            const sceneHeading = sceneHeadingAt(projection, state);
            const sceneChanged = sceneHeading !== writing.sceneHeading;
            const writingChanged =
              element !== writing.element || sceneChanged || nowEntered !== entered;
            if (writingChanged) {
              writing = { element, sceneHeading };
              entered = nowEntered;
            }
            const landingChanged = landingIn(state).finding !== landingIn(previous).finding;
            if (waiting) {
              if (sceneChanged) refresh();
            } else if (writingChanged || landingChanged) drawIfChanged();
          }
          if (!waiting && !state.selection.eq(previous.selection)) indicateCaret();
          if (!waiting || !hasLanded()) indicateLanding();
        },
        destroy() {
          clearTimeout(waiting);
          window.removeEventListener("keydown", onKey);
          layer.remove();
          go = undefined;
          goTo = undefined;
        },
      };
    },
  });
  return { plugin, goTo: (index) => goTo?.(index) ?? false };
}
