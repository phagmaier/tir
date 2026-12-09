import { afterEach, describe, expect, it, vi } from "vitest";
import { CommandError } from "./ipc.ts";
import { reconcileDraftCopy, saveDraft } from "./library.ts";
import { DraftChanged } from "./saving.ts";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

afterEach(() => {
  invoke.mockReset();
});

const salt = { folder: "Salt Line" };
const texts = { draft: '{"format": "tir-draft"}\n', copy: "INT. HARBOUR OFFICE - NIGHT\n" };
const CHANGED = "“First Draft.tir” has changed on disk since Tir read it.";

describe("a save the library refuses", () => {
  it("rejects with DraftChanged, carrying the command's message, when the draft changed on disk", async () => {
    invoke.mockRejectedValue({ kind: "changed", message: CHANGED });
    const saving = saveDraft(salt, "First Draft.tir", texts);
    await expect(saving).rejects.toBeInstanceOf(DraftChanged);
    await expect(saving).rejects.toThrow(CHANGED);
    const reconciling = reconcileDraftCopy(salt, "First Draft.tir", texts.copy);
    await expect(reconciling).rejects.toBeInstanceOf(DraftChanged);
    await expect(reconciling).rejects.toThrow(CHANGED);
  });

  it("rejects with the command's error for its other failures and passes Tauri's own string on", async () => {
    invoke.mockRejectedValueOnce({
      kind: "other",
      message: "No space left on device (os error 28)",
    });
    const failed = await saveDraft(salt, "First Draft.tir", texts).catch((error: unknown) => error);
    expect(failed).toBeInstanceOf(CommandError);
    expect(failed).toMatchObject({
      kind: "other",
      message: "No space left on device (os error 28)",
    });
    expect(failed).not.toBeInstanceOf(DraftChanged);

    invoke.mockRejectedValueOnce("Command write_draft not found");
    await expect(saveDraft(salt, "First Draft.tir", texts)).rejects.toBe(
      "Command write_draft not found",
    );
  });
});
