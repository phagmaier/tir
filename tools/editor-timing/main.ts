/**
 * `mise run editor-timing <trial> [--pairs N] [--zoom Z] [--focus] [--page-boundary]`: times typing in
 * the running dev app, measuring layout, frame and busy time as findings
 * ("Editor") defines them, for each edit in its table, at the zoom given
 * (100% by default) and in focus mode with `--focus`; then the window's
 * keys that change no text, a zoom step and focus mode on and off, from that
 * zoom. Use the isolated launch in docs/development.md#measuring-the-editor.
 * The tool puts back the window's settings; keys go to the trial's
 * window through Hyprland's dispatcher.
 * `--page-boundary` measures only the disappearing-page edit and checks
 * native selection, pagination, and undo/redo across that boundary.
 */
import assert from "node:assert/strict";
import { PAGE } from "../../src/core/format.ts";
import { ROW_PX } from "../../src/ui/projection.ts";
import { TYPING_PAUSE_MS } from "../../src/ui/saving.ts";
import { SPELL_CHECK_DELAY_MS } from "../../src/ui/spell-check.ts";
import { sendKey } from "../hyprland.ts";
import { load as loadApp, Page } from "../inspector.ts";
import { sleep } from "../waits.ts";

/**
 * Installed in the page: for each key, the time from the `keydown` listener
 * to a forced layout of the editor once the key's effect is in the page
 * (layout), to a zero-delay timer set in the next animation frame (frame),
 * and, when `__timing.busy` is set, the main thread's blocked time in the
 * next `busyMs`. Typing is in the page at ProseMirror's DOM update; a window
 * key, which changes no text, once the window's own listener, which catches
 * keys on the way down (`src/ui/desk.ts`), has acted on it. The forced
 * layout is the editor's own `getBoundingClientRect`, since
 * `document.body.offsetHeight` may skip a fixed-position subtree.
 */
const probe = (busyMs: number, windowKeys: boolean) => `(() => {
  const timing = (globalThis.__timing = { rows: [], busy: false });
  const editor = tirView.dom;
  let current = null;
  addEventListener("keydown", (event) => {
    const row = (current = { key: event.key, t0: performance.now() });
    if (!timing.busy) return;
    let last = row.t0;
    let busy = 0;
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      const now = performance.now();
      if (now - last > 1) busy += now - last;
      last = now;
      if (now - row.t0 < ${busyMs}) channel.port2.postMessage(0);
      else row.busy = busy;
    };
    channel.port2.postMessage(0);
  }, true);
  const done = () => {
    if (!current || current.t1) return;
    editor.getBoundingClientRect();
    const row = current;
    row.t1 = performance.now();
    requestAnimationFrame(() => setTimeout(() => {
      row.t3 = performance.now();
      timing.rows.push(row);
    }, 0));
  };
  if (${windowKeys}) addEventListener("keydown", done);
  else new MutationObserver(done).observe(editor, { childList: true, subtree: true, characterData: true, attributes: true });
  return true;
})()`;

/** Puts the caret in element `index` at `offset`. */
const caret = (index: number, offset: number) => `(() => {
  const v = tirView;
  let pos = 0;
  for (let i = 0; i < ${index}; i++) pos += v.state.doc.child(i).nodeSize;
  v.dispatch(v.state.tr.setSelection(v.state.selection.constructor.create(v.state.doc, pos + 1 + ${offset})));
  return true;
})()`;

/** Fills element `index`'s last line exactly, caret at its end: one more letter wraps. */
const fillLastLine = (index: number) => `(async () => {
  const { layoutElement } = await import("/src/core/layout.ts");
  const v = tirView;
  let pos = 0;
  for (let i = 0; i < ${index}; i++) pos += v.state.doc.child(i).nodeSize;
  const node = v.state.doc.child(${index});
  const lines = (text) => layoutElement({ type: node.attrs.type, text }).lines;
  let text = node.textContent.replace(/[.!?]$/, "");
  for (let i = 0; i < 200 && lines(text + "x").length === lines(text).length; i++) {
    const last = lines(text).at(-1);
    text += last.end - last.start < 59 ? " ab" : "b";
  }
  const tr = v.state.tr.insertText(text, pos + 1, pos + 1 + node.content.size);
  v.dispatch(tr.setSelection(v.state.selection.constructor.create(tr.doc, pos + 1 + text.length)));
  return true;
})()`;

