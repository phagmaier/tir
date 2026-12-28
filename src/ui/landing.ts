import { type EditorState, Plugin, PluginKey, type Transaction } from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView } from "prosemirror-view";
import { navigationMapping } from "./move-scene.ts";
import { type Place, stillUnder } from "./spelling.ts";

interface LandedFinding {
  readonly start: number;
  readonly edited: boolean;
}

export interface Landing {
  readonly finding: LandedFinding | null;
  readonly misspelling: DecorationSet;
}

export const LANDED_CLASS = "landed";

const NOWHERE: Landing = { finding: null, misspelling: DecorationSet.empty };

const key = new PluginKey<Landing>("landing");

const inFocusMode = () => document.body.classList.contains("focus");

function whileTheCaretIsInItsElement(
  finding: LandedFinding | null,
  tr: Transaction,
  { selection: { $head } }: EditorState,
): LandedFinding | null {
  if (!finding || $head.depth === 0) return null;
  const start = $head.before(1);
  if (!tr.docChanged) return start === finding.start ? finding : null;
  const was = navigationMapping(tr).invert().map(start);
  return was === finding.start ? { start, edited: true } : null;
}

function whileTheCaretIsInItsWord(
  misspelling: DecorationSet,
  tr: Transaction,
  { doc, selection: { head } }: EditorState,
): DecorationSet {
  const followed = tr.docChanged ? misspelling.map(tr.mapping, doc) : misspelling;
  const word = followed.find()[0];
  return word && word.from <= head && head <= word.to && stillUnder(doc, word)
    ? followed
    : DecorationSet.empty;
}

export const landing = new Plugin<Landing>({
  key,
  state: {
    init: () => NOWHERE,
    apply(tr, was, _before, state) {
      if (was === NOWHERE && !tr.getMeta(key)) return was;
      const awaitingACaretInText = !tr.docChanged && state.selection.$head.depth === 0;
      if (awaitingACaretInText) return was;
      const next: Landing = {
        finding: whileTheCaretIsInItsElement(was.finding, tr, state),
        misspelling: whileTheCaretIsInItsWord(was.misspelling, tr, state),
        ...(tr.getMeta(key) as Partial<Landing> | undefined),
      };
      return next.finding === null && next.misspelling === DecorationSet.empty ? NOWHERE : next;
    },
  },
  props: { decorations: (state) => landingIn(state).misspelling },
});

export const landingIn = (state: EditorState): Landing => key.getState(state) ?? NOWHERE;

export const landAgain = (tr: Transaction, landed: Landing): Transaction => tr.setMeta(key, landed);

export function landOnMisspelling(tr: Transaction, { from, to }: Place): Transaction {
  if (!inFocusMode()) return tr;
  const word = tr.doc.textBetween(from, to);
  const misspelling = DecorationSet.create(tr.doc, [
    Decoration.inline(from, to, { class: LANDED_CLASS }, { word }),
  ]);
  return tr.setMeta(key, { misspelling } satisfies Partial<Landing>);
}

export function landOnFinding({ state, dispatch }: EditorView): void {
  if (!inFocusMode()) return;
  const finding = { start: state.selection.$head.before(1), edited: false };
  dispatch(state.tr.setMeta(key, { finding } satisfies Partial<Landing>));
}

export function forgetLanding(view: EditorView): void {
  if (landingIn(view.state) !== NOWHERE) view.dispatch(landAgain(view.state.tr, NOWHERE));
}
