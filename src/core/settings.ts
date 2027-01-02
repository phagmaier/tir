import { parseRecord } from "./json.ts";
import { type KeptPlace, readPlaces } from "./places.ts";

export const THEMES = ["dark", "light", "eink"] as const;

export type Theme = (typeof THEMES)[number];

export type InterfaceText = "standard" | "large" | "larger";

export interface Settings {
  readonly zoom: number;
  readonly fit: "width" | "page" | null;
  readonly theme: Theme;
  readonly interfaceText: InterfaceText;
  readonly focus: boolean;
  readonly sidebarCollapsed: boolean;
  readonly sidebarWidth: number;
  readonly typewriter: boolean;
  readonly project: string | null;
  readonly library: string | null;
  readonly places: readonly KeptPlace[];
}

export const ZOOM_STEPS: readonly number[] = [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];

export const MIN_SIDEBAR_WIDTH = 220;
export const MAX_SIDEBAR_WIDTH = 480;

export const DEFAULT_SETTINGS: Settings = {
  zoom: 1,
  fit: null,
  theme: "dark",
  interfaceText: "standard",
  focus: false,
  sidebarCollapsed: false,
  sidebarWidth: 280,
  typewriter: false,
  project: null,
  library: null,
  places: [],
};

const SETTINGS_FORMAT = "tir-settings";
const SETTINGS_VERSION = 1;

export function zoomIn(zoom: number): number {
  return ZOOM_STEPS.find((step) => step > zoom) ?? (ZOOM_STEPS.at(-1) as number);
}

export function zoomOut(zoom: number): number {
  return ZOOM_STEPS.findLast((step) => step < zoom) ?? (ZOOM_STEPS[0] as number);
}

function nearestStep(zoom: number): number {
  let best = ZOOM_STEPS[0] as number;
  for (const step of ZOOM_STEPS) if (Math.abs(step - zoom) < Math.abs(best - zoom)) best = step;
  return best;
}

export function readSettings(text: string | null): Settings {
  const data = text === null ? null : parseRecord(text);
  if (data?.format !== SETTINGS_FORMAT) return DEFAULT_SETTINGS;
  const {
    zoom,
    fit,
    theme,
    interfaceText,
    focus,
    sidebar,
    sidebarWidth,
    typewriter,
    project,
    library,
    places,
  } = data;
  return {
    zoom:
      typeof zoom === "number" && Number.isFinite(zoom) ? nearestStep(zoom) : DEFAULT_SETTINGS.zoom,
    fit: fit === "width" || fit === "page" ? fit : null,
    theme: THEMES.find((known) => known === theme) ?? DEFAULT_SETTINGS.theme,
    interfaceText:
      interfaceText === "large" || interfaceText === "larger"
        ? interfaceText
        : DEFAULT_SETTINGS.interfaceText,
    focus: typeof focus === "boolean" ? focus : DEFAULT_SETTINGS.focus,
    sidebarCollapsed:
      sidebar === "collapsed" || sidebar === "open"
        ? sidebar === "collapsed"
        : DEFAULT_SETTINGS.sidebarCollapsed,
    sidebarWidth:
      typeof sidebarWidth === "number" &&
      Number.isInteger(sidebarWidth) &&
      sidebarWidth >= MIN_SIDEBAR_WIDTH &&
      sidebarWidth <= MAX_SIDEBAR_WIDTH
        ? sidebarWidth
        : DEFAULT_SETTINGS.sidebarWidth,
    typewriter: typeof typewriter === "boolean" ? typewriter : DEFAULT_SETTINGS.typewriter,
    project: typeof project === "string" ? project : DEFAULT_SETTINGS.project,
    library: typeof library === "string" ? library : DEFAULT_SETTINGS.library,
    places: readPlaces(places),
  };
}

export function writeSettings(settings: Settings): string {
  const file = {
    format: SETTINGS_FORMAT,
    version: SETTINGS_VERSION,
    zoom: settings.zoom,
    ...(settings.fit ? { fit: settings.fit } : {}),
    theme: settings.theme,
    ...(settings.interfaceText === DEFAULT_SETTINGS.interfaceText
      ? {}
      : { interfaceText: settings.interfaceText }),
    focus: settings.focus,
    sidebar: settings.sidebarCollapsed ? "collapsed" : "open",
    ...(settings.sidebarWidth === DEFAULT_SETTINGS.sidebarWidth
      ? {}
      : { sidebarWidth: settings.sidebarWidth }),
    ...(settings.typewriter ? { typewriter: true } : {}),
    ...(settings.project === null ? {} : { project: settings.project }),
    ...(settings.library === null ? {} : { library: settings.library }),
    ...(settings.places.length === 0 ? {} : { places: settings.places }),
  };
  return `${JSON.stringify(file, null, 2)}\n`;
}
