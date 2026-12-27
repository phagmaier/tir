import { createHash } from "node:crypto";
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import type { Page } from "../inspector.ts";
import { waitFor } from "../waits.ts";
import { runCommands } from "./commands.ts";
import { LIBRARY, SETTINGS } from "./library.ts";
import { EXPORTS, git, REMOTE, RUNS, TRIAL } from "./trial.ts";

function pageState(panels: readonly string[]): Promise<string> {
  const pathOf = (node: Node | null): string => {
    if (!node) return "none";
    const parts: string[] = [];
    for (
      let at = node instanceof Element ? node : node.parentElement;
      at && at !== document.documentElement;
      at = at.parentElement
    ) {
      const place = at.parentElement ? [...at.parentElement.children].indexOf(at) + 1 : 1;
      parts.unshift(at.id ? `${at.localName}#${at.id}` : `${at.localName}:${place}`);
    }
    if (!(node instanceof Element)) {
      parts.push(`text:${[...(node.parentNode?.childNodes ?? [])].indexOf(node as ChildNode) + 1}`);
    }
    return parts.join(" > ");
  };
  const fields = (element: Element): [string, string][] => {
    if (element instanceof HTMLInputElement) {
      return element.type === "checkbox" || element.type === "radio"
        ? [["(checked)", String(element.checked)]]
        : [["(value)", element.value]];
    }
    if (element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) {
      return [["(value)", element.value]];
    }
    return [];
  };
  const openingTag = (element: Element): string => {
    const attributes = [
      ...[...element.attributes].map(({ name, value }) => [name, value]),
      ...fields(element),
    ]
      .sort(([a = ""], [b = ""]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([name, value]) => ` ${name}=${JSON.stringify(value)}`)
      .join("");
    return `<${element.localName}${attributes}>`;
  };
  const lines: string[] = [];
  const markup = (node: Node, depth: number): void => {
    const indent = "  ".repeat(depth);
    if (node instanceof Text) lines.push(indent + JSON.stringify(node.data));
    if (!(node instanceof Element)) return;
    lines.push(`${indent}${openingTag(node)}`);
    for (const child of node.childNodes) markup(child, depth + 1);
  };
  const settled = Promise.withResolvers<string>();
  const deadline = performance.now() + 10_000;
  const describe = () => {
    const selection = getSelection();
    lines.push(
      `viewport: ${innerWidth}x${innerHeight}, ${document.documentElement.clientWidth} wide without the scrollbar`,
      `root: ${openingTag(document.documentElement)}`,
      `focus: ${pathOf(document.activeElement)}`,
      selection && selection.rangeCount > 0
        ? `selection: ${pathOf(selection.anchorNode)} @${selection.anchorOffset} to ${pathOf(selection.focusNode)} @${selection.focusOffset}`
        : "selection: none",
    );
    for (const panel of panels) {
      const found = document.querySelectorAll(panel);
      lines.push("", `== ${panel}${found.length === 0 ? " (none)" : ""}`);
      for (const element of found) markup(element, 0);
    }
    settled.resolve(`${lines.join("\n")}\n`);
  };
  const stillBusy = (): string[] => [
    ...document
      .getAnimations()
      .filter(
        ({ playState, effect }) =>
          playState === "running" &&
          effect?.getComputedTiming().endTime !== Number.POSITIVE_INFINITY,
      )
      .map(({ effect }) => {
        const target = effect instanceof KeyframeEffect ? effect.target : null;
        return `an animation on ${pathOf(target)}`;
      }),
    ...[...document.querySelectorAll("#toast.show")].map(
      (toast) => `the toast “${toast.textContent}”`,
    ),
    ...[...document.querySelectorAll(".status[data-saved=saving]")].map(() => "a save"),
    ...[...document.querySelectorAll(".spin")]
      .filter((spinner) => spinner.checkVisibility())
      .map((spinner) => `a spinner at ${pathOf(spinner)}`),
  ];
  const wait = () => {
    const busy = stillBusy();
    if (busy.length === 0) setTimeout(describe, 100);
    else if (performance.now() > deadline) {
      settled.reject(new Error(`The page did not settle, waiting for ${busy.join(", ")}.`));
    } else setTimeout(wait, 50);
  };
  wait();
  return settled.promise;
}

const STREAM = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
const PDF_DATE = /D:\d{14}(?:Z|[+-]\d{2}'\d{2}'?)?/g;
const PDF_LENGTH = /\/Length \d+/g;
const PDF_OBJECT = /(?=\n\d+ 0 obj\b)/;

function streamText(body: string): string {
  let content: string;
  try {
    content = inflateSync(Buffer.from(body, "latin1")).toString("latin1");
  } catch {
    content = body;
  }
  return content.includes("\0")
    ? `binary sha256:${createHash("sha256").update(content, "latin1").digest("hex")}`
    : content;
}

function readablePdf(bytes: Buffer): string {
  return bytes
    .toString("latin1")
    .replace(/startxref\s+\d+/, "startxref")
    .split(PDF_OBJECT)
    .filter((object) => !object.includes("/Type /XRef"))
    .join("")
    .replace(STREAM, (_, body: string) => `stream\n${streamText(body)}\nendstream`)
    .replace(PDF_DATE, "D:date")
    .replace(PDF_LENGTH, "/Length n");
}

function copyFiles(from: string, to: string): void {
  if (!existsSync(from)) return;
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const source = join(from, entry.name);
    const target = join(to, entry.name);
    if (entry.name === ".git") continue;
    if (entry.isDirectory()) copyFiles(source, target);
    else if (entry.name.endsWith(".pdf")) {
      writeFileSync(`${target}.txt`, readablePdf(readFileSync(source)));
    } else copyFileSync(source, target);
  }
}

