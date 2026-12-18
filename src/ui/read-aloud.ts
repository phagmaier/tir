import { Plugin } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import type { TextPoint } from "../core/places.ts";
import { nextUtterance, type Utterance } from "../core/read-aloud.ts";
import { aModalIsOpen } from "./dialog.ts";
import { button, el, icon } from "./dom.ts";
import { releaseEscape, takeEscape } from "./escape.ts";
import {
  ariaKeyShortcuts,
  type KeyRecord,
  keyLabel,
  READ_ALOUD,
  STOP_READING_ALOUD,
  withKeys,
} from "./key-records.ts";
import type { Projection } from "./projection.ts";
import { scrollableMessage } from "./scroll-by-key.ts";
import { suggestionMenu } from "./suggestion-menu.ts";
import { refitToast, type Toast } from "./toast.ts";
import { uncoverScriptAtFoot } from "./viewport.ts";

export interface Heard {
  started(): void;
  ended(): void;
  failed(error: string): void;
}

export interface Speaker {
  whyUnavailable(): string | null;
  speak(text: string, heard: Heard): void;
  pause(): void;
  resume(): void;
  cancel(): void;
}

export const NO_SPEECH = "Tir could not read aloud: this computer offers no speech.";
export const NO_VOICE = "Tir could not read aloud: no voice is installed for speech.";
export const DID_NOT_PLAY =
  "Tir could not read aloud: the speech didn’t play. Check that sound works on this computer, then try again.";

const WHY_SPEECH_FAILED: Readonly<Record<string, string>> = {
  "audio-busy": "the sound device is busy",
  "audio-hardware": "no sound device could play it",
  "language-unavailable": "no voice is installed for English",
  "voice-unavailable": "its voice is missing",
  "synthesis-unavailable": "no speech engine is available",
};

export const speechFailed = (error: string): string =>
  `Tir could not read aloud: ${WHY_SPEECH_FAILED[error] ?? `the speech failed (${error})`}.`;

export function webSpeaker(engine: SpeechSynthesis | undefined): Speaker {
  let current: SpeechSynthesisUtterance | null = null;
  return {
    whyUnavailable() {
      if (!engine) return NO_SPEECH;
      return engine.getVoices().length === 0 ? NO_VOICE : null;
    },
    speak(text, heard) {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.addEventListener("start", () => {
        if (current === utterance) heard.started();
      });
      utterance.addEventListener("end", () => {
        if (current !== utterance) return;
        current = null;
        heard.ended();
      });
      utterance.addEventListener("error", (event) => {
        if (current !== utterance) return;
        current = null;
        heard.failed(event.error);
      });
      current = utterance;
      engine?.speak(utterance);
    },
    pause: () => engine?.pause(),
    resume: () => engine?.resume(),
    cancel() {
      current = null;
      engine?.cancel();
    },
  };
}

const SOUND_WITHIN_MS = 5000;
const LONGEST_MS_PER_CHARACTER = 200;
const SHORTEST_MS = 100;
const SHORTEST_MS_PER_CHARACTER = 10;

export const longestPlay = (text: string): number =>
  SOUND_WITHIN_MS + text.length * LONGEST_MS_PER_CHARACTER;

export const shortestPlay = (text: string): number =>
  Math.max(SHORTEST_MS, text.length * SHORTEST_MS_PER_CHARACTER);

export const READING = "Reading aloud";
export const PAUSED = "Paused";
export const NOTHING_TO_READ = "Nothing to read aloud from here.";

type Listening = "off" | "speaking" | "paused" | "unavailable";

interface InFlight {
  readonly text: string;
  readonly spokenAt: number;
  startedAt: number | null;
}

export interface ReadAloudSide {
  focusScript(): void;
  readonly toast: Toast;
}

function keyedLabel(dom: HTMLButtonElement, text: string, { key }: KeyRecord): void {
  dom.textContent = text;
  dom.title = withKeys(text, key);
  dom.setAttribute("aria-keyshortcuts", ariaKeyShortcuts(key));
}

export class ReadAloud {
  readonly element = el("section");
  private readonly glyph = el("span", "read-aloud-glyph");
  private readonly words = el("p");
  private readonly pauseButton = button("btn primary");
  private readonly stopButton = button("btn read-aloud-stop");
  private readonly updateTabStop = scrollableMessage(this.words, this.stopButton);
  private readonly speaker: Speaker;
  private readonly side: ReadAloudSide;
  private projection: Projection | null = null;
  private view: EditorView | null = null;
  private listening: Listening = "off";
  private after: number | null = null;
  private inFlight: InFlight | null = null;
  private endedTooSoon = false;
  private again: string | null = null;
  private watchdog = 0;
  private queued = 0;

  constructor(speaker: Speaker, side: ReadAloudSide) {
    this.speaker = speaker;
    this.side = side;
    const { element, glyph, words, pauseButton, stopButton } = this;
    element.id = "read-aloud";
    element.setAttribute("role", "region");
    element.setAttribute("aria-label", READING);
    element.hidden = true;
    words.setAttribute("role", "status");
    for (const control of [pauseButton, stopButton]) {
      control.addEventListener("mousedown", (event) => event.preventDefault());
    }
    pauseButton.addEventListener("click", () => this.pauseOrResume());
    stopButton.addEventListener("click", () => this.stop());
    element.append(glyph, words, pauseButton, stopButton);
    document.body.append(element);
  }

  plugin(projection: Projection): Plugin {
    this.projection = projection;
    projection.followPositions((mapping) => {
      if (this.after === null) return;
      if (mapping) this.after = mapping.map(this.after, -1);
      else this.stop();
    });
    return new Plugin({
      view: (view) => {
        this.view = view;
        return {};
      },
    });
  }

