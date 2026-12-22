export const COULD_NOT_READ_LIBRARY = "Tir could not read the library";

export const SHOW_IN_FOLDER = "Show in folder";

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function sentence(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

export const COUNT = new Intl.NumberFormat("en-US");

export function counted(count: number, thing: string): string {
  return `${count} ${thing}${count === 1 ? "" : "s"}`;
}

export function couldNotSave(name: string): string {
  return `Tir could not save “${name}”`;
}

const dated = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    ...options,
  });

const RECORDED: Readonly<
  Record<"thisYear" | "otherYear", Readonly<Record<Precision, Intl.DateTimeFormat>>>
> = {
  thisYear: { minute: dated({}), second: dated({ second: "2-digit" }) },
  otherYear: {
    minute: dated({ year: "numeric" }),
    second: dated({ year: "numeric", second: "2-digit" }),
  },
};

export type Precision = "minute" | "second";

export const DATE_UNKNOWN = "Date unknown";

export function knownDate(date: number): Date | null {
  const when = new Date(date);
  return Number.isNaN(when.getTime()) ? null : when;
}

export function recordedAt(date: number, now: Date, precision: Precision = "minute"): string {
  const when = knownDate(date);
  if (!when) return DATE_UNKNOWN;
  const year = when.getFullYear() === now.getFullYear() ? "thisYear" : "otherYear";
  return RECORDED[year][precision].format(when);
}

const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const DAY_IN_ANOTHER_YEAR = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

export function dayOf(when: Date, now: Date): string {
  return (when.getFullYear() === now.getFullYear() ? DAY : DAY_IN_ANOTHER_YEAR).format(when);
}

export function restoredName(
  draft: string,
  date: number,
  now: Date,
  taken: ReadonlySet<string> = new Set(),
): string {
  const when = knownDate(date);
  if (!when) return `${draft} (restored)`;
  const byDay = `${draft} (from ${dayOf(when, now)})`;
  if (!taken.has(byDay)) return byDay;
  return `${draft} (from ${recordedAt(date, now).replaceAll(" ", " ")})`;
}