function history(gitDir: string): string {
  if (!existsSync(gitDir)) return "none\n";
  const refs = git(["--git-dir", gitDir, "for-each-ref", "--format=%(refname)"])
    .split("\n")
    .filter(Boolean);
  return refs
    .map((ref) =>
      [
        `== ${ref}`,
        git(["--git-dir", gitDir, "log", "--format=%s", "--name-status", ref]),
        git(["--git-dir", gitDir, "ls-tree", "-r", ref]),
      ].join("\n"),
    )
    .join("\n");
}

const SETTINGS_WRITE_SETTLED_MS = 500;
const SETTINGS_WRITES_END_MS = 10_000;

async function settingsAtRest(): Promise<void> {
  const settings = join(TRIAL, SETTINGS);
  const read = () => (existsSync(settings) ? readFileSync(settings, "utf8") : undefined);
  let text = read();
  let unchangedSince = Date.now();
  await waitFor(
    "the settings file to stop changing",
    () => {
      const now = read();
      if (now !== text) {
        text = now;
        unchangedSince = Date.now();
      }
      return Date.now() - unchangedSince >= SETTINGS_WRITE_SETTLED_MS;
    },
    SETTINGS_WRITES_END_MS,
    25,
  );
}

async function snapshot(step: string): Promise<void> {
  await settingsAtRest();
  copyFiles(join(TRIAL, LIBRARY), join(step, "files", LIBRARY));
  copyFiles(join(TRIAL, EXPORTS), join(step, "files", EXPORTS));
  if (existsSync(join(TRIAL, SETTINGS))) {
    copyFileSync(join(TRIAL, SETTINGS), join(step, "files", SETTINGS));
  }
  writeFileSync(
    join(step, "history.txt"),
    ["# Library", history(join(TRIAL, LIBRARY, ".git")), "# Remote", history(REMOTE)].join("\n"),
  );
}

const HIDE_CARET = `(() => {
  const style = document.createElement("style");
  style.id = "trial-hidden-caret";
  style.textContent = "* { caret-color: transparent !important; }";
  document.head.append(style);
  const { promise, resolve } = Promise.withResolvers();
  setTimeout(() => resolve(true), 50);
  return promise;
})()`;
const SHOW_CARET = `document.getElementById("trial-hidden-caret")?.remove()`;

async function caretlessPicture(page: Page): Promise<Buffer> {
  await page.evaluate(HIDE_CARET);
  try {
    return await page.picture();
  } finally {
    await page.evaluate(SHOW_CARET);
  }
}

const NOTES = "notes.txt";

function folderName(kind: "run" | "step", name: string): string {
  if (name === "" || name === "." || name.includes("..") || name.includes("/")) {
    throw new Error(
      `A ${kind} name must name one folder, without "/" or "..": ${JSON.stringify(name)}.`,
    );
  }
  return name;
}

export function runFolder(name: string): string {
  return join(RUNS, folderName("run", name));
}

export class Run {
  private readonly folder: string;

  private constructor(folder: string) {
    this.folder = folder;
  }

  static open(name: string): Run {
    const folder = runFolder(name);
    mkdirSync(folder, { recursive: true });
    return new Run(folder);
  }

  private step(name: string): string {
    const steps = readdirSync(this.folder, { withFileTypes: true }).filter((entry) =>
      entry.isDirectory(),
    );
    const number = steps.length + 1;
    const folder = `${String(number).padStart(2, "0")}-${folderName("step", name)}`;
    const step = join(this.folder, folder);
    mkdirSync(join(step, "files"), { recursive: true });
    return step;
  }

  note(line: string): void {
    appendFileSync(join(this.folder, NOTES), `${line}\n`);
  }

  async capture(
    page: Page,
    name: string,
    { panels = ["body"], picture = false }: { panels?: readonly string[]; picture?: boolean } = {},
  ): Promise<string> {
    const state = await page.evaluate<string>(`(${pageState})(${JSON.stringify(panels)})`);
    const shot = picture ? await caretlessPicture(page) : undefined;
    const step = this.step(name);
    writeFileSync(join(step, "page.txt"), state);
    if (shot) writeFileSync(join(step, "picture.png"), shot);
    await snapshot(step);
    return step;
  }

  async filesOnly(name: string): Promise<string> {
    const step = this.step(name);
    await snapshot(step);
    return step;
  }

  async commands(page: Page): Promise<string> {
    const outcomes = await runCommands(page);
    const step = this.step("commands");
    writeFileSync(join(step, "commands.json"), `${JSON.stringify(outcomes, null, 2)}\n`);
    await snapshot(step);
    return step;
  }
}
