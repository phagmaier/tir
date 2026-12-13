export function loadFontsWith(load: () => Promise<unknown[]>): void {
  Object.defineProperty(document, "fonts", { value: { load }, configurable: true });
}

export function forgetFonts(): void {
  Reflect.deleteProperty(document, "fonts");
}
