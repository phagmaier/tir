export const COULD_NOT_READ_LIBRARY = "Tir could not read the library";

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function sentence(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

export function counted(count: number, thing: string): string {
  return `${count} ${thing}${count === 1 ? "" : "s"}`;
}

export function couldNotSave(name: string): string {
  return `Tir could not save “${name}”`;
}
