import { LayoutCache } from "../../src/core/layout.ts";
import type { Element } from "../../src/core/model.ts";
import { AT_SENTENCE_ENDS, pieceCuts } from "../../src/core/paginate-cuts.ts";
import { inCapitals } from "./line-kinds.ts";
import type { LinePosition, Note, PageFromOne } from "./rebuilt.ts";

export interface PageJoin {
  readonly element: number;
  readonly startOnPageBefore: number;
  readonly endOnPageBefore: number;
  readonly offset: number;
  readonly rowsLeftBefore: number;
  readonly page: PageFromOne;
}

export interface Script {
  readonly elements: Element[];
  readonly starts: (LinePosition | null)[];
}

const SENTENCE_END = /[.!?]+["'”’)\]]*$/;

export function settleActionBreaks(script: Script, joins: readonly PageJoin[]): Note[] {
  const layouts = new LayoutCache();
  const notes: Note[] = [];
  for (const join of joins.toReversed()) {
    const insideBrokenWord = join.endOnPageBefore === join.offset;
    if (insideBrokenWord) continue;
    const element = script.elements[join.element] as Element;
    const before = element.text.slice(join.startOnPageBefore, join.endOnPageBefore);
    const after = element.text.slice(join.offset);
    const paragraphs = paragraphsIn(layouts, before, after, join.rowsLeftBefore);
    if (paragraphs === "two") {
      splitAt(script, join);
      continue;
    }
    if (!SENTENCE_END.test(before)) {
      const text = `${element.text.slice(0, join.endOnPageBefore)}\n${after}`;
      script.elements[join.element] = { ...element, text };
    }
    if (paragraphs === "one or two") {
      notes.push({
        page: join.page,
        text: "action at the top may continue the last page's paragraph or start its own: read as one",
      });
    }
  }
  return notes;
}

function paragraphsIn(
  layouts: LayoutCache,
  before: string,
  after: string,
  rowsLeft: number,
): "one" | "two" | "one or two" {
  const linesOf = (text: string) => layouts.layout({ type: "action", text }).lines.length;
  const placedIn = (rows: number, text: string) =>
    pieceCuts(
      layouts,
      { index: 0, type: "action", text, startInElement: 0, centred: false },
      AT_SENTENCE_ENDS,
    ).findLast((cut) => cut.headLines <= rows)?.head.text;

  const afterLines = linesOf(after);
  if (afterLines === 1 && inCapitals(after)) return "two";
  const separator = SENTENCE_END.test(before) ? " " : "\n";
  const joined = `${before}${separator}${after}`;
  const couldBeOne = placedIn(linesOf(before) + rowsLeft, joined) === before;
  const rowsForSecond = rowsLeft - 1;
  const couldBeTwo = afterLines > rowsForSecond && placedIn(rowsForSecond, after) === undefined;
  if (couldBeOne === couldBeTwo) return "one or two";
  return couldBeTwo ? "two" : "one";
}

function splitAt({ elements, starts }: Script, join: PageJoin): void {
  const { element: index, endOnPageBefore, offset } = join;
  const element = elements[index] as Element;
  elements.splice(
    index,
    1,
    { ...element, text: element.text.slice(0, endOnPageBefore) },
    { ...element, text: element.text.slice(offset) },
  );
  starts.forEach((start, i) => {
    if (!start || start.element < index) return;
    if (start.element > index) starts[i] = { ...start, element: start.element + 1 };
    else if (start.offset >= offset) {
      starts[i] = { ...start, element: start.element + 1, offset: start.offset - offset };
    }
  });
}
