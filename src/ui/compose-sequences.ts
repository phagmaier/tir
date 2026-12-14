const SHORTEST_SEQUENCE = 2;

const KEYS_THAT_LEAVE_GTK_COMPOSING: ReadonlyMap<string, string> = new Map([
  ["!", "+"],
  ['"', "_~\u00af"],
  ["'", '"()+/^_b~\u00af\u00b8'],
  ["(", "0123456789BCDEFHIJKLMNOPQRSTUVWXYZbdefhijklmnopqstuvwxyz"],
  ["*", "'"],
  ["-", "-"],
  [".", "!'\u00b4"],
  ["1", "1"],
  ["?", "+^b"],
  ["U", " !\u00b8"],
  ["^", "!"],
  ["_", '!".;~'],
  ["`", '"()+^_b\u00af'],
  ["b", "!,\u00b8"],
  ["c", '"'],
  ["~", '"()+^b'],
  ["\u00af", '!".;~'],
  ["\u00b4", '"()+,/^_b~\u00af\u00b8'],
  ["(1", "0123456789"],
  ["(2", "0123456789"],
  ["(3", "0123456789"],
  ["(4", "0123456789"],
  ["U ", ","],
]);

export function composeSequenceTakesAnotherKey(typed: readonly string[]): boolean {
  if (typed.length < SHORTEST_SEQUENCE) return true;
  const last = typed[typed.length - 1] as string;
  const before = typed.slice(0, -1).join("");
  return KEYS_THAT_LEAVE_GTK_COMPOSING.get(before)?.includes(last) ?? false;
}
