// @vitest-environment happy-dom
import { AllSelection, TextSelection } from "prosemirror-state";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { action, cue, dialogue, heading } from "../core/fixtures/scripts.ts";
import type { Element } from "../core/model.ts";
import { elementStart, textStart } from "./editor-harness.ts";
import { toNode } from "./editor-model.ts";
import { pressEscape, recordEscapesPassedOn } from "./fixtures/keys.ts";
import { caretAt, inMountedEditors, laidOutEditor } from "./fixtures/mounted-editor.ts";
import { spotTop } from "./projection.ts";
import {
  DID_NOT_PLAY,
  type Heard,
  longestPlay,
  NO_SPEECH,
  NO_VOICE,
  NOTHING_TO_READ,
  PAUSED,
  READING,
  ReadAloud,
  type Speaker,
  speechFailed,
  webSpeaker,
} from "./read-aloud.ts";
import { openSpellingMenu } from "./spelling.ts";
import { scriptFloor } from "./viewport.ts";

inMountedEditors();

const SCRIPT: readonly Element[] = [
  heading("INT. HARBOUR OFFICE - NIGHT"),
  action("The bell rings."),
  action(""),
  cue("MARA"),
  dialogue("The tide is wrong tonight."),
];

class Voice implements Speaker {
  why: string | null = null;
  readonly said: string[] = [];
  readonly calls: string[] = [];
  heard: Heard | null = null;

  whyUnavailable(): string | null {
    return this.why;
  }

  speak(text: string, heard: Heard): void {
    this.said.push(text);
    this.heard = heard;
  }

  pause(): void {
    this.calls.push("pause");
  }

  resume(): void {
    this.calls.push("resume");
  }

  cancel(): void {
    this.calls.push("cancel");
  }

  plays(ms: number): void {
    const heard = this.heard as Heard;
    heard.started();
    vi.advanceTimersByTime(ms);
    heard.ended();
  }
}

const shown: ReadAloud[] = [];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
});

afterEach(() => {
  for (const readAloud of shown.splice(0)) readAloud.stop();
  vi.useRealTimers();
});

function listening(elements: readonly Element[] = SCRIPT) {
  const voice = new Voice();
  const focused: string[] = [];
  const toasts: string[] = [];
  const readAloud = new ReadAloud(voice, {
    focusScript: () => focused.push("script"),
    toast: (text) => toasts.push(text),
  });
  shown.push(readAloud);
  const mounted = laidOutEditor(elements, {
    plugins: ({ projection }) => [readAloud.plugin(projection)],
  });
  const bar = readAloud.element;
  bar.getBoundingClientRect = () => new DOMRect(300, 610, 400, 48);
  const [pause, stop] = bar.querySelectorAll("button") as NodeListOf<HTMLButtonElement>;
  const words = bar.querySelector("p") as HTMLElement;
  const nextTask = () => vi.advanceTimersByTime(0);
  return {
    ...mounted,
    voice,
    focused,
    toasts,
    readAloud,
    bar,
    pause: pause as HTMLButtonElement,
    stop: stop as HTMLButtonElement,
    words,
    nextTask,
  };
}

