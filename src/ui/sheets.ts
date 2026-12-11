import { el } from "./dom.ts";
import { PITCH_PX, type Printed, type Sheet } from "./projection.ts";

export class SheetLayer {
  readonly dom: HTMLElement = el("div", "sheets");
  private shown: readonly Sheet[] = [];

  constructor() {
    this.dom.setAttribute("aria-hidden", "true");
  }

  update(sheets: readonly Sheet[]): void {
    const children = this.dom.children;
    while (children.length > sheets.length) children[children.length - 1]?.remove();
    sheets.forEach((sheet, p) => {
      let dom = children[p] as HTMLElement | undefined;
      if (!dom) {
        dom = el("div", "sheet");
        dom.style.top = `${p * PITCH_PX}px`;
        this.dom.append(dom);
      } else if (sameSheet(this.shown[p], sheet)) {
        return;
      }
      dom.replaceChildren(...draw(sheet));
    });
    this.shown = sheets;
  }
}

function sameSheet(a: Sheet | undefined, b: Sheet): boolean {
  if (!a || a.label !== b.label || a.printed.length !== b.printed.length) return false;
  return a.printed.every((p, i) => samePrinted(p, b.printed[i] as Printed));
}

function samePrinted(a: Printed, b: Printed): boolean {
  return a.text === b.text && a.topPx === b.topPx && a.xIn === b.xIn;
}

function draw(sheet: Sheet): HTMLElement[] {
  const marks: HTMLElement[] = sheet.label ? [el("span", "page-number", sheet.label)] : [];
  for (const { text, topPx, xIn } of sheet.printed) {
    const mark = el("span", "printed", text);
    mark.style.cssText = `top: ${topPx}px; left: ${xIn}in`;
    marks.push(mark);
  }
  return marks;
}
