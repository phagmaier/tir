export type EscapeTaker = (event: KeyboardEvent) => boolean;

const takersOpenedLastFirst: EscapeTaker[] = [];

function offerEscape(event: KeyboardEvent): void {
  if (event.isComposing || event.key !== "Escape") return;
  for (const taker of takersOpenedLastFirst) {
    if (!taker(event)) continue;
    event.preventDefault();
    event.stopPropagation();
    return;
  }
}

export function takeEscape(taker: EscapeTaker): void {
  if (takersOpenedLastFirst.includes(taker)) return;
  takersOpenedLastFirst.unshift(taker);
  if (takersOpenedLastFirst.length === 1) addEventListener("keydown", offerEscape, true);
}

export function releaseEscape(taker: EscapeTaker): void {
  const at = takersOpenedLastFirst.indexOf(taker);
  if (at < 0) return;
  takersOpenedLastFirst.splice(at, 1);
  if (takersOpenedLastFirst.length === 0) removeEventListener("keydown", offerEscape, true);
}
