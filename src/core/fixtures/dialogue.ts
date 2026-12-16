import { newTitlePage, type Script } from "../model.ts";
import { action, cue, dialogue, heading, paren } from "./scripts.ts";

export const dialogueScript: Script = {
  titlePage: { ...newTitlePage(), title: "Room Tone" },
  elements: [
    cue("INÉS O'NEIL (V.O.)"),
    dialogue("The first thing we recorded was the silence."),
    heading("INT. SOUND BOOTH - NIGHT"),
    cue("mara"),
    paren("(into the mic)"),
    dialogue("One, two."),
    paren("(closer)"),
    dialogue("Is that me?"),
    cue("JONAH", { dual: true }),
    dialogue("That's you."),
    cue("inés o’neil (cont’d)"),
    dialogue("No, listen to the space between the words. That's where you can hear it."),
    action("Jonah lifts the needle."),
    cue("MARAH"),
    dialogue("Play it again."),
    cue("MARA'S VOICE"),
    dialogue("One, two."),
    cue("INE\u0301S O’NEIL (CONT'D)"),
    dialogue("Start at the end of the tape."),
    dialogue("Now wind it back to the bell.", { pageBreakBefore: true }),
    heading("EXT. CLOCK TOWER - DAWN"),
    cue("MARA"),
    dialogue("Which bell?"),
    cue("INÉS O’NEIL"),
    dialogue(
      "There were twelve bells, one for every street in town. " +
        "Every hour, the men would start at the river and work their way up the hill. ".repeat(26) +
        "Only the last bell was silent.",
    ),
    cue("MARA"),
    dialogue("The one over our house."),
    cue(" (O.S.)"),
    dialogue("Cut."),
  ],
};