describe("reading aloud (brief, Reading aloud)", () => {
  it("reads from the element given to the end, each element once the last has ended and a new task begins", () => {
    const { readAloud, voice, bar, words, nextTask } = listening();
    readAloud.start({ element: 1, offset: 0 });
    expect(voice.said).toEqual(["The bell rings."]);
    expect(bar.hidden).toBe(false);
    expect(words.textContent).toBe(READING);
    expect(readAloud.on).toBe(true);
    voice.plays(900);
    expect(voice.said).toHaveLength(1);
    nextTask();
    expect(voice.said).toEqual(["The bell rings.", "MARA"]);
    voice.plays(400);
    nextTask();
    voice.plays(1500);
    nextTask();
    expect(voice.said).toEqual(["The bell rings.", "MARA", "The tide is wrong tonight."]);
    expect(bar.hidden).toBe(true);
    expect(readAloud.on).toBe(false);
    expect(voice.calls).toEqual([]);
  });

  it("starts at the caret's element in writing, but at the visible selection in reading", () => {
    const { readAloud, editor, view, voice } = listening();
    const { doc, tr } = view.state;
    const from = textStart(doc, 1) + 4;
    view.dispatch(tr.setSelection(TextSelection.create(doc, from, textStart(doc, 4) + 5)));
    readAloud.start(editor.listeningStart());
    readAloud.stop();
    editor.startReading(() => {});
    readAloud.start(editor.listeningStart());
    expect(voice.said).toEqual(["The tide is wrong tonight.", "bell rings."]);
  });

  it("reads the whole script after Select all in writing", () => {
    const { readAloud, editor, view, voice } = listening();
    view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)));
    readAloud.start(editor.listeningStart());
    expect(voice.said).toEqual(["INT. HARBOUR OFFICE - NIGHT"]);
  });

  it("starts at the first line in view inside a speech when the selection is offscreen", () => {
    const {
      readAloud,
      editor,
      voice,
      frameAt,
      caretAt: place,
      nextTask,
    } = listening([cue("MARA"), dialogue("Before.\nAfter."), action("Rain.")]);
    editor.startReading(() => {});
    place(caretAt(400, -200));
    frameAt(40 - spotTop({ page: 1, row: 2 }));
    readAloud.start(editor.listeningStart());
    voice.plays(800);
    nextTask();
    expect(voice.said).toEqual(["After.", "Rain."]);
  });

  it("uncovers the caret on opening without scrolling back to one already offscreen", () => {
    const { readAloud, caretAt: place } = listening();
    place(caretAt(400, 630));
    readAloud.start({ element: 1, offset: 0 });
    expect(646 - scrollY).toBeLessThan(scriptFloor());
    readAloud.stop();
    const at = scrollY;
    place(caretAt(400, 800));
    readAloud.start({ element: 1, offset: 0 });
    expect(scrollY).toBe(at);
  });

  it("pauses, resumes and stops by pointer, keeping the caret, and a stop's own end starts nothing", () => {
    const { readAloud, voice, bar, pause, stop, words, nextTask, view } = listening();
    view.focus();
    readAloud.start({ element: 0, offset: 0 });
    const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    pause.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
    pause.click();
    expect(words.textContent).toBe(PAUSED);
    expect(pause.textContent).toBe("Resume");
    expect(pause.title).toBe("Resume · Ctrl+Shift+L");
    pause.click();
    expect(words.textContent).toBe(READING);
    expect(pause.textContent).toBe("Pause");
    const spoken = voice.heard as Heard;
    stop.click();
    expect(bar.hidden).toBe(true);
    expect(voice.calls).toEqual(["pause", "resume", "cancel"]);
    spoken.ended();
    nextTask();
    expect(voice.said).toEqual(["INT. HARBOUR OFFICE - NIGHT"]);
    expect(document.activeElement).toBe(view.dom);
  });

  it("pauses between elements, then goes on with the next on resuming", () => {
    const { readAloud, voice, nextTask } = listening();
    readAloud.start({ element: 0, offset: 0 });
    voice.plays(1200);
    readAloud.pauseOrResume();
    nextTask();
    expect(voice.said).toEqual(["INT. HARBOUR OFFICE - NIGHT"]);
    expect(voice.calls).toEqual([]);
    readAloud.pauseOrResume();
    expect(voice.said).toEqual(["INT. HARBOUR OFFICE - NIGHT", "The bell rings."]);
  });

  it("says there is nothing to read after the last words, showing no bar", () => {
    const { readAloud, voice, bar, toasts } = listening([...SCRIPT, action("")]);
    readAloud.start({ element: SCRIPT.length, offset: 0 });
    expect(toasts).toEqual([NOTHING_TO_READ]);
    expect(voice.said).toEqual([]);
    expect(bar.hidden).toBe(true);
  });

  it("passes Esc on once it has stopped", () => {
    const { readAloud, view } = listening();
    const passedOn = recordEscapesPassedOn();
    view.focus();
    readAloud.start({ element: 0, offset: 0 });
    pressEscape(view.dom);
    pressEscape(view.dom);
    expect(passedOn).toHaveLength(1);
  });

  it("stops with Esc from the script or the bar, giving the bar's focus back to the script", () => {
    const { readAloud, voice, bar, stop, view, focused } = listening();
    view.focus();
    readAloud.start({ element: 0, offset: 0 });
    expect(pressEscape(view.dom).defaultPrevented).toBe(true);
    expect(bar.hidden).toBe(true);
    expect(focused).toEqual([]);
    readAloud.start({ element: 0, offset: 0 });
    stop.focus();
    pressEscape();
    expect(bar.hidden).toBe(true);
    expect(focused).toEqual(["script"]);
    expect(voice.calls).toEqual(["cancel", "cancel"]);
    expect(stop.title).toBe("Stop · Esc");
  });

  it("leaves Esc to open suggestions in the script", () => {
    const { readAloud, bar, view } = listening();
    view.focus();
    readAloud.start({ element: 0, offset: 0 });
    const at = textStart(view.state.doc, 1);
    openSpellingMenu(at, at + 3, ["They"])(view.state, view.dispatch);
    pressEscape(view.dom);
    expect(bar.hidden).toBe(false);
  });

  it("follows edits: reads an element added after the one being read, skips one deleted, and reads the next as it now stands", () => {
    const { readAloud, voice, view, nextTask } = listening();
    readAloud.start({ element: 1, offset: 0 });
    const afterTheBell = elementStart(view.state.doc, 2);
    view.dispatch(view.state.tr.insert(afterTheBell, toNode(action("Waves."))));
    voice.plays(900);
    nextTask();
    expect(voice.said.at(-1)).toBe("Waves.");
    const waves = elementStart(view.state.doc, 2);
    view.dispatch(view.state.tr.delete(waves, elementStart(view.state.doc, 3)));
    const words = textStart(view.state.doc, 4);
    view.dispatch(view.state.tr.insertText("very ", words + "The tide is ".length));
    voice.plays(600);
    nextTask();
    expect(voice.said.at(-1)).toBe("MARA");
    voice.plays(400);
    nextTask();
    expect(voice.said).toEqual([
      "The bell rings.",
      "Waves.",
      "MARA",
      "The tide is very wrong tonight.",
    ]);
  });

  it("goes on with the words joined into the element being read, not saying that element again", () => {
    const { readAloud, voice, view, nextTask } = listening();
    readAloud.start({ element: 3, offset: 0 });
    view.dispatch(view.state.tr.join(elementStart(view.state.doc, 4)));
    expect(view.state.doc.child(3).textContent).toBe("MARAThe tide is wrong tonight.");
    voice.plays(400);
    nextTask();
    expect(voice.said).toEqual(["MARA", "The tide is wrong tonight."]);
  });

  it("stops when another script opens in the editor", () => {
    const { readAloud, voice, bar, editor } = listening();
    readAloud.start({ element: 0, offset: 0 });
    editor.open([action("Gulls.")]);
    expect(bar.hidden).toBe(true);
    expect(voice.calls).toEqual(["cancel"]);
  });

  it("keeps the script's floor above the bar while it shows", () => {
    const { readAloud } = listening();
    const belowEverything = scriptFloor();
    readAloud.start({ element: 0, offset: 0 });
    expect(scriptFloor()).toBe(610);
    readAloud.stop();
    expect(scriptFloor()).toBe(belowEverything);
  });
});

