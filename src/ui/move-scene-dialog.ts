import type { EditorView } from "prosemirror-view";
import { choice, choiceGroup } from "./choices.ts";
import { Dialog } from "./dialog.ts";
import { el } from "./dom.ts";
import { moveScene } from "./move-scene.ts";
import type { Projection } from "./projection.ts";

const canMove = (view: EditorView) => view.editable && !view.dom.closest("[inert]");

export function moveSceneDialog(
  view: EditorView,
  projection: Projection,
  source: number,
  row: HTMLElement,
): void {
  const { scenes } = projection.map;
  const scene = scenes[source];
  if (!scene || scenes.length < 2 || !canMove(view)) return;
  row.focus();
  const dialog = new Dialog("dialog move-scene", "move-heading", {
    closed() {
      dialog.element.remove();
    },
  });
  document.body.append(dialog.element);
  const heading = el("p", "", scene.heading || "Empty heading");
  heading.id = "move-source";
  const destinations = choiceGroup("Destination");
  let before = source + 1;
  for (let i = 0; i <= scenes.length; i++) {
    if (i === source) continue;
    const next = scenes[i];
    const { label, radio } = choice(
      "destination",
      next ? `Before scene ${i + 1}` : "End of script",
      next ? next.heading || "Empty heading" : "",
    );
    radio.checked = i === before;
    radio.addEventListener("change", () => {
      before = i;
      confirm.disabled = before === source + 1;
    });
    destinations.append(label);
  }
  const { confirm } = dialog.ask({
    title: `Move scene ${source + 1}`,
    describedBy: heading.id,
    content: [heading, destinations],
    confirm: "Move",
    focus: () => destinations.querySelector("input:checked") as HTMLInputElement,
    submitted() {
      dialog.close();
      if (!canMove(view) || projection.map.scenes !== scenes) return;
      view.focus();
      moveScene(projection, source, before)(view.state, view.dispatch);
    },
  });
  confirm.disabled = true;
}
