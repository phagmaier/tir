import { type Command, TextSelection, type Transaction } from "prosemirror-state";
import { Mapping, ReplaceStep } from "prosemirror-transform";
import type { Projection } from "./projection.ts";
import { ownStep } from "./undo.ts";

export function moveScene(projection: Projection, source: number, before: number): Command {
  const { doc, map } = projection;
  const boundary = (index: number) => {
    if (index === map.scenes.length) return doc.content.size;
    const scene = map.scenes[index];
    return scene && projection.positionOf(scene.element);
  };
  const from = boundary(source);
  const to = boundary(source + 1);
  const target = boundary(before);
  return (state, dispatch) => {
    if (
      state.doc !== doc ||
      from === undefined ||
      to === undefined ||
      target === undefined ||
      target === from ||
      target === to
    )
      return false;
    if (dispatch) {
      const tr = state.tr.delete(from, to);
      const insert = tr.mapping.map(target);
      tr.replace(insert, insert, doc.slice(from, to));
      tr.setSelection(TextSelection.create(tr.doc, insert + 1));
      dispatch(ownStep(tr).scrollIntoView());
    }
    return true;
  };
}

export function navigationMapping(tr: Transaction): Mapping {
  if (tr.steps.length !== 2) return tr.mapping;
  const [cut, put] = tr.steps;
  if (
    !(cut instanceof ReplaceStep && put instanceof ReplaceStep) ||
    cut.slice.size ||
    put.from !== put.to ||
    put.slice.size !== cut.to - cut.from ||
    !put.slice.eq(tr.before.slice(cut.from, cut.to))
  )
    return tr.mapping;
  const moves = new Mapping();
  moves.appendMap(cut.getMap());
  moves.appendMap(put.getMap(), 0);
  return moves;
}
