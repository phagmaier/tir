import { capitals } from "./format.ts";

export const SCENE_PREFIX = /^(int\.?\/\s?ext|ext\.?\/\s?int|int|ext|est|i\/e)\.?(?=\s)/i;
export const TIME_SEPARATOR = " - ";

const PART_OF_DAY =
  "DAY|NIGHT|DAWN|SUNRISE|MORNING|NOON|MIDDAY|AFTERNOON|EVENING|DUSK|SUNSET|TWILIGHT|MIDNIGHT";
const KNOWN_TIME = [
  `(?:EARLY |LATE )?(?:THE (?=NEXT|SAME)|(?:LATER )?THAT )?(?:(?:NEXT|SAME) )?(?:EARLY |LATE )?(?:${PART_OF_DAY})`,
  "(?:MOMENTS )?LATER",
  "CONTINUOUS",
  "SAME(?: TIME)?",
].join("|");
const DASH = "(?:--?|–|—)";
const TIMES_AT_END = new RegExp(`(?: ${DASH}(?: (?:${KNOWN_TIME}))?)+$`, "u");
const DASHES_AT_START = new RegExp(`^(?: ${DASH})+(?= )`, "u");
const SPACED_SLASH = /^(?:((?:INT|EXT)\.?) ?\/ ?(?=(?:INT|EXT)\b)|(I) ?\/ ?(?=E\b))/u;
const SPACES = /\s+/gu;

export function locationIn(heading: string): string {
  const shown = capitals(heading.normalize("NFC"))
    .replace(SPACES, " ")
    .trim()
    .replace(SPACED_SLASH, "$1$2/");
  const prefix = SCENE_PREFIX.exec(shown);
  if (!prefix) return "";
  return shown
    .slice(prefix[0].length)
    .replace(TIMES_AT_END, "")
    .replace(DASHES_AT_START, "")
    .trim();
}