/**
 * On the forced-break fixture, makes page 1's last action four full lines,
 * caret at its end: one more letter pushes the closing speech onto a page of
 * its own, and Backspace removes that page.
 */
const fillPageOne = `(() => {
  const v = tirView;
  let pos = 0;
  for (let i = 0; i < 16; i++) pos += v.state.doc.child(i).nodeSize;
  const line = "lamps lamps " + Array(10).fill("lamp").join(" ");
  const text = [line, line, line, line].join(" ");
  const tr = v.state.tr.insertText(text, pos + 1, pos + 1 + v.state.doc.child(16).content.size);
  v.dispatch(tr.setMeta("addToHistory", false)
    .setSelection(v.state.selection.constructor.create(tr.doc, pos + 1 + text.length))
    .scrollIntoView());
  return true;
})()`;

/**
 * Element `index`, a cue, holds only "M", caret at its end: typing `a` and
 * Backspace each redraw the open autocomplete popup and its ghost.
 */
const cueStart = (index: number) => `(() => {
  const v = tirView;
  let pos = 0;
  for (let i = 0; i < ${index}; i++) pos += v.state.doc.child(i).nodeSize;
  const tr = v.state.tr.insertText("M", pos + 1, pos + 1 + v.state.doc.child(${index}).content.size);
  v.dispatch(tr.setSelection(v.state.selection.constructor.create(tr.doc, pos + 2)));
  return true;
})()`;

/**
 * Counts, in `__saves`, the saves that end with the draft holding what is
 * on screen, by the top bar's saved state.
 */
const countSaves = `(() => {
  const saved = document.querySelector(".saved");
  globalThis.__saves = 0;
  new MutationObserver(() => {
    if (saved.dataset.state === "saved") globalThis.__saves++;
  }).observe(saved, { attributes: true, attributeFilter: ["data-state"] });
  return true;
})()`;

/**
 * Misspells every "the" of the script as "teh" in one change, then waits
 * until spell check has marked them all. `__spell` notes how many it marked,
 * how long after the change, and the interface thread's longest pause
 * meanwhile: the worker checking every changed element and the page
 * drawing the squiggles.
 */
const misspellEvery = `(async () => {
  const v = tirView;
  const tr = v.state.tr;
  const found = [];
  v.state.doc.descendants((node, pos) => {
    if (node.isText) for (const m of node.text.matchAll(/\\bthe\\b/g)) found.push(pos + m.index);
  });
  for (const at of found.reverse()) tr.insertText("teh", at, at + 3);
  v.dispatch(tr);
  // The change's own layout is not spell check's.
  v.dom.getBoundingClientRect();
  const t0 = performance.now();
  let last = t0;
  let longest = 0;
  let on = true;
  const channel = new MessageChannel();
  channel.port1.onmessage = () => {
    const now = performance.now();
    longest = Math.max(longest, now - last);
    last = now;
    if (on) channel.port2.postMessage(0);
  };
  channel.port2.postMessage(0);
  const count = () => document.querySelectorAll(".script-editor .misspelled").length;
  while (count() < found.length && performance.now() - t0 < 10000) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const ms = performance.now() - t0;
  await new Promise((resolve) => setTimeout(resolve, 300));
  on = false;
  globalThis.__spell = count() + " squiggles in " + ms.toFixed(0) + " ms, longest pause " + longest.toFixed(0) + " ms";
  return true;
})()`;

const misspelled = `(async () => { await ${misspellEvery}; return ${caret(1, 2)}; })()`;

interface Scenario {
  readonly edit: string;
  readonly query: string;
  readonly setup: string;
  /** The key typed before each Backspace; `x` unless given. */
  readonly key?: string;
  /** True in the page when the edit was measured in the state it names. */
  readonly check?: string;
  /** The time between keys, in ms; 140 unless given. */
  readonly gap?: () => number;
  /** A note on the run, as text, read in the page after it. */
  readonly note?: string;
}

