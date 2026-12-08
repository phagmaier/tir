import { keydownHandler } from "prosemirror-keymap";
import { Plugin } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { jumpTo } from "./jump.ts";
import { PITCH_PX, type Projection } from "./projection.ts";

/**
 * The status bar's page position (brief, "Page position"): "Page N of M"
 * follows the caret while editing and the view while scrolling; where the
 * bar is narrow it reads "N / M". Ctrl+G or a click turns N into a field;
 * Enter puts the caret at the start of the page typed and scrolls there,
 * Esc goes back to the script.
 */
export function pagePosition(
  dom: HTMLElement,
  projection: Projection,
  zoom: () => number,
  showScript: () => void,
): Plugin {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "pg";
  button.title = "Go to page · Ctrl+G";
  button.setAttribute("aria-keyshortcuts", "Control+G");
  const long = document.createElement("span");
  long.className = "pg-long";
  const compact = document.createElement("span");
  compact.className = "pg-compact";
  button.append(long, compact);
  const form = document.createElement("span");
  form.className = "pg editing";
  form.hidden = true;
  const field = document.createElement("input");
  field.className = "pg-field";
  field.inputMode = "numeric";
  field.autocomplete = "off";
  field.spellcheck = false;
  field.setAttribute("aria-label", "Go to page");
  const total = document.createTextNode("");
  form.append("Page ", field, total);
  dom.append(button, form);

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
    button.hidden = true;
    form.hidden = false;
    field.value = String(page);
    field.focus();
    field.select();
  };
  const close = () => {
    form.hidden = true;
    button.hidden = false;
  };
  const go = (view: EditorView) => {
    // Clamp the typed page number to the sheets currently shown.
    if (!/^\s*\d+\s*$/.test(field.value)) {
      field.select();
      return;
    }
    const { firstPage, lastPage, focusedScene } = projection;
    const n = Math.min(Math.max(Number(field.value), firstPage), lastPage);
    const start = n === firstPage && focusedScene ? focusedScene : projection.map.pageStart(n);
    close();
    if (start) jumpTo(view, projection, start, zoom());
    else view.focus();
  };

  // ProseMirror makes the plugin's view again for each new state (an opened
  // script), so the button and field get their listeners once, here.
  let editor: EditorView | undefined;
  button.addEventListener("click", open);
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
  // Clicking elsewhere leaves the page where it is. Switching to another
  // window, to look a page number up, keeps the field for the return.
  field.addEventListener("blur", () => {
    if (document.hasFocus()) close();
  });

  return new Plugin({
    props: {
      handleKeyDown: keydownHandler({
        "Mod-g": () => {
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
      let caretFrame: number | undefined;
      const onScroll = () => {
        const y = scrollY;
        if (y === lastY) return; // Horizontal scrolling does not change the page.
        lastY = y;
        if (caretFrame !== undefined) return;
        if (y <= 0) {
          show(projection.firstPage);
          return;
        }
        const { clientHeight, scrollHeight } = document.documentElement;
        if (y + clientHeight >= scrollHeight - 1) {
          show(projection.lastPage);
        } else {
          const pitch = PITCH_PX * zoom();
          // Read into the viewport, but not so far that a short sheet is skipped.
          const offset = Math.min(clientHeight * 0.4, pitch / 2);
          const { firstPage, lastPage } = projection;
          const top = view.dom.getBoundingClientRect().top;
          const page = firstPage + Math.floor((offset - top) / pitch);
          show(Math.max(firstPage, Math.min(page, lastPage)));
        }
      };
      window.addEventListener("scroll", onScroll, { passive: true });
      return {
        update(next, previous) {
          // A spell-check decoration update must not undo scroll-based page position.
          const scene = projection.focusedScene;
          if (
            scene === focused &&
            next.state.doc === previous.doc &&
            next.state.selection.eq(previous.selection)
          ) {
            return;
          }
          focused = scene;
          show(projection.pageAt(next.state.selection.head));
          // Let editing and jumps win over the scroll they trigger in this frame.
          // Scroll events are delivered before animation frame callbacks.
          caretFrame ??= requestAnimationFrame(() => {
            caretFrame = undefined;
          });
        },
        destroy() {
          window.removeEventListener("scroll", onScroll);
          if (caretFrame !== undefined) cancelAnimationFrame(caretFrame);
          editor = undefined;
        },
      };
    },
  });
}
