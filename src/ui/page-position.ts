import { keydownHandler } from "prosemirror-keymap";
import { Plugin } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { button, el, icon, keepFocusInTheScript, markAvailable } from "./dom.ts";
import { fieldHistory } from "./field-history.ts";
import type { Jump } from "./jump.ts";
import { ariaKeyShortcuts, GO_TO_PAGE, GO_TO_SCENE, withKeys } from "./key-records.ts";
import { PITCH_PX, type Projection } from "./projection.ts";
import type { Toast } from "./toast.ts";

const WHOLE_NUMBER = /^\s*\d+\s*$/;
const READ_THIS_FAR_DOWN_THE_WINDOW = 0.4;

const scenesInThisDraft = (count: number): string =>
  count === 0
    ? "No scenes in this draft"
    : `This draft has ${count} scene${count === 1 ? "" : "s"}`;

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
  jump: Jump,
  showScript: () => void,
  toast: Toast,
): { readonly plugin: Plugin; open(): void; openScene(): void; followView(): void } {
  const position = button("pg");
  position.title = withKeys(GO_TO_PAGE.name, GO_TO_PAGE.key);
  position.setAttribute("aria-keyshortcuts", ariaKeyShortcuts(GO_TO_PAGE.key));
  const long = el("span", "pg-long");
  const compact = el("span", "pg-compact");
  position.append(long, compact);
  const form = el("span", "pg editing");
  form.hidden = true;
  const field = el("input", "pg-field");
  const history = fieldHistory(field);
  field.inputMode = "numeric";
  field.autocomplete = "off";
  field.spellcheck = false;
  field.setAttribute("aria-label", "Go to page");
  const word = document.createTextNode("Page ");
  const total = document.createTextNode("");
  form.append(word, field, total);
  const toPrevious = pageStep("Previous page", "left");
  const toNext = pageStep("Next page", "right");
  dom.append(toPrevious, position, form, toNext);

  let page = 0;
  let count = 0;
  let askingForScene = false;
  const showTotal = () => {
    const { pageCount, scenes } = projection.map;
    const text = ` of ${askingForScene ? scenes.length : pageCount}`;
    if (total.data !== text) total.data = text;
  };
  const show = (n: number) => {
    const m = projection.map.pageCount;
    if (n === page && m === count) return;
    long.textContent = `Page ${n} of ${m}`;
    compact.textContent = `${n} / ${m}`;
    if (m !== count) {
      showTotal();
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

  let editor: EditorView | undefined;
  const ask = (forScene: boolean, current: number) => {
    showScript();
    askingForScene = forScene;
    word.data = forScene ? "Scene " : "Page ";
    showTotal();
    field.setAttribute("aria-label", (forScene ? GO_TO_SCENE : GO_TO_PAGE).name);
    position.hidden = true;
    form.hidden = false;
    history.reset(current > 0 ? String(current) : "");
    field.focus();
    field.select();
  };
  const open = () => ask(false, page);
  const openScene = () => {
    if (projection.map.scenes.length === 0) {
      toast(scenesInThisDraft(0));
      return;
    }
    ask(true, editor ? projection.sceneAt(editor.state.selection.head) + 1 : 0);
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
    jump(start);
    followCaret(view);
  };
  const goToScene = (view: EditorView, typed: number | undefined) => {
    const { scenes } = projection.map;
    const scene = typed === undefined ? undefined : scenes[typed - 1];
    if (!scene) {
      field.select();
      toast(scenesInThisDraft(scenes.length));
      return;
    }
    close();
    jump(scene);
    followCaret(view);
  };
  const goToTyped = (view: EditorView) => {
    const typed = WHOLE_NUMBER.test(field.value) ? Number(field.value) : undefined;
    if (askingForScene) goToScene(view, typed);
    else if (typed === undefined) field.select();
    else goTo(view, Math.min(Math.max(typed, 1), projection.map.pageCount));
  };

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
        [GO_TO_SCENE.key]: () => {
          openScene();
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
          if (next.state.doc !== previous.doc) showTotal();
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
  return { plugin, open, openScene, followView };
}
