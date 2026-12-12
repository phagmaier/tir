import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, vi } from "vitest";

export async function inAnEmptyKit<Module>(load: () => Promise<Module>): Promise<Module> {
  const parent = mkdtempSync(join(tmpdir(), "tir-trial-test-"));
  afterAll(() => {
    rmSync(parent, { recursive: true, force: true });
  });
  vi.stubEnv("TMPDIR", parent);
  try {
    return await load();
  } finally {
    vi.unstubAllEnvs();
  }
}
