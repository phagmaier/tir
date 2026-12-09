export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function sentence(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

export function couldNotSave(name: string): string {
  return `Tir could not save “${name}”`;
}
