const CLOUD =
  '<path d="M4.6 12.6h6.7a2.9 2.9 0 0 0 .3-5.8 4 4 0 0 0-7.7.9 2.5 2.5 0 0 0 .7 4.9Z"/>';

const ICONS = {
  alert: '<path d="M8 2.3 14.2 13H1.8L8 2.3Z"/><path d="M8 6.4v3M8 11.2v.1"/>',
  bookmark: '<path d="M4.5 2.5h7v11L8 10.7l-3.5 2.8Z"/>',
  branch:
    '<circle cx="4.5" cy="3.5" r="1.4"/><circle cx="4.5" cy="12.5" r="1.4"/><circle cx="11.5" cy="5" r="1.4"/><path d="M4.5 4.9v6.2M11.5 6.4c0 2.6-2.2 3.1-4.2 3.5-1.6.3-2.8 1-2.8 1.2"/>',
  check: '<path d="m3.5 8.5 3 3 6-7"/>',
  clock: '<circle cx="8" cy="8" r="5.6"/><path d="M8 4.8V8l2.2 1.4"/>',
  close: '<path d="m4.5 4.5 7 7M11.5 4.5l-7 7"/>',
  cloudclock: `${CLOUD}<path d="M8 7v2l1.5.7"/>`,
  clouddown: `${CLOUD}<path d="M8 7.2v3.4M6.6 9.3 8 10.7l1.4-1.4"/>`,
  cloudok: `${CLOUD}<path d="m6.4 9.7 1.2 1.2 2.3-2.5"/>`,
  cloudoff: `${CLOUD}<path d="m2.5 2.5 11 11"/>`,
  dots: '<circle cx="3.5" cy="8" r=".9" fill="currentColor"/><circle cx="8" cy="8" r=".9" fill="currentColor"/><circle cx="12.5" cy="8" r=".9" fill="currentColor"/>',
  down: '<path d="M4.5 6.5 8 10l3.5-3.5"/>',
  dual: '<path d="M3.2 3h2.6M1.8 5.8h5.4M1.8 8.4h5.4M1.8 11h3.6M10.2 3h2.6M8.8 5.8h5.4M8.8 8.4h5.4M8.8 11h3.6"/>',
  ereader:
    '<rect x="3.3" y="1.8" width="9.4" height="12.4" rx="1.5"/><path d="M5.7 4.9h4.6M5.7 7.4h4.6M5.7 9.9h2.6"/>',
  export: '<path d="M8 10V2.5M5 5.5l3-3 3 3M3 11.5v2h10v-2"/>',
  file: '<path d="M4 2h5l3 3v9H4Z"/><path d="M9 2v3h3"/>',
  find: '<circle cx="7" cy="7" r="4.3"/><path d="m10.3 10.3 3.4 3.4"/>',
  findings:
    '<path d="M2.5 4h7.5M2.5 8h5M2.5 12h7.5"/><circle cx="12.6" cy="8" r="1.3" fill="currentColor"/>',
  focus: '<path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/>',
  import: '<path d="M8 2.5v7.5M5 7l3 3 3-3M3 11.5v2h10v-2"/>',
  info: '<circle cx="8" cy="8" r="5.6"/><path d="M8 7.5v3M8 5.3v.1"/>',
  keyboard:
    '<rect x="1.5" y="3.8" width="13" height="8.6" rx="1.6"/><path d="M4.3 6.6h.1M6.8 6.6h.1M9.2 6.6h.1M11.7 6.6h.1M4.3 9.4h.1M11.7 9.4h.1M6.4 9.4h3.2"/>',
  left: '<path d="M9.5 4.5 6 8l3.5 3.5"/>',
  locate:
    '<circle cx="8" cy="8" r="4.5"/><circle cx="8" cy="8" r=".9" fill="currentColor"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2"/>',
  minus: '<path d="M3.5 8h9"/>',
  moon: '<path d="M13 9.6A5.4 5.4 0 0 1 6.4 3 5.4 5.4 0 1 0 13 9.6Z"/>',
  plus: '<path d="M8 3.5v9M3.5 8h9"/>',
  reading:
    '<path d="M8 4.5C6.6 3.4 4.6 3 2 3v9.5c2.6 0 4.6.4 6 1.5 1.4-1.1 3.4-1.5 6-1.5V3c-2.6 0-4.6.4-6 1.5Z"/><path d="M8 4.5V14"/>',
  redo: '<path d="m10.2 3.5 3 3-3 3"/><path d="M13.2 6.5H6.5a3.5 3.5 0 0 0 0 7h2"/>',
  right: '<path d="M6.5 4.5 10 8l-3.5 3.5"/>',
  sidebar: '<rect x="1.8" y="2.6" width="12.4" height="10.8" rx="2"/><path d="M6.2 2.6v10.8"/>',
  spin: '<path d="M8 2.6a5.4 5.4 0 1 1-5.4 5.4"/>',
  sun: '<circle cx="8" cy="8" r="2.8"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1"/>',
  undo: '<path d="M5.8 3.5 2.8 6.5l3 3"/><path d="M2.8 6.5h6.7a3.5 3.5 0 0 1 0 7H7.5"/>',
  unsaved: '<circle cx="8" cy="8" r="5.8"/><path d="M8 4.9v3.6M8 10.9v.1"/>',
  up: '<path d="M4.5 9.5 8 6l3.5 3.5"/>',
};

