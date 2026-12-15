import { keydownHandler } from "prosemirror-keymap";
import { Plugin } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { button, el, icon, keepFocusInTheScript, markAvailable } from "./dom.ts";
import { jumpTo } from "./jump.ts";
import { ariaKeyShortcuts, GO_TO_PAGE, withKeys } from "./key-records.ts";
import { PITCH_PX, type Projection } from "./projection.ts";

const PAGE_NUMBER = /^\s*\d+\s*$/;
const READ_THIS_FAR_DOWN_THE_WINDOW = 0.4;

function pageStep(name: string, face: "left" | "right"): HTMLButtonElement {
  const dom = button("pg-step");
  dom.title = name;
  dom.setAttribute("aria-label", name);
  dom.innerHTML = icon(face, 16);
  keepFocusInTheScript(dom);
  return dom;
}

export function pagePosition(
  dom: HTMLElement,
  projection: Projection,
  zoom: () => number,
  showScript: () => void,
): { readonly plugin: Plugin; open(): void; followView(): void } {
  const position = button("pg");
  position.title = withKeys(GO_TO_PAGE.name, GO_TO_PAGE.key);
  position.setAttribute("aria-keyshortcuts", ariaKeyShortcuts(GO_TO_PAGE.key));
  const long = el("span", "pg-long");
  const compact = el("span", "pg-compact");
  position.append(long, compact);
  const form = el("span", "pg editing");
  form.hidden = true;
  const field = el("input", "pg-field");
  field.inputMode = "numeric";
  field.autocomplete = "off";
  field.spellcheck = false;
  field.setAttribute("aria-label", "Go to page");
  const total = document.createTextNode("");
  form.append("Page ", field, total);
  const toPrevious = pageStep("Previous page", "left");
  const toNext = pageStep("Next page", "right");
  dom.append(toPrevious, position, form, toNext);

  let page = 0;
  let count = 0;
  const show = (n: number) => {
    const m = projection.map.pageCount;
    if (n === page && m === count) return;
    long.textContent = `Page ${n} of ${m}`;
    compact.textContent = `${n} / ${m}`;
    if (m !== count) {
      total.data = ` of ${m}`;
      long.dataset.widest = `Page ${m} of ${m}`;
      compact.dataset.widest = `${m} / ${m}`;
    }
    page = n;
    count = m;
    markAvailable(toPrevious, page > 1);
    markAvailable(toNext, page < count);
  };
  const pageInView = (view: EditorView): number => {
    const { pageCount } = projection.map;
    if (scrollY <= 0) return 1;
    const { clientHeight, scrollHeight } = document.documentElement;
    if (scrollY + clientHeight >= scrollHeight - 1) return pageCount;
    const pitch = PITCH_PX * zoom();
    const halfASheet = pitch / 2;
    const readAt = Math.min(clientHeight * READ_THIS_FAR_DOWN_THE_WINDOW, halfASheet);
    const top = view.dom.getBoundingClientRect().top;
    const page = 1 + Math.floor((readAt - top) / pitch);
    return Math.max(1, Math.min(page, pageCount));
  };
  let caretMovedThisFrame: number | undefined;
  const followCaret = (view: EditorView) => {
    show(projection.pageAt(view.state.selection.head));
    caretMovedThisFrame ??= requestAnimationFrame(() => {
      caretMovedThisFrame = undefined;
    });
  };

  const open = () => {
    showScript();
    position.hidden = true;
    form.hidden = false;
    field.value = String(page);
    field.focus();
    field.select();
  };
  const close = () => {
    form.hidden = true;
    position.hidden = false;
  };
  const goTo = (view: EditorView, n: number) => {
    const start = projection.map.pageStart(n);
    close();
    if (!start) {
      view.focus();
      return;
    }
    jumpTo(view, projection, start, zoom());
    followCaret(view);
  };
  const goToTyped = (view: EditorView) => {
    if (PAGE_NUMBER.test(field.value)) {
      goTo(view, Math.min(Math.max(Number(field.value), 1), projection.map.pageCount));
    } else {
      field.select();
    }
  };

  let editor: EditorView | undefined;
  const stepBy = (by: 1 | -1) => {
    const target = page + by;
    if (!editor || target < 1 || target > count) return;
    showScript();
    goTo(editor, target);
  };
  toPrevious.addEventListener("click", () => stepBy(-1));
  toNext.addEventListener("click", () => stepBy(1));
  position.addEventListener("click", open);
  field.addEventListener("keydown", (event) => {
    if (!editor) return;
    if (event.key === "Enter") {
      event.preventDefault();
      goToTyped(editor);
    } else if (event.key === "Escape") {
      event.preventDefault();
      close();
      editor.focus();
    }
  });
  field.addEventListener("blur", () => {
    const focusStayedInTheWindow = document.hasFocus();
    if (focusStayedInTheWindow) close();
  });

  const plugin = new Plugin({
    props: {
      handleKeyDown: keydownHandler({
        [GO_TO_PAGE.key]: () => {
          open();
          return true;
        },
      }),
    },
    view(view) {
      editor = view;
      show(projection.pageAt(view.state.selection.head));
      let lastY = scrollY;
      const onScroll = () => {
        const y = scrollY;
        const scrolledOnlyAcross = y === lastY;
        if (scrolledOnlyAcross) return;
        lastY = y;
        if (caretMovedThisFrame === undefined) show(pageInView(view));
      };
      window.addEventListener("scroll", onScroll, { passive: true });
      return {
        update(next, previous) {
          const neitherScriptNorCaretMoved =
            next.state.doc === previous.doc && next.state.selection.eq(previous.selection);
          if (neitherScriptNorCaretMoved) return;
          followCaret(next);
        },
        destroy() {
          window.removeEventListener("scroll", onScroll);
          if (caretMovedThisFrame !== undefined) cancelAnimationFrame(caretMovedThisFrame);
          caretMovedThisFrame = undefined;
          editor = undefined;
        },
      };
    },
  });
  const followView = () => {
    if (editor) show(pageInView(editor));
  };
  return { plugin, open, followView };
}
