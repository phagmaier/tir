import type { EditorState, Plugin, PluginView, Transaction } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";

export interface PluginViewHostOptions {
  readonly focus: () => void;
  readonly beforeSwap?: (
    transactions: readonly Transaction[],
    before: EditorState,
    after: EditorState,
  ) => void;
}

export interface PluginViewHost {
  readonly view: EditorView;
  readonly state: EditorState;
  replaceState(next: EditorState): void;
  remount(): void;
}

export function pluginViewHost(
  initial: EditorState,
  plugin: Plugin,
  { focus, beforeSwap }: PluginViewHostOptions,
): PluginViewHost {
  let state = initial;
  const views = new Set<PluginView>();
  const fake = {
    get state() {
      return state;
    },
    dispatch(tr: Transaction) {
      const { state: next, transactions } = state.applyTransaction(tr);
      beforeSwap?.(transactions, state, next);
      const previous = state;
      state = next;
      for (const each of views) each.update?.(view, previous);
    },
    focus,
  };
  const view = fake as unknown as EditorView;
  const mount = () => {
    const made: PluginView = plugin.spec.view?.(view) ?? {};
    views.add(made);
    return made;
  };
  let mounted = mount();
  return {
    view,
    get state() {
      return state;
    },
    replaceState(next: EditorState) {
      state = next;
    },
    remount() {
      mounted.destroy?.();
      views.delete(mounted);
      mounted = mount();
    },
  };
}
