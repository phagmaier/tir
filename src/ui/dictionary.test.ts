import { afterEach, expect, it, vi } from "vitest";
import { SCREENPLAY_WORDS } from "../core/spelling.ts";
import { loadDictionary } from "./dictionary.ts";
import { bundledFile } from "./fixtures/dictionary.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

function servingTheDictionary(status = 200): string[] {
  const fetched: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    fetched.push(url);
    const name = new URL(url, "tir://page").pathname.split("/").at(-1) ?? "";
    const text = bundledFile(name);
    return new Response(status === 200 ? text : "", { status });
  });
  return fetched;
}

it("reads both of the dictionary's files from the page's own address, with the words screenplays use", async () => {
  const fetched = servingTheDictionary();
  const dictionary = await loadDictionary();
  expect(fetched.map((url) => new URL(url, "tir://page").pathname).toSorted()).toEqual([
    "/src/ui/dictionary/en_US.aff",
    "/src/ui/dictionary/en_US.dic",
  ]);
  expect(dictionary.has("receives")).toBe(true);
  expect(SCREENPLAY_WORDS.filter((word) => !dictionary.has(word))).toEqual([]);
  expect(dictionary.has("recieves")).toBe(false);
});

it("refuses with the status of a file the page did not serve", async () => {
  servingTheDictionary(404);
  await expect(loadDictionary()).rejects.toThrow("The dictionary could not be loaded (404).");
});