const PAGE_BOUNDARY: Scenario = {
  edit: "Crossing the page-removal boundary",
  query: "?fixture=spike",
  setup: fillPageOne,
};

const SCENARIOS: readonly Scenario[] = [
  { edit: "Ordinary typing in an action", query: "?fixture=spike", setup: caret(1, 2) },
  { edit: "Typing that adds or removes a line", query: "?fixture=spike", setup: fillLastLine(1) },
  PAGE_BOUNDARY,
  { edit: "Line change, ?fixture=feature", query: "?fixture=feature", setup: fillLastLine(4) },
  {
    edit: "Typing in a cue, the autocomplete popup open",
    query: "?fixture=spike",
    setup: cueStart(17),
    key: "a",
    check: `!document.querySelector(".completion:not(.spelling-menu)").hidden`,
  },
  {
    // Each key comes after the pause that starts a save, up to 1.2 s
    // later, so it lands as the save starts, while it runs, or after it.
    edit: "Typing as a save starts or runs",
    query: "?fixture=spike",
    setup: `(${caret(1, 2)}, ${countSaves})`,
    gap: () => TYPING_PAUSE_MS + Math.random() * 1200,
    note: `__saves + " saves finished during it"`,
  },
  {
    // Each key comes after the pause that starts a check, so the worker's
    // answer and its squiggles land as the next keys do.
    edit: "Typing as a spell check runs",
    query: "?fixture=spike",
    setup: caret(1, 2),
    gap: () => SPELL_CHECK_DELAY_MS + Math.random() * 100,
  },
  {
    edit: "Typing among 5,280 squiggles",
    query: "?fixture=spike",
    setup: misspelled,
    check: `document.querySelectorAll(".script-editor .misspelled").length > 3000`,
    note: "__spell",
  },
  {
    edit: "Typing among 5,280 squiggles as a spell check runs",
    query: "?fixture=spike",
    setup: misspelled,
    gap: () => SPELL_CHECK_DELAY_MS + Math.random() * 100,
  },
];

interface Row {
  key: string;
  t0: number;
  t1: number;
  t3: number;
  busy?: number;
}

/** A key the dispatcher presses, with Hyprland's names for it and its modifiers. */
interface Key {
  readonly name: string;
  readonly key: string;
  readonly mods?: string;
}

/** The window's keys, timed in pairs, each from the state the other leaves. */
const WINDOW_KEYS: readonly (readonly [Key, Key])[] = [
  [
    { name: "Zoom in a step", key: "equal", mods: "CTRL" },
    { name: "Zoom out a step", key: "minus", mods: "CTRL" },
  ],
  [
    { name: "Focus mode on", key: "F", mods: "CTRL SHIFT" },
    { name: "Focus mode off", key: "F", mods: "CTRL SHIFT" },
  ],
];

/** Puts the caret at the start of the script's middle element, in view. */
const middle = `(() => {
  const v = tirView;
  let pos = 0;
  for (let i = 0; i < v.state.doc.childCount >> 1; i++) pos += v.state.doc.child(i).nodeSize;
  const selection = v.state.selection.constructor.create(v.state.doc, pos + 1);
  v.dispatch(v.state.tr.setSelection(selection).scrollIntoView());
  return true;
})()`;

/**
 * Loads the app at `query`, gives the window `settings`, installs the probe,
 * for typing or for the window's keys, and focuses the editor.
 */
async function load(
  trial: string,
  query: string,
  settings: object,
  windowKeys: boolean,
): Promise<Page> {
  const page = await loadApp(trial, query);
  try {
    await page.evaluate(`(tirDesk.set(${JSON.stringify(settings)}), true)`);
    await page.evaluate(windowKeys ? probe(150, true) : probe(70, false));
    await page.evaluate("tirView.focus(), true");
  } catch (error) {
    page.close();
    throw error;
  }
  return page;
}

