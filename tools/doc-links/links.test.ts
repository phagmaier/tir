import { expect, test } from "vitest";
import { brokenLinks, headingAnchors, linksIn } from "./links.ts";

test("headings anchor as GitHub names them: punctuation dropped, each space a hyphen, repeats numbered", () => {
  const markdown =
    "# M26 — Fit the workspace\n## Checked, don't redo\n### Tir → other readers\n## Rust\n### Rust\n## Rust-1\n## Rust\n";
  expect([...headingAnchors(markdown)]).toEqual([
    "m26--fit-the-workspace",
    "checked-dont-redo",
    "tir--other-readers",
    "rust",
    "rust-1",
    "rust-1-1",
    "rust-2",
  ]);
});

test("headings and links in fenced code or code spans don't count", () => {
  const markdown =
    "```sh\n# Edit.\n[a](missing.md)\n```\n# Kept\nUse `[b](missing.md)` or [c](kept.md)\n";
  expect([...headingAnchors(markdown)]).toEqual(["kept"]);
  expect(linksIn(markdown)).toEqual([{ line: 6, target: "kept.md" }]);
});

test("reports missing files and headings by line, resolving each link from its own folder", () => {
  const docs: Record<string, string> = {
    "README.md":
      "# Tir\n[Setup](docs/dev.md#setting-up)\n[Gone](docs/gone.md)\n[Top](#tir)\n[Nowhere](#nowhere)\n",
    "docs/dev.md":
      "# Dev\n## Setting up\n[Back](../README.md#tir) [Art](../src/art.png#top) [Site](https://example.com/a.md#b) [Study](index.html?view=dialogue#writing) [Old](../README.md#install)\n",
  };
  const existing = new Set([...Object.keys(docs), "src/art.png", "docs/index.html"]);
  expect(
    brokenLinks(Object.keys(docs), {
      read: (file) => docs[file] as string,
      exists: (path) => existing.has(path),
    }),
  ).toEqual([
    { file: "README.md", line: 3, target: "docs/gone.md", missing: "file" },
    { file: "README.md", line: 5, target: "#nowhere", missing: "heading" },
    { file: "docs/dev.md", line: 3, target: "../README.md#install", missing: "heading" },
  ]);
});
