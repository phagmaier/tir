import type { Node, Schema } from "prosemirror-model";
import { type EditorStateConfig, Plugin, type Transaction } from "prosemirror-state";
import { Step, StepMap, StepResult } from "prosemirror-transform";
import type { Annotation } from "../core/model.ts";

const NONE: readonly Annotation[] = Object.freeze([]);
const listByDoc = new WeakMap<Node, readonly Annotation[]>();

export const annotationsIn = (doc: Node): readonly Annotation[] => listByDoc.get(doc) ?? NONE;

interface ListJson {
  readonly before: readonly Annotation[];
  readonly after: readonly Annotation[];
}

export class AnnotationListStep extends Step {
  readonly before: readonly Annotation[];
  readonly after: readonly Annotation[];

  constructor(before: readonly Annotation[], after: readonly Annotation[]) {
    super();
    this.before = before;
    this.after = after;
  }

  apply(doc: Node): StepResult {
    return StepResult.ok(doc.type.create(doc.attrs, doc.content, doc.marks));
  }

  override getMap(): StepMap {
    return StepMap.empty;
  }

  invert(): Step {
    return new AnnotationListStep(this.after, this.before);
  }

  map(): Step {
    return this;
  }

  override toJSON(): ListJson & { readonly stepType: string } {
    return { stepType: "annotationList", before: this.before, after: this.after };
  }

  static override fromJSON(_schema: Schema, json: ListJson): AnnotationListStep {
    return new AnnotationListStep(json.before, json.after);
  }
}

Step.jsonID("annotationList", AnnotationListStep);

export function listingAnnotations(tr: Transaction, list: readonly Annotation[]): Transaction {
  const listed = tr.steps.findLast((step) => step instanceof AnnotationListStep);
  const before = listed instanceof AnnotationListStep ? listed.after : annotationsIn(tr.before);
  return tr.step(new AnnotationListStep(before, list));
}

export interface AnnotatedConfig extends EditorStateConfig {
  readonly annotations?: readonly Annotation[] | undefined;
}

export const annotationList = new Plugin<readonly Annotation[]>({
  state: {
    init(config: AnnotatedConfig, state) {
      const list = config.annotations ?? annotationsIn(state.doc);
      listByDoc.set(state.doc, list);
      return list;
    },
    apply(tr, list, _before, state) {
      const listed = tr.steps.findLast((step) => step instanceof AnnotationListStep);
      const next = listed instanceof AnnotationListStep ? listed.after : list;
      listByDoc.set(state.doc, next);
      return next;
    },
  },
});
