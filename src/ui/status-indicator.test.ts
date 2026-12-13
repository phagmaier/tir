// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { type BackupStatus, NOT_CONNECTED } from "./backup.ts";
import { painted } from "./fixtures/waits.ts";
import { statusIndicator } from "./status-indicator.ts";

const backedUp: BackupStatus = {
  ...NOT_CONNECTED,
  state: "backedUp",
  remote: "git@github.com:you/screenplays.git",
  backedUp: Date.now(),
  private: true,
};

function shown() {
  const bar = document.createElement("div");
  document.body.append(bar);
  const indicator = statusIndicator(bar, () => {});
  const { element } = indicator;
  const label = element.querySelector(".status-label") as HTMLElement;
  return { bar, indicator, element, label };
}

it("draws a newly shown script's saved state at once, and other changes after the next frame", async () => {
  const { indicator, element, label } = shown();
  indicator.saved({ state: "saving" });
  expect(element.dataset.saved).toBe("saved");
  expect(label.textContent).toBe("Saved locally");
  await painted();
  expect(element.dataset.saved).toBe("saving");
  expect(label.textContent).toBe("Saving…");
  indicator.savedAtOnce({ state: "failed", problem: "No space left on device." });
  expect(element.dataset.saved).toBe("failed");
  expect(label.textContent).toBe("Not saved");
  expect(element.title).toMatch(/^Not saved: No space left on device\. /);
  expect(element.dataset.tone).toBe("danger");
});

it("is one button with one glyph and one label, and no separator", () => {
  const { bar, element, label } = shown();
  expect([...bar.children]).toEqual([element]);
  expect(element.querySelectorAll("svg")).toHaveLength(1);
  expect(element.textContent).toBe(label.textContent);
});

it("names the button with its label and both states in full", async () => {
  const { indicator, element } = shown();
  expect(element.getAttribute("aria-label")).toBe(
    "Saved locally. Saved on this machine only. No GitHub repository is connected yet.",
  );
  indicator.backup(backedUp);
  await painted();
  expect(element.getAttribute("aria-label")).toBe(
    "Saved on this machine. Backed up to GitHub just now.",
  );
  expect(element.title).toBe("Saved on this machine. Backed up to GitHub just now.");
  indicator.backup({ ...backedUp, state: "updating" });
  await painted();
  expect(element.getAttribute("aria-label")).toBe(
    "Updating. Saved on this machine. Bringing in changes from your other computer.",
  );
  indicator.backup({ ...backedUp, state: "paused", refused: "Not Tir’s." });
  await painted();
  expect(element.getAttribute("aria-label")).toBe(
    "Saved on this machine. Backup paused: Not Tir’s.",
  );
  expect(element.dataset.tone).toBe("warn");
});

it("keeps the width of the label a save swaps in, so saving moves nothing beside it", async () => {
  const { indicator, label } = shown();
  indicator.backup(backedUp);
  await painted();
  expect(label.textContent).toBe("Saved");
  expect(label.dataset.widest).toBe("Saving…");
  indicator.saved({ state: "saving" });
  await painted();
  expect(label.textContent).toBe("Saving…");
  expect(label.dataset.widest).toBe("Saved");
  indicator.backup({ ...backedUp, state: "paused", refused: "Not Tir’s." });
  await painted();
  expect(label.textContent).toBe("Backup paused");
  expect(label.dataset.widest).toBeUndefined();
});
