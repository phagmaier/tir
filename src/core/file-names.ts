const NAME_BYTES = 120;
const ENTRY_BYTES = 255;
const DEVICE_NAME_MARK = "_";

const WINDOWS_DEVICE_NAME = /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?=\.|$)/iu;
const CONTROL_OR_DIRECTION_MARK = /[\p{Cc}\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu;
const LONE_SURROGATE = /\p{Cs}/gu;
const LEADING_DOTS_AND_SPACES = /^[.\s]+/u;
const TRAILING_DOTS_AND_SPACES = /[.\s]+$/u;
const TEMPORARY_ENDING = /\.tmp$/iu;
const SPACES_AND_HYPHENS = /[\s-]+/gu;

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function safeName(title: string): string {
  const name = title
    .normalize("NFC")
    .replace(LONE_SURROGATE, "")
    .replace(CONTROL_OR_DIRECTION_MARK, " ")
    .replace(/:(?=\s)/g, " -")
    .replace(/[/\\|:]/g, "-")
    .replace(/"/g, "'")
    .replace(/[*?<>]/g, "")
    .replace(/\s+/gu, " ")
    .replace(LEADING_DOTS_AND_SPACES, "");
  return fittedName(name, NAME_BYTES).replace(TEMPORARY_ENDING, "$&_");
}

export function exportName(title: string): string {
  return safeName(title).replace(SPACES_AND_HYPHENS, "-");
}

export function uniqueName(
  title: string,
  taken: Iterable<string>,
  extensions: readonly string[] = [""],
): string {
  const keys = new Set(Array.from(taken, foldedName));
  const free = (name: string) =>
    extensions.every((extension) => !keys.has(foldedName(name + extension)));
  const base = safeName(title);
  if (free(base)) return base;
  for (let n = 2; ; n++) {
    const suffix = ` ${n}`;
    const name = fittedName(base, NAME_BYTES - suffix.length) + suffix;
    if (free(name)) return name;
  }
}

export function isSafeName(name: string): boolean {
  return (
    name !== "" &&
    !name.startsWith(".") &&
    !/[/\\\0]|\p{Cs}/u.test(name) &&
    utf8Length(name) <= ENTRY_BYTES
  );
}

export type FolderNameProblem = "empty" | "hidden" | "slash" | "control" | "long";

const SLASH = /[/\\]/u;
const UNTYPABLE = /[\p{Cc}\p{Cs}\u200E\u200F\u202A-\u202E\u2066-\u2069]/u;

export function folderNameProblem(name: string): FolderNameProblem | null {
  if (name === "") return "empty";
  if (name.startsWith(".")) return "hidden";
  if (SLASH.test(name)) return "slash";
  if (UNTYPABLE.test(name)) return "control";
  if (utf8Length(name) > ENTRY_BYTES) return "long";
  return null;
}

function foldedName(name: string): string {
  return name.normalize("NFC").toLowerCase().toUpperCase().toLowerCase().normalize("NFC");
}

function fittedName(name: string, bytes: number): string {
  let cut = "";
  let length = 0;
  for (const { segment } of segmenter.segment(name)) {
    length += utf8Length(segment);
    if (length > bytes) break;
    cut += segment;
  }
  cut = cut.replace(TRAILING_DOTS_AND_SPACES, "");
  return cut === "" ? "Untitled" : cut.replace(WINDOWS_DEVICE_NAME, `$1${DEVICE_NAME_MARK}`);
}

function utf8Length(text: string): number {
  let length = 0;
  for (const char of text) {
    const code = char.codePointAt(0) as number;
    length += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return length;
}
