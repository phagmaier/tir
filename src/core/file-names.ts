const NAME_BYTES = 120;
const ENTRY_BYTES = 255;
const TEMPORARY_SUFFIX_BYTES = 26;
const LONGEST_EXPORT_EXTENSION = ".fountain";
const EXPORT_SEPARATOR = " - ";
const DEVICE_NAME_MARK = "_";
const EXPORT_PART_BYTES = Math.floor(
  (ENTRY_BYTES -
    TEMPORARY_SUFFIX_BYTES -
    LONGEST_EXPORT_EXTENSION.length -
    EXPORT_SEPARATOR.length -
    DEVICE_NAME_MARK.length * 2) /
    2,
);

const WINDOWS_DEVICE_NAME = /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?=\.|$)/iu;
const CONTROL_OR_DIRECTION_MARK = /[\p{Cc}\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu;
const LONE_SURROGATE = /\p{Cs}/gu;
const LEADING_DOTS_AND_SPACES = /^[.\s]+/u;
const TRAILING_DOTS_AND_SPACES = /[.\s]+$/u;
const TEMPORARY_ENDING = /\.tmp$/iu;

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function safeName(title: string): string {
  return safePart(title, NAME_BYTES).replace(TEMPORARY_ENDING, "$&_");
}

export function draftExportBase(project: string, draft: string): string {
  return (
    safePart(project, EXPORT_PART_BYTES) + EXPORT_SEPARATOR + safePart(draft, EXPORT_PART_BYTES)
  );
}

function safePart(title: string, bytes: number): string {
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
  return fittedName(name, bytes);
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