/** Presses `keys` in turn `pairs` times, `gap` ms apart, returning one row per press. */
async function pressPairs(
  page: Page,
  pairs: number,
  busy: boolean,
  keys: readonly Key[],
  gap: () => number,
): Promise<Row[]> {
  await page.evaluate(`(__timing.rows.length = 0, __timing.busy = ${busy}, true)`);
  for (let i = 0; i < pairs; i++) {
    for (const { key, mods } of keys) {
      await sendKey(page.window, key, mods);
      await sleep(gap());
    }
  }
  await sleep(400);
  return page.evaluate<Row[]>("__timing.rows");
}

function percentile(values: number[], share: number): number {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * share) - 1)] ?? Number.NaN;
}

function median(values: number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

/** A table row: layout and frame as median (p95), and the median busy time. */
function tableRow(name: string, key: string, rows: Row[], busyRows: Row[]): string {
  const show = (values: number[]) =>
    `${median(values).toFixed(0)} (${percentile(values, 0.95).toFixed(0)})`;
  const busy = busyRows.filter((row) => row.busy !== undefined).map((row) => row.busy as number);
  return `| ${name} | ${key} | ${show(rows.map((r) => r.t1 - r.t0))} | ${show(rows.map((r) => r.t3 - r.t0))} | ${median(busy).toFixed(0)} |`;
}

/** Check real key presses, not just the model or the timing probe's mutation count. */
async function checkPageBoundary(page: Page, zoom: number, focus: boolean): Promise<void> {
  const text = await page.evaluate<string>("tirView.state.doc.child(16).textContent");
  const check = async (step: string, added: boolean) => {
    const count = added ? 121 : 120;
    const expected = added ? `${text}x` : text;
    const actual = await page.evaluate(`(() => {
      const v = tirView;
      const { head, $head } = v.state.selection;
      const native = getSelection();
      const sheets = document.querySelectorAll(".sheets > .sheet");
      const nextSheet = sheets[${added ? 2 : 1}].getBoundingClientRect();
      const heading = v.dom.children[19].getBoundingClientRect();
      const frame = v.dom.closest(".script-frame").getBoundingClientRect();
      const lastSheet = sheets[sheets.length - 1].getBoundingClientRect();
      const caret = v.coordsAtPos(head);
      const covered = ${focus} ? 0 : document.querySelector("#topbar").getBoundingClientRect().bottom;
      return {
        text: v.state.doc.child(16).textContent,
        element: $head.index(0),
        offset: $head.parentOffset,
        nativeCaret: document.activeElement === v.dom && native.isCollapsed &&
          v.dom.contains(native.anchorNode) && v.posAtDOM(native.anchorNode, native.anchorOffset) === head,
        caretVisible: caret.top >= covered - 1 && caret.bottom <= innerHeight + 1,
        indicator: document.querySelector("button.pg .pg-long").textContent,
        sheets: sheets.length,
        nextHeadingAligned: Math.abs(heading.bottom - nextSheet.top - ${
          zoom * (PAGE.topMarginIn * 96 + ROW_PX)
        }) < 1,
        frameFits: Math.abs(frame.bottom - lastSheet.bottom) < 1,
      };
    })()`);
    assert.deepEqual(
      actual,
      {
        text: expected,
        element: 16,
        offset: expected.length,
        nativeCaret: true,
        caretVisible: true,
        indicator: `Page 1 of ${count}`,
        sheets: count,
        nextHeadingAligned: true,
        frameFits: true,
      },
      step,
    );
  };
  for (const [step, key, mods, added] of [
    ["Add", "x", "", true],
    ["Remove", "BackSpace", "", false],
    ["Undo removal", "z", "CTRL", true],
    ["Redo removal", "z", "CTRL SHIFT", false],
  ] as const) {
    await sendKey(page.window, key, mods);
    // Separate the insertion and deletion into two real typing groups.
    await sleep(step === "Add" ? 550 : 140);
    await check(step, added);
  }
}

async function main([trial, ...args]: string[]): Promise<number> {
  if (!trial) throw new Error("Usage: mise run editor-timing <trial> [options]");
  const option = (name: string) => {
    const at = args.indexOf(name);
    return at >= 0 ? args[at + 1] : undefined;
  };
  const pairs = Number(option("--pairs") ?? 15);
  const zoom = Number(option("--zoom") ?? 1);
  const focus = args.includes("--focus");
  const pageBoundary = args.includes("--page-boundary");
  const open = await Page.open(trial);
  let found: object;
  try {
    found = await open.evaluate<object>("tirDesk.settings");
  } finally {
    open.close();
  }

  try {
    const at = `${Math.round(zoom * 100)}%${focus ? " in focus mode" : ""}`;
    console.log(
      `At ${at}, ${pairs} pairs of a letter and Backspace per edit; times in ms, median (p95).\n`,
    );
    console.log("| Edit | Key | Layout | Frame | Busy median |");
    console.log("| --- | --- | --- | --- | --- |");
    const notes: string[] = [];
    const scenarios = pageBoundary ? [PAGE_BOUNDARY] : SCENARIOS;
    for (const { edit, query, setup, key = "x", check, gap = () => 140, note } of scenarios) {
      const page = await load(trial, query, { zoom, focus }, false);
      const keys = [
        { name: key, key },
        { name: "Backspace", key: "BackSpace" },
      ];
      let rows: Row[];
      let busyRows: Row[];
      try {
        await page.evaluate(setup);
        const before = await page.evaluate<string>("tirView.state.doc.textContent");
        rows = await pressPairs(page, pairs, false, keys, gap);
        busyRows = await pressPairs(page, pairs, true, keys, gap);
        if ((await page.evaluate<string>("tirView.state.doc.textContent")) !== before) {
          if (pageBoundary) throw new Error(`${edit}: a key was lost.`);
          console.error(`${edit}: the text changed, so a key was lost; the times are suspect.`);
        }
        if (check && !(await page.evaluate<boolean>(check))) {
          console.error(`${edit}: the page was not in the state measured; the times are suspect.`);
        }
        if (note) notes.push(`${edit}: ${await page.evaluate<string>(note)}.`);
        if (pageBoundary) {
          for (const list of [rows, busyRows]) {
            assert.equal(list.filter((row) => row.key === key).length, pairs);
            assert.equal(list.filter((row) => row.key === "Backspace").length, pairs);
          }
          await checkPageBoundary(page, zoom, focus);
          notes.push("Page count, heading placement, native caret, and undo/redo passed.");
        }
      } finally {
        page.close();
      }
      for (const typed of [key, "Backspace"]) {
        const own = (list: Row[]) => list.filter((row) => row.key === typed);
        console.log(tableRow(edit, typed, own(rows), own(busyRows)));
      }
    }
    if (notes.length) console.log(`\n${notes.join("\n")}`);
    if (pageBoundary) return 0;

    console.log(
      `\nThe window's keys from ${Math.round(zoom * 100)}%, ${pairs} pairs each, on ?fixture=spike with the caret in the middle; busy over 150 ms.\n`,
    );
    console.log("| Change | Key | Layout | Frame | Busy median |");
    console.log("| --- | --- | --- | --- | --- |");
    for (const keys of WINDOW_KEYS) {
      const page = await load(trial, "?fixture=spike", { zoom, focus: false }, true);
      let rows: Row[];
      let busyRows: Row[];
      try {
        await page.evaluate(middle);
        // Long enough apart for the bars' fade to end.
        rows = await pressPairs(page, pairs, false, keys, () => 700);
        busyRows = await pressPairs(page, pairs, true, keys, () => 700);
      } finally {
        page.close();
      }
      if (rows.length !== 2 * pairs || busyRows.length !== 2 * pairs) {
        console.error(`${keys[0].name}: a key was lost; the times are suspect.`);
      }
      keys.forEach(({ name, key, mods }, i) => {
        const own = (list: Row[]) => list.filter((_, n) => n % 2 === i);
        const combo = `${mods ? `${mods.replace(" ", "+")}+` : ""}${key}`;
        console.log(tableRow(name, combo, own(rows), own(busyRows)));
      });
    }
  } finally {
    // After a failure too, with every connection closed so this one is named the target.
    const restore = await Page.open(trial);
    try {
      await restore.evaluate(`(tirDesk.set(${JSON.stringify(found)}), true)`);
    } finally {
      restore.close();
    }
  }
  return 0;
}

process.exitCode = await main(process.argv.slice(2));