describe("reading aloud where speech is unavailable", () => {
  it.each([
    ["no speech", NO_SPEECH],
    ["no voice", NO_VOICE],
  ])("says why when there is %s, speaks nothing and leaves the editor usable", (_, why) => {
    const { readAloud, voice, bar, pause, stop, words, view } = listening();
    voice.why = why;
    view.focus();
    readAloud.start({ element: 0, offset: 0 });
    expect(voice.said).toEqual([]);
    expect(bar.hidden).toBe(false);
    expect(readAloud.on).toBe(false);
    expect(words.textContent).toBe(why);
    expect(pause.hidden).toBe(true);
    expect(stop.textContent).toBe("Close Esc");
    expect(document.activeElement).toBe(view.dom);
    view.dispatch(view.state.tr.insertText("Still writing. ", textStart(view.state.doc, 1)));
    expect(view.state.doc.child(1).textContent).toBe("Still writing. The bell rings.");
    pressEscape(view.dom);
    expect(bar.hidden).toBe(true);
  });

  it("gives up and cancels when an element never ends, waiting no longer while paused", () => {
    const { readAloud, voice, words, pause } = listening();
    readAloud.start({ element: 1, offset: 0 });
    (voice.heard as Heard).started();
    const longest = longestPlay("The bell rings.");
    vi.advanceTimersByTime(longest - 1);
    readAloud.pauseOrResume();
    vi.advanceTimersByTime(longest * 2);
    expect(words.textContent).toBe(PAUSED);
    readAloud.pauseOrResume();
    vi.advanceTimersByTime(longest);
    expect(words.textContent).toBe(DID_NOT_PLAY);
    expect(voice.calls).toEqual(["pause", "resume", "cancel"]);
    expect(pause.hidden).toBe(true);
    expect(readAloud.on).toBe(false);
  });

  it("tries an element again once if it ends far sooner than it could, then goes on", () => {
    const { readAloud, voice, nextTask } = listening();
    readAloud.start({ element: 1, offset: 0 });
    voice.plays(21);
    nextTask();
    voice.plays(900);
    nextTask();
    expect(voice.said).toEqual(["The bell rings.", "The bell rings.", "MARA"]);
  });

  it("tries the element again on resuming if paused before the second try", () => {
    const { readAloud, voice, nextTask } = listening();
    readAloud.start({ element: 1, offset: 0 });
    voice.plays(21);
    readAloud.pauseOrResume();
    nextTask();
    readAloud.pauseOrResume();
    expect(voice.said).toEqual(["The bell rings.", "The bell rings."]);
  });

  it("gives up when an element ends far sooner than it could twice running", () => {
    const { readAloud, voice, words, nextTask, pause } = listening();
    pause.focus();
    readAloud.start({ element: 1, offset: 0 });
    voice.plays(21);
    nextTask();
    voice.plays(21);
    nextTask();
    expect(voice.said).toEqual(["The bell rings.", "The bell rings."]);
    expect(words.textContent).toBe(DID_NOT_PLAY);
    expect(document.activeElement?.textContent).toBe("Close Esc");
  });

  it("lets the keyboard reach the rest of a clipped explanation before Close", () => {
    const { readAloud, voice, words, stop } = listening();
    Object.defineProperties(words, {
      clientHeight: { value: 32 },
      scrollHeight: { value: 80 },
    });
    voice.why = DID_NOT_PLAY;
    readAloud.start({ element: 1, offset: 0 });
    expect(words.tabIndex).toBe(0);
    words.focus();
    const end = new KeyboardEvent("keydown", { key: "End", cancelable: true });
    words.dispatchEvent(end);
    expect(end.defaultPrevented).toBe(true);
    expect(words.scrollTop).toBeGreaterThan(0);
    stop.click();
    expect(readAloud.element.hidden).toBe(true);
  });

  it("says why an element failed", () => {
    const { readAloud, voice, words } = listening();
    readAloud.start({ element: 1, offset: 0 });
    (voice.heard as Heard).failed("audio-busy");
    expect(words.textContent).toBe("Tir could not read aloud: the sound device is busy.");
    expect(speechFailed("text-too-long")).toBe(
      "Tir could not read aloud: the speech failed (text-too-long).",
    );
    expect(voice.calls).toEqual([]);
  });

  it("starts afresh by the key after saying why", () => {
    const { readAloud, voice, words } = listening();
    voice.why = NO_VOICE;
    readAloud.start({ element: 1, offset: 0 });
    voice.why = null;
    readAloud.start({ element: 1, offset: 0 });
    expect(words.textContent).toBe(READING);
    expect(voice.said).toEqual(["The bell rings."]);
  });
});

