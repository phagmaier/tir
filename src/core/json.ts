export function oneLineJson(value: unknown): string {
  return JSON.stringify(value).replace(
    /[\u2028\u2029]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16)}`,
  );
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseRecord(text: string): Record<string, unknown> | null {
  try {
    const data: unknown = JSON.parse(text);
    return isRecord(data) ? data : null;
  } catch {
    return null;
  }
}

export class Refusal extends Error {}

type JsonRead<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: string };

type ReadVersion<T> = (data: Record<string, unknown>, version: number) => T;

export class JsonFile {
  private readonly kind: string;
  private readonly format: string;
  private readonly newest: number;

  constructor(kind: string, format: string, newest: number) {
    this.kind = kind;
    this.format = format;
    this.newest = newest;
  }

  read<T>(text: string, readVersion: ReadVersion<T>): JsonRead<T> {
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch (error) {
      const reason = error instanceof Error ? ` (${error.message})` : "";
      return { ok: false, error: this.damaged(`it is not complete JSON${reason}`).message };
    }
    try {
      return { ok: true, value: this.readVersioned(data, readVersion) };
    } catch (error) {
      if (error instanceof Refusal) return { ok: false, error: error.message };
      throw error;
    }
  }

  readBack(text: string, readVersion: ReadVersion<unknown>): string {
    const check = this.read(text, readVersion);
    if (!check.ok) {
      throw new Error(`Tir made a ${this.kind} file it could not read back. ${check.error}`);
    }
    return text;
  }

  damaged(detail: string): Refusal {
    return new Refusal(`The ${this.kind} file is damaged: ${detail}.`);
  }

  rejectUnknownKeys(data: Record<string, unknown>, known: readonly string[], where: string): void {
    for (const key of Object.keys(data)) {
      if (!known.includes(key)) throw this.damaged(`${where} has an unexpected field "${key}"`);
    }
  }

  private readVersioned<T>(data: unknown, readVersion: ReadVersion<T>): T {
    if (!isRecord(data) || data.format !== this.format) {
      throw new Refusal(`This file is not a Tir ${this.kind}.`);
    }
    const version = data.version;
    if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
      throw this.damaged("its format version is missing or invalid");
    }
    if (version > this.newest) {
      throw new Refusal(
        `This ${this.kind} was saved by a newer version of Tir (${this.kind} format ${version}; this version reads format ${this.newest}). Update Tir to open it.`,
      );
    }
    return readVersion(data, version);
  }
}
