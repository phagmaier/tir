import { HISTORY } from "./command-records.ts";
import { pressedUntaken } from "./key-records.ts";

type Field = HTMLInputElement | HTMLTextAreaElement;

interface Snapshot {
  readonly value: string;
  readonly start: number;
  readonly end: number;
  readonly direction: "forward" | "backward" | "none";
}

function snapshot(field: Field): Snapshot {
  return {
    value: field.value,
    start: field.selectionStart ?? 0,
    end: field.selectionEnd ?? 0,
    direction: field.selectionDirection ?? "none",
  };
}

interface Step {
  readonly before: Snapshot;
  after: Snapshot;
}

const HISTORY_LIMIT = 100;
const TYPING_PAUSE_MS = 500;

type Run = "typing" | "deleting backward" | "deleting forward";

const RUNS: ReadonlyMap<string, Run> = new Map([
  ["insertText", "typing"],
  ["insertLineBreak", "typing"],
  ["deleteContentBackward", "deleting backward"],
  ["deleteWordBackward", "deleting backward"],
  ["deleteContentForward", "deleting forward"],
  ["deleteWordForward", "deleting forward"],
]);

function revealSelection(field: Field): void {
  const overflows =
    field.scrollHeight > field.clientHeight || field.scrollWidth > field.clientWidth;
  if (!overflows || document.activeElement !== field) return;
  const hideFromListeners = (event: Event) => event.stopImmediatePropagation();
  field.addEventListener("blur", hideFromListeners, true);
  field.blur();
  field.removeEventListener("blur", hideFromListeners, true);
  field.focus();
}

export function fieldHistory(field: Field) {
  const past: Step[] = [];
  const future: Step[] = [];
  let before = snapshot(field);
  let composition: Snapshot | null = null;
  let drag: Snapshot | null = null;
  let run: Run | undefined;
  let lastEdit = 0;

  function record(from: Snapshot, inputType: string) {
    const after = snapshot(field);
    before = after;
    if (from.value === after.value) return;
    const now = performance.now();
    const last = past.at(-1);
    const continuing = RUNS.get(inputType);
    if (
      last &&
      run &&
      run === continuing &&
      now - lastEdit < TYPING_PAUSE_MS &&
      from.start === from.end &&
      from.start === last.after.end
    ) {
      last.after = after;
    } else {
      if (past.length === HISTORY_LIMIT) past.shift();
      const step = { before: from, after };
      past.push(step);
      if (inputType === "insertFromDrop" || inputType === "deleteByDrag") {
        setTimeout(() => {
          if (past.at(-1) === step && field.value === after.value) step.after = snapshot(field);
        });
      }
    }
    future.length = 0;
    run = continuing;
    lastEdit = now;
  }

  function finishComposition() {
    if (!composition) return;
    record(composition, "insertFromComposition");
    composition = null;
  }

  function notify(inputType: string) {
    field.dispatchEvent(new InputEvent("input", { inputType, bubbles: true }));
  }

  const events: HTMLElement = field;
  events.addEventListener("compositionstart", () => {
    finishComposition();
    composition = snapshot(field);
    run = undefined;
  });
  events.addEventListener("blur", () => {
    finishComposition();
    run = undefined;
  });
  events.addEventListener("dragstart", () => {
    drag = snapshot(field);
  });
  events.addEventListener("dragend", () => {
    drag = null;
  });
  events.addEventListener("beforeinput", ({ isComposing, inputType }) => {
    if (isComposing) return;
    if (inputType !== "insertText") finishComposition();
    before =
      drag && (inputType === "deleteByDrag" || inputType === "insertFromDrop")
        ? drag
        : snapshot(field);
  });
  events.addEventListener("input", (event) => {
    const { inputType, isComposing } = event as InputEvent;
    if (isComposing || inputType === "historyUndo" || inputType === "historyRedo") return;
    if (composition) finishComposition();
    else record(before, inputType);
  });
  events.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    if (event.key !== "Unidentified") finishComposition();
    if (!event.ctrlKey) return;
    const action = HISTORY.find(({ keys }) => keys.some((key) => pressedUntaken(event, { key })));
    if (!action) return;
    event.preventDefault();
    if (field.readOnly || field.disabled || field.closest("[inert], [hidden]")) return;
    const undo = action.id === "undo";
    const step = (undo ? past : future).pop();
    if (!step) return;
    (undo ? future : past).push(step);
    run = undefined;
    before = undo ? step.before : step.after;
    field.value = before.value;
    field.setSelectionRange(before.start, before.end, before.direction);
    revealSelection(field);
    notify(undo ? "historyUndo" : "historyRedo");
  });

  return {
    reset(value: string) {
      field.value = value;
      before = snapshot(field);
      composition = null;
      drag = null;
      run = undefined;
      past.length = future.length = 0;
    },
    replace(value: string) {
      finishComposition();
      before = snapshot(field);
      field.value = value;
      field.setSelectionRange(value.length, value.length);
      revealSelection(field);
      notify("insertReplacementText");
    },
  };
}
