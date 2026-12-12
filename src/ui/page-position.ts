import { keydownHandler } from "prosemirror-keymap";
import { Plugin } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { button, el } from "./dom.ts";
import { jumpTo } from "./jump.ts";
import { ariaKeyShortcuts, GO_TO_PAGE, withKeys } from "./key-records.ts";
import { PITCH_PX, type Projection } from "./projection.ts";

const PAGE_NUMBER = /^\s*\d+\s*$/;
const READ_THIS_FAR_DOWN_THE_WINDOW = 0.4;

export function pagePosition(
  dom: HTMLElement,
  projection: Projection,
  zoom: () => number,
  showScript: () => void,
): Plugin {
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
  dom.append(position, form);

  let page = 0;
  let count = 0;
  const show = (n: number) => {
    const m = projection.map.pageCount;
    if (n === page && m === count) return;
    long.textContent = `Page ${n} of ${m}`;
    compact.textContent = `${n} / ${m}`;
    if (m !== count) total.data = ` of ${m}`;
    page = n;
    count = m;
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
  const go = (view: EditorView) => {
    if (!PAGE_NUMBER.test(field.value)) {
      field.select();
      return;
    }
    const { firstPage, lastPage, focusedScene } = projection;
    const shownPage = Math.min(Math.max(Number(field.value), firstPage), lastPage);
    const start =
      shownPage === firstPage && focusedScene ? focusedScene : projection.map.pageStart(shownPage);
    close();
    if (start) jumpTo(view, projection, start, zoom());
    else view.focus();
  };

  let editor: EditorView | undefined;
  position.addEventListener("click", open);
  field.addEventListener("keydown", (event) => {
    if (!editor) return;
    if (event.key === "Enter") {
      event.preventDefault();
      go(editor);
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

  return new Plugin({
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
      let focused = projection.focusedScene;
      let lastY = scrollY;
      let caretMovedThisFrame: number | undefined;
      const onScroll = () => {
        const y = scrollY;
        const scrolledOnlyAcross = y === lastY;
        if (scrolledOnlyAcross) return;
        lastY = y;
        if (caretMovedThisFrame !== undefined) return;
        if (y <= 0) {
          show(projection.firstPage);
          return;
        }
        const { clientHeight, scrollHeight } = document.documentElement;
        if (y + clientHeight >= scrollHeight - 1) {
          show(projection.lastPage);
        } else {
          const pitch = PITCH_PX * zoom();
          const halfASheet = pitch / 2;
          const readAt = Math.min(clientHeight * READ_THIS_FAR_DOWN_THE_WINDOW, halfASheet);
          const { firstPage, lastPage } = projection;
          const top = view.dom.getBoundingClientRect().top;
          const page = firstPage + Math.floor((readAt - top) / pitch);
          show(Math.max(firstPage, Math.min(page, lastPage)));
        }
      };
      window.addEventListener("scroll", onScroll, { passive: true });
      return {
        update(next, previous) {
          const scene = projection.focusedScene;
          const neitherScriptNorCaretMoved =
            scene === focused &&
            next.state.doc === previous.doc &&
            next.state.selection.eq(previous.selection);
          if (neitherScriptNorCaretMoved) return;
          focused = scene;
          show(projection.pageAt(next.state.selection.head));
          caretMovedThisFrame ??= requestAnimationFrame(() => {
            caretMovedThisFrame = undefined;
          });
        },
        destroy() {
          window.removeEventListener("scroll", onScroll);
          if (caretMovedThisFrame !== undefined) cancelAnimationFrame(caretMovedThisFrame);
          editor = undefined;
        },
      };
    },
  });
}