describe("WebKitGTK's speech", () => {
  class Utterance extends EventTarget {
    readonly text: string;
    constructor(text: string) {
      super();
      this.text = text;
    }
  }

  function engine(voices: number) {
    const queued: Utterance[] = [];
    const speech = {
      getVoices: () => Array(voices).fill({}),
      speak: (utterance: Utterance) => queued.push(utterance),
      pause: () => {},
      resume: () => {},
      cancel: () => queued.at(-1)?.dispatchEvent(new Event("end")),
    };
    return { queued, speech: speech as unknown as SpeechSynthesis };
  }

  beforeEach(() => vi.stubGlobal("SpeechSynthesisUtterance", Utterance));

  it("tells a stop from a finish: the end a cancel fires reports nothing", () => {
    const { queued, speech } = engine(4);
    const speaker = webSpeaker(speech);
    const heard: string[] = [];
    const listener: Heard = {
      started: () => heard.push("started"),
      ended: () => heard.push("ended"),
      failed: (error) => heard.push(error),
    };
    speaker.speak("Gulls.", listener);
    queued[0]?.dispatchEvent(new Event("start"));
    speaker.cancel();
    speaker.speak("Waves.", listener);
    queued[1]?.dispatchEvent(new Event("end"));
    speaker.speak("Rain.", listener);
    queued[2]?.dispatchEvent(Object.assign(new Event("error"), { error: "audio-busy" }));
    expect(queued.map(({ text }) => text)).toEqual(["Gulls.", "Waves.", "Rain."]);
    expect(heard).toEqual(["started", "ended", "audio-busy"]);
  });

  it("is unavailable without speech or without a voice", () => {
    expect(webSpeaker(undefined).whyUnavailable()).toBe(NO_SPEECH);
    expect(webSpeaker(engine(0).speech).whyUnavailable()).toBe(NO_VOICE);
    expect(webSpeaker(engine(4).speech).whyUnavailable()).toBeNull();
  });
});
