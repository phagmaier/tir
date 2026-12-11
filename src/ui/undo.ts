import { closeHistory, history } from "prosemirror-history";
import { type Command, Plugin, PluginKey, type Transaction } from "prosemirror-state";

const own = new PluginKey("ownStep");

export const newStep = (tr: Transaction): Transaction => closeHistory(tr);

export const ownStep = (tr: Transaction): Transaction => closeHistory(tr).setMeta(own, true);

export const asOwnStep =
  (command: Command): Command =>
  (state, dispatch, view) =>
    command(state, dispatch && ((tr) => dispatch(ownStep(tr))), view);

const closeHistoryAfterOwnStep = new Plugin({
  key: own,
  appendTransaction: (transactions, _before, state) =>
    transactions.some((tr) => tr.getMeta(own)) ? closeHistory(state.tr) : null,
});

export const undoHistory: readonly Plugin[] = [history(), closeHistoryAfterOwnStep];
