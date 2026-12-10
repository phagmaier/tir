// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { statusIndicator } from "./status-indicator.ts";

const nextFrame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve)));

it("draws a newly shown script's saved state at once, and other changes after the next frame", async () => {
  const bar = document.createElement("div");
  document.body.append(bar);
  const indicator = statusIndicator(bar, () => {});
  const drawn = () => bar.querySelector<HTMLElement>(".saved")?.dataset.state;
  indicator.saved({ state: "saving" });
  expect(drawn()).toBe("saved");
  await nextFrame();
  expect(drawn()).toBe("saving");
  indicator.savedAtOnce({ state: "failed", problem: "No space left on device." });
  expect(drawn()).toBe("failed");
  expect(indicator.element.title).toMatch(/^Not saved: No space left on device\. /);
  expect(indicator.element.classList.contains("warn")).toBe(true);
});