export type IconName = keyof typeof ICONS;

export function icon(name: IconName, size: number, className = ""): string {
  const classes = name === "spin" ? `${className} spin`.trim() : className;
  const attribute = classes ? ` class="${classes}"` : "";
  return `<svg${attribute} viewBox="0 0 16 16" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  text = "",
): HTMLElementTagNameMap[K] {
  const dom = document.createElement(tag);
  if (className) dom.className = className;
  if (text) dom.textContent = text;
  return dom;
}

export function button(
  className = "",
  text = "",
  type: "button" | "submit" = "button",
): HTMLButtonElement {
  const dom = el("button", className, text);
  dom.type = type;
  return dom;
}

export function note(iconName: IconName, text: string, tone = ""): HTMLElement {
  const dom = el("div", `note${tone ? ` ${tone}` : ""}`);
  const mark = el("span", "note-icon");
  mark.innerHTML = icon(iconName, 15);
  dom.append(mark, el("span", "", text));
  return dom;
}

const preventFocusChange = (event: Event) => event.preventDefault();

export function filterField(className: string, label: string) {
  const box = el("div", className);
  box.innerHTML = icon("find", 14);
  const field = el("input");
  field.type = "text";
  field.placeholder = label;
  field.spellcheck = false;
  field.autocomplete = "off";
  field.setAttribute("aria-label", label);
  const clear = button(`${className}-clear`);
  clear.innerHTML = icon("close", 14);
  clear.tabIndex = -1;
  clear.title = "Clear the filter";
  clear.setAttribute("aria-label", clear.title);
  clear.hidden = true;
  clear.addEventListener("pointerdown", preventFocusChange);
  box.append(field, clear);
  return { box, field, clear };
}

export function keepFocusInTheScript(
  control: HTMLElement,
  options?: AddEventListenerOptions,
): void {
  control.addEventListener("mousedown", preventFocusChange, options);
}

export function markAvailable(control: HTMLElement, available: boolean): void {
  if (available) control.removeAttribute("aria-disabled");
  else control.setAttribute("aria-disabled", "true");
}

export function afterNextPaint(draw: () => void): void {
  requestAnimationFrame(() => setTimeout(draw));
}

export function aShownControlHasFocus(): boolean {
  const active = document.activeElement;
  return (
    !!active && active !== document.body && active.checkVisibility({ visibilityProperty: true })
  );
}
