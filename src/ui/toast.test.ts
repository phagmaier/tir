// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { toaster } from "./toast.ts";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("shows its words for a moment", () => {
  const element = document.createElement("div");
  const toast = toaster(element);
  toast("Up to date on GitHub.");
  expect(element.textContent).toBe("Up to date on GitHub.");
  expect(element.classList.contains("show")).toBe(true);
  vi.advanceTimersByTime(2199);
  expect(element.classList.contains("show")).toBe(true);
  vi.advanceTimersByTime(1);
  expect(element.classList.contains("show")).toBe(false);
});

it("shows a newer toast for its whole moment", () => {
  const element = document.createElement("div");
  const toast = toaster(element);
  toast("Spell check is off");
  vi.advanceTimersByTime(2000);
  toast("No misspellings");
  vi.advanceTimersByTime(2000);
  expect(element.textContent).toBe("No misspellings");
  expect(element.classList.contains("show")).toBe(true);
  vi.advanceTimersByTime(200);
  expect(element.classList.contains("show")).toBe(false);
});
