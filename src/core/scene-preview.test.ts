import { describe, expect, it } from "vitest";
import { dialogueScript } from "./fixtures/dialogue.ts";
import { action, cue, dialogue, heading, paren, transition } from "./fixtures/scripts.ts";
import type { Element } from "./model.ts";
import { paginate } from "./paginate.ts";
import { scenePreview } from "./scene-preview.ts";
import { ScriptMap } from "./script-map.ts";

const mapOf = (elements: readonly Element[]) => new ScriptMap(elements, paginate(elements));

describe("a scene's preview", () => {
  it("tells two scenes with one heading apart by their own page, Action and speakers", () => {
    const map = mapOf([
      heading("INT. FERRY TERMINAL - NIGHT"),
      action("Elin counts the last coins."),
      cue("ELIN"),
      dialogue("One short."),
      heading("INT. FERRY TERMINAL - NIGHT", { pageBreakBefore: true }),
      action("The shutters are down."),
      cue("JONAH"),
      dialogue("Closed."),
    ]);
    expect(scenePreview(map, 0)).toEqual({
      number: 1,
      page: 1,
      heading: "INT. FERRY TERMINAL - NIGHT",
      action: "Elin counts the last coins.",
      speakers: ["ELIN"],
      speakersNotNamed: 0,
    });
    expect(scenePreview(map, 1)).toEqual({
      number: 2,
      page: 2,
      heading: "INT. FERRY TERMINAL - NIGHT",
      action: "The shutters are down.",
      speakers: ["JONAH"],
      speakersNotNamed: 0,
    });
  });

  it("takes the first Action that says something, not a blank one or an earlier line of another type", () => {
    const map = mapOf([
      heading("EXT. QUAY - DAY"),
      cue("ELIN"),
      dialogue("Before anything happens."),
      action(" \t"),
      action(""),
      action("A gull lands."),
      action("It leaves."),
    ]);
    expect(scenePreview(map, 0)?.action).toBe("A gull lands.");
  });

  it("borrows neither Action nor speakers from the next scene or from before the first heading", () => {
    const map = mapOf([
      action("Before the first heading."),
      cue("JONAH"),
      dialogue("Not in a scene."),
      heading("EXT. QUAY - DAY"),
      heading(""),
      cue("ELIN"),
      dialogue("Only me."),
      heading("INT. HOLD - NIGHT"),
      action("Water to the ankles."),
      cue("MARA"),
      dialogue("Bail."),
    ]);
    expect(scenePreview(map, 0)).toMatchObject({
      heading: "EXT. QUAY - DAY",
      action: "",
      speakers: [],
    });
    expect(scenePreview(map, 1)).toMatchObject({ heading: "", action: "", speakers: ["ELIN"] });
    expect(scenePreview(mapOf([heading(" \t ")]), 0)?.heading).toBe("");
    expect(scenePreview(map, 2)).toMatchObject({
      action: "Water to the ankles.",
      speakers: ["MARA"],
    });
  });

  it("runs the final scene to the end of the script", () => {
    const map = mapOf([
      heading("EXT. QUAY - DAY"),
      heading("INT. HOLD - NIGHT"),
      cue("MARA"),
      dialogue("Bail."),
      transition("FADE OUT."),
      action("The water closes over the lamp."),
    ]);
    expect(scenePreview(map, 1)).toMatchObject({
      number: 2,
      action: "The water closes over the lamp.",
      speakers: ["MARA"],
    });
  });

  it("has nothing for a scene the script doesn't have", () => {
    const map = mapOf([action("No headings here.")]);
    expect(scenePreview(map, 0)).toBeUndefined();
    expect(scenePreview(map, -1)).toBeUndefined();
  });

  it("reads Action on one line and ends a long one at a word, marked as cut", () => {
    const lines = "Rain on the harbour wall.\nThe  lamp\tswings.";
    expect(scenePreview(mapOf([heading("A"), action(lines)]), 0)?.action).toBe(
      "Rain on the harbour wall. The lamp swings.",
    );
    const long = "Rain on the harbour wall. ".repeat(40);
    const cut = scenePreview(mapOf([heading("A"), action(long)]), 0)?.action as string;
    expect(cut).toBe(`${"Rain on the harbour wall. ".repeat(6)}Rain…`);
    expect(cut.length).toBeLessThanOrEqual(161);
    const exact = "x".repeat(160);
    expect(scenePreview(mapOf([heading("A"), action(exact)]), 0)?.action).toBe(exact);
  });

  it("cuts text without spaces between characters, never inside one", () => {
    const flags = "🇸🇪".repeat(60);
    const cut = scenePreview(mapOf([heading("A"), action(flags)]), 0)?.action;
    expect(cut).toBe(`${"🇸🇪".repeat(40)}…`);
    const accents = "e\u0301".repeat(100);
    expect(scenePreview(mapOf([heading("A"), action(accents)]), 0)?.action).toBe(
      `${"e\u0301".repeat(80)}…`,
    );
  });

  it("names each speaker once as Dialogue does, in order of first appearance, both sides of a dual pair included", () => {
    const { elements } = dialogueScript;
    const map = mapOf(elements);
    expect(scenePreview(map, 0)).toMatchObject({
      heading: "INT. SOUND BOOTH - NIGHT",
      action: "Jonah lifts the needle.",
      speakers: ["MARA", "JONAH", "INÉS O’NEIL", "MARAH", "MARA'S VOICE"],
      speakersNotNamed: 0,
    });
    expect(scenePreview(map, 1)).toMatchObject({
      heading: "EXT. CLOCK TOWER - DAWN",
      page: 2,
      action: "",
      speakers: ["MARA", "INÉS O’NEIL"],
    });
  });

  it("counts extensions and parentheticals as the same speaker", () => {
    const map = mapOf([
      heading("INT. SIGNAL HOUSE - DUSK"),
      cue("SIGNALMAN"),
      dialogue("Line's dead."),
      cue("ELIN (V.O.)"),
      dialogue("It was never alive."),
      cue("Elin (CONT'D)"),
      paren("(quietly)"),
      dialogue("Not once."),
      cue("ELIN"),
      dialogue("Try it again."),
    ]);
    expect(scenePreview(map, 0)?.speakers).toEqual(["SIGNALMAN", "ELIN"]);
  });

  it("names the first five speakers and counts the rest", () => {
    const crowd = ["ADA", "BEA", "CY", "DOT", "EVE", "FAY", "GUS"];
    const speeches = crowd.flatMap((name) => [cue(name), dialogue("Here.")]);
    expect(scenePreview(mapOf([heading("A"), ...speeches]), 0)).toMatchObject({
      speakers: ["ADA", "BEA", "CY", "DOT", "EVE"],
      speakersNotNamed: 2,
    });
    expect(scenePreview(mapOf([heading("A"), ...speeches.slice(0, 10)]), 0)).toMatchObject({
      speakers: ["ADA", "BEA", "CY", "DOT", "EVE"],
      speakersNotNamed: 0,
    });
  });
});
