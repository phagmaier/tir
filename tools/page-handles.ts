import type { ToolHandles } from "../src/ui/development.ts";

interface PageHandles {
  readonly tirView: ToolHandles["view"];
  readonly tirDesk: ToolHandles["desk"];
}

export function handles(): Pick<ToolHandles, "view" | "desk"> {
  const { tirView: view, tirDesk: desk } = globalThis as unknown as PageHandles;
  return { view, desk };
}
