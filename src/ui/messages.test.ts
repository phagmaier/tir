import { describe, expect, it } from "vitest";
import { errorMessage, sentence } from "./messages.ts";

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
