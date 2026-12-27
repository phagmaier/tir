import { Mark, type MarkSpec, type Node, Schema } from "prosemirror-model";
import { TextSelection, type Transaction } from "prosemirror-state";
import {
  type Anchor,
  type Annotations,
  ELEMENT_TYPES,
  type Element,
  type ElementType,
  FLAGS,
  normaliseAnchors,
  normaliseSpans,
  STYLES,
  type Style,
} from "../core/model.ts";
import { annotationsIn } from "./annotation-list.ts";

const tags = { bold: "strong", italic: "em", underline: "u" } as const;

function styleMark(style: Style): MarkSpec {
  const tag = tags[style];
  return { parseDOM: [{ tag }], toDOM: () => [tag, 0] };
}

export const schema = new Schema({
  nodes: {
    doc: { content: "element+" },
    element: {
      content: "text*",
      attrs: {
        type: {
          default: "action",
          validate: (value) => {
            if (!ELEMENT_TYPES.includes(value)) throw new RangeError(`Unknown element: ${value}`);
          },
        },
        ...Object.fromEntries(FLAGS.map((flag) => [flag, { default: false, validate: "boolean" }])),
      },
      whitespace: "pre",
      parseDOM: [{ tag: "p" }],
      toDOM: () => ["p", 0],
    },
    text: {},
  },
  marks: {
    bold: styleMark("bold"),
    italic: styleMark("italic"),
    underline: styleMark("underline"),
    anchor: {
      attrs: { id: { validate: "string" } },
      inclusive: false,
      excludes: "",
      toDOM: () => ["span", 0],
    },
  },
});

export const elementTypeOf = (node: Node) => node.attrs.type as ElementType;

export const anchorIdOf = (mark: Mark): string | undefined =>
  mark.type === schema.marks.anchor ? (mark.attrs.id as string) : undefined;

const isStyle = (name: string): name is Style => (STYLES as readonly string[]).includes(name);

export function newElement(type: ElementType): Node {
  return schema.node("element", { type }, type === "parenthetical" ? schema.text("()") : undefined);
}

export const caretOffsetInNew = (node: Node) => (elementTypeOf(node) === "parenthetical" ? 1 : 0);

export function startElement(tr: Transaction, pos: number, type: ElementType): Transaction {
  const node = newElement(type);
  tr.insert(pos, node);
  return tr.setSelection(TextSelection.create(tr.doc, pos + 1 + caretOffsetInNew(node)));
}

export function textRange(node: Node) {
  const text = node.textContent;
  if (elementTypeOf(node) !== "parenthetical") return { start: 0, end: text.length };
  const start = text.startsWith("(") ? 1 : 0;
  const end = text.endsWith(")") ? text.length - 1 : text.length;
  return { start, end };
}

export function toNode(element: Element, anchors: readonly Anchor[] = []): Node {
  const boundaries = new Set([0, element.text.length]);
  for (const style of STYLES) {
    for (const [start, end] of element[style] ?? []) {
      boundaries.add(start);
      boundaries.add(end);
    }
  }
  for (const [start, end] of anchors) {
    boundaries.add(start);
    boundaries.add(end);
  }
  const offsets = [...boundaries].sort((a, b) => a - b);
  const spans = [];
  for (let i = 1; i < offsets.length; i++) {
    const start = offsets[i - 1] as number;
    const end = offsets[i] as number;
    const active = STYLES.filter((style) =>
      element[style]?.some(([from, to]) => from <= start && end <= to),
    );
    const marks = active.map((style) => schema.mark(style));
    for (const [from, to, id] of anchors) {
      if (from <= start && end <= to) marks.push(schema.marks.anchor.create({ id }));
    }
    spans.push(schema.text(element.text.slice(start, end), Mark.setFrom(marks)));
  }
  return schema.node(
    "element",
    { type: element.type, ...Object.fromEntries(FLAGS.map((flag) => [flag, !!element[flag]])) },
    spans,
  );
}

export function toDocument(elements: readonly Element[], annotations?: Annotations): Node {
  const anchors = annotations?.list.length ? annotations.anchors : [];
  return schema.node(
    "doc",
    null,
    elements.length
      ? elements.map((element, i) => toNode(element, anchors[i]))
      : [schema.node("element")],
  );
}

export function fromNode(node: Node): Element {
  const spans: Record<Style, [number, number][]> = { bold: [], italic: [], underline: [] };
  node.forEach((text, offset) => {
    for (const mark of text.marks) {
      const { name } = mark.type;
      if (isStyle(name)) spans[name].push([offset, offset + text.nodeSize]);
    }
  });
  return {
    type: elementTypeOf(node),
    text: node.textContent,
    ...Object.fromEntries(FLAGS.filter((flag) => node.attrs[flag]).map((flag) => [flag, true])),
    ...Object.fromEntries(
      STYLES.filter((style) => spans[style].length).map((style) => [
        style,
        normaliseSpans(spans[style]),
      ]),
    ),
  };
}

const elementByNode = new WeakMap<Node, Element>();

export function anchorsIn(node: Node): Anchor[] {
  const anchors: Anchor[] = [];
  node.forEach((text, offset) => {
    for (const mark of text.marks) {
      const id = anchorIdOf(mark);
      if (id !== undefined) anchors.push([offset, offset + text.nodeSize, id]);
    }
  });
  return normaliseAnchors(anchors);
}

const anchorsByNode = new WeakMap<Node, readonly Anchor[]>();

export function annotationsOf(doc: Node): Annotations | undefined {
  const list = annotationsIn(doc);
  if (list.length === 0) return undefined;
  const listed = new Set(list.map(({ id }) => id));
  const anchors: (readonly Anchor[])[] = [];
  doc.forEach((node) => {
    let found = anchorsByNode.get(node);
    if (!found) {
      found = anchorsIn(node);
      anchorsByNode.set(node, found);
    }
    anchors.push(
      found.every(([, , id]) => listed.has(id))
        ? found
        : found.filter(([, , id]) => listed.has(id)),
    );
  });
  return { list, anchors };
}

export function fromDocument(doc: Node): Element[] {
  const elements: Element[] = [];
  doc.forEach((node) => {
    let element = elementByNode.get(node);
    if (!element) {
      element = fromNode(node);
      elementByNode.set(node, element);
    }
    elements.push(element);
  });
  return elements;
}
