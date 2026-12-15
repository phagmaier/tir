import { describe, expect, it } from "vitest";
import { DATE_UNKNOWN, errorMessage, recordedAt, restoredName, sentence } from "./messages.ts";

describe("errorMessage", () => {
  it("passes on a command's rejection, which Tauri gives as the Rust side's text", () => {
    expect(errorMessage("Permission denied (os error 13)")).toBe("Permission denied (os error 13)");
  });

  it("gives a thrown error's message without its name", () => {
    expect(errorMessage(new TypeError("Disk full"))).toBe("Disk full");
  });
});

describe("sentence", () => {
  it("ends a Rust system error, which has no full stop, with one", () => {
    expect(sentence("Permission denied (os error 13)")).toBe("Permission denied (os error 13).");
  });

  it.each(["No space left on device.", "Is the disk full?", "Not found!"])(
    "keeps “%s” as it ends",
    (text) => {
      expect(sentence(text)).toBe(text);
    },
  );
});

describe("recordedAt", () => {
  const now = new Date(2026, 11, 15, 10, 0);
  const at = (year: number) => new Date(year, 11, 14, 15, 42, 7).getTime();

  it("gives a date this year by month, day and time to the minute", () => {
    expect(recordedAt(at(2026), now)).toMatch(/^Dec 14, 3:42\sPM$/);
  });

  it("adds the year to a date in another year", () => {
    expect(recordedAt(at(2025), now)).toMatch(/^Dec 14, 2025, 3:42\sPM$/);
    expect(recordedAt(at(2027), now)).toMatch(/^Dec 14, 2027, 3:42\sPM$/);
  });

  it("gives seconds when asked", () => {
    expect(recordedAt(at(2026), now, "second")).toMatch(/^Dec 14, 3:42:07\sPM$/);
    expect(recordedAt(at(2025), now, "second")).toMatch(/^Dec 14, 2025, 3:42:07\sPM$/);
  });

  it.each([1e13 * 1000, -1e13 * 1000])(
    "says the date is unknown for %d ms, outside what a date can hold",
    (date) => {
      expect(recordedAt(date, now)).toBe(DATE_UNKNOWN);
      expect(recordedAt(date, now, "second")).toBe(DATE_UNKNOWN);
    },
  );
});

describe("restoredName", () => {
  const now = new Date(2026, 11, 15, 10, 0);
  const at = (year: number) => new Date(year, 11, 14, 15, 42, 7).getTime();

  it("names a restored version after its draft and the day it was recorded", () => {
    expect(restoredName("First Draft", at(2026), now)).toBe("First Draft (from Dec 14)");
  });

  it("adds the year to a day in another year", () => {
    expect(restoredName("First Draft", at(2025), now)).toBe("First Draft (from Dec 14, 2025)");
  });

  it("adds the time, with plain spaces, when a draft already has the day's name", () => {
    const taken = new Set(["First Draft (from Dec 14)", "First Draft (from Dec 14, 2025)"]);
    expect(restoredName("First Draft", at(2026), now, taken)).toBe(
      "First Draft (from Dec 14, 3:42 PM)",
    );
    expect(restoredName("First Draft", at(2025), now, taken)).toBe(
      "First Draft (from Dec 14, 2025, 3:42 PM)",
    );
  });

  it("keeps the day alone when only another draft's restore has it", () => {
    const taken = new Set(["Second Draft (from Dec 14)"]);
    expect(restoredName("First Draft", at(2026), now, taken)).toBe("First Draft (from Dec 14)");
  });

  it("says only that it was restored when the date is unknown", () => {
    expect(restoredName("First Draft", 1e13 * 1000, now)).toBe("First Draft (restored)");
  });
});