  get on(): boolean {
    return this.listening === "speaking" || this.listening === "paused";
  }

  start({ element, offset }: TextPoint): void {
    this.stop();
    const why = this.speaker.whyUnavailable();
    if (why) {
      this.show("unavailable", why);
      return;
    }
    const { projection } = this;
    if (!projection) return;
    const next = nextUtterance(projection.map.elements, element, offset);
    if (!next) {
      this.side.toast(NOTHING_TO_READ);
      return;
    }
    this.endedTooSoon = false;
    this.show("speaking");
    this.speakElement(projection, next);
  }

  pauseOrResume(): void {
    if (this.listening === "speaking") this.pause();
    else if (this.listening === "paused") this.resume();
  }

  stop(): void {
    this.quieten();
    this.show("off");
  }

  private pause(): void {
    clearTimeout(this.watchdog);
    if (this.inFlight) this.speaker.pause();
    this.show("paused");
  }

  private resume(): void {
    this.show("speaking");
    if (this.inFlight) {
      this.speaker.resume();
      this.watch(this.inFlight.text);
    } else {
      clearTimeout(this.queued);
      this.goOn();
    }
  }

  private quieten(): void {
    clearTimeout(this.watchdog);
    clearTimeout(this.queued);
    this.after = null;
    this.again = null;
    if (this.inFlight) this.speaker.cancel();
    this.inFlight = null;
  }

  private speakNext(): void {
    const { projection, after } = this;
    if (!projection || after === null) return;
    const { doc } = projection;
    const $after = doc.resolve(Math.min(after, doc.content.size));
    const joined = $after.depth > 0 ? $after.parentOffset : 0;
    const next = nextUtterance(projection.map.elements, $after.index(0), joined);
    if (!next) {
      this.stop();
      return;
    }
    this.speakElement(projection, next);
  }

  private speakElement(projection: Projection, { element, text }: Utterance): void {
    this.after =
      (projection.positionOf(element) as number) + projection.doc.child(element).nodeSize;
    this.speak(text);
  }

  private speak(text: string): void {
    const inFlight: InFlight = { text, spokenAt: performance.now(), startedAt: null };
    this.inFlight = inFlight;
    this.watch(text);
    this.speaker.speak(text, {
      started: () => {
        inFlight.startedAt = performance.now();
      },
      ended: () => this.ended(inFlight),
      failed: (error) => this.failed(inFlight, error),
    });
  }

  private watch(text: string): void {
    clearTimeout(this.watchdog);
    this.watchdog = window.setTimeout(() => this.unavailable(DID_NOT_PLAY), longestPlay(text));
  }

  private ended(inFlight: InFlight): void {
    if (this.inFlight !== inFlight) return;
    this.inFlight = null;
    clearTimeout(this.watchdog);
    const took = performance.now() - (inFlight.startedAt ?? inFlight.spokenAt);
    const tooSoon = took < shortestPlay(inFlight.text);
    if (tooSoon && this.endedTooSoon) {
      this.unavailable(DID_NOT_PLAY);
      return;
    }
    this.endedTooSoon = tooSoon;
    this.again = tooSoon ? inFlight.text : null;
    this.queued = window.setTimeout(() => {
      if (this.listening === "speaking") this.goOn();
    });
  }

  private goOn(): void {
    const { again } = this;
    this.again = null;
    if (again === null) this.speakNext();
    else this.speak(again);
  }

  private failed(inFlight: InFlight, error: string): void {
    if (this.inFlight !== inFlight) return;
    this.inFlight = null;
    this.unavailable(speechFailed(error));
  }

  private unavailable(why: string): void {
    this.quieten();
    this.show("unavailable", why);
  }

  private readonly escaped = (event: KeyboardEvent): boolean => {
    const { target } = event;
    if (!(target instanceof Node)) return false;
    const { view } = this;
    const inScript = !!view?.dom.contains(target) && !suggestionMenu(view.state);
    const onTheDesk = target === document.body && !aModalIsOpen();
    if (!inScript && !onTheDesk && !this.element.contains(target)) return false;
    this.stop();
    return true;
  };

  private show(listening: Listening, why = ""): void {
    this.listening = listening;
    const { element, glyph, words, pauseButton, stopButton } = this;
    if (listening === "off") {
      if (element.hidden) return;
      const hadFocus = element.contains(document.activeElement);
      releaseEscape(this.escaped);
      element.hidden = true;
      words.textContent = "";
      refitToast();
      if (hadFocus) this.side.focusScript();
      return;
    }
    const unavailable = listening === "unavailable";
    glyph.innerHTML = icon(unavailable ? "alert" : "speaker", 16);
    words.textContent = unavailable ? why : listening === "paused" ? PAUSED : READING;
    if (unavailable && pauseButton === document.activeElement) stopButton.focus();
    pauseButton.hidden = unavailable;
    keyedLabel(pauseButton, listening === "paused" ? "Resume" : "Pause", READ_ALOUD);
    keyedLabel(stopButton, unavailable ? "Close" : "Stop", STOP_READING_ALOUD);
    stopButton.append(" ", el("kbd", "", keyLabel(STOP_READING_ALOUD.key)));
    stopButton.lastElementChild?.setAttribute("aria-hidden", "true");
    if (element.hidden) {
      element.hidden = false;
      takeEscape(this.escaped);
    }
    if (unavailable) {
      words.scrollTop = 0;
      this.updateTabStop();
    }
    if (this.view) uncoverScriptAtFoot(this.view, element);
    refitToast();
  }
}
