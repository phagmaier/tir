import { describe, expect, it } from "vitest";
import { keptPlace } from "./places.ts";
import {
  DEFAULT_SETTINGS,
  readSettings,
  type Settings,
  writeSettings,
  zoomIn,
  zoomOut,
} from "./settings.ts";

const file = `{
  "format": "tir-settings",
  "version": 1,
  "zoom": 1.25,
  "theme": "light",
  "focus": true,
  "sidebar": "collapsed"
}
`;
const settings: Settings = {
  zoom: 1.25,
  fit: null,
  theme: "light",
  interfaceText: "standard",
  focus: true,
  sidebarCollapsed: true,
  sidebarWidth: 280,
  typewriter: false,
  project: null,
  library: null,
  places: [],
};

describe("the settings file", () => {
  it("writes one setting per line and reads back what it wrote", () => {
    expect(writeSettings(settings)).toBe(file);
    expect(readSettings(file)).toEqual(settings);
    expect(readSettings(writeSettings(DEFAULT_SETTINGS))).toEqual(DEFAULT_SETTINGS);
  });

  it("gives the defaults when there is no file or it is damaged", () => {
    for (const text of [null, "", "{", file.slice(0, 40), "null", "[]", "1.25", '"zoom"']) {
      expect(readSettings(text)).toEqual(DEFAULT_SETTINGS);
    }
  });

  it("gives the defaults for a JSON file that is not Tir's settings", () => {
    expect(readSettings('{"zoom": 1.25, "theme": "light"}')).toEqual(DEFAULT_SETTINGS);
    expect(readSettings(file.replace("tir-settings", "tir-draft"))).toEqual(DEFAULT_SETTINGS);
  });

  it("keeps each readable setting and gives the default for one it cannot read", () => {
    const read = (change: string) => readSettings(file.replace(/"focus": true/, change));
    expect(read('"focus": "yes"')).toEqual({ ...settings, focus: false });
    expect(readSettings(file.replace('"light"', '"eink"'))).toEqual({ ...settings, theme: "eink" });
    expect(readSettings(file.replace('"light"', '"sepia"'))).toEqual({
      ...settings,
      theme: "dark",
    });
    expect(readSettings(file.replace('"collapsed"', "true"))).toEqual({
      ...settings,
      sidebarCollapsed: false,
    });
    expect(readSettings(file.replace("1.25", '"125%"'))).toEqual({ ...settings, zoom: 1 });
  });

  it("reads a newer Tir's file, leaving the fields it does not know alone", () => {
    expect(readSettings(file.replace(/"focus": true/, '"focus": true, "ruler": "on"'))).toEqual(
      settings,
    );
    expect(readSettings(file.replace('"version": 1', '"version": 7'))).toEqual(settings);
  });

  it("keeps the library the writer set, and reads a file without one as the default", () => {
    expect(readSettings(file).library).toBeNull();
    const moved = file.replace('"collapsed"', '"collapsed",\n  "library": "~/Scripts/Tir"');
    expect(readSettings(moved)).toEqual({ ...settings, library: "~/Scripts/Tir" });
    expect(writeSettings({ ...settings, library: "~/Scripts/Tir" })).toBe(moved);
    expect(readSettings(moved.replace('"~/Scripts/Tir"', "42")).library).toBeNull();
  });

  it("keeps the project last shown, and reads a file without one as none", () => {
    expect(readSettings(file).project).toBeNull();
    const shown = file.replace('"collapsed"', '"collapsed",\n  "project": "Salt Line 2"');
    expect(readSettings(shown)).toEqual({ ...settings, project: "Salt Line 2" });
    expect(writeSettings({ ...settings, project: "Salt Line 2" })).toBe(shown);
    expect(readSettings(shown.replace('"Salt Line 2"', "null")).project).toBeNull();
  });

  it("keeps the docked width, using 280 for older files or unusable widths", () => {
    const sized = (value: string) =>
      file.replace('"collapsed"', `"collapsed",\n  "sidebarWidth": ${value}`);
    expect(writeSettings({ ...settings, sidebarWidth: 367 })).toBe(sized("367"));
    for (const width of [220, 367, 480]) {
      expect(readSettings(sized(String(width))).sidebarWidth).toBe(width);
    }
    for (const value of ["219", "481", "230.5", '"320"', "null"]) {
      expect(readSettings(sized(value))).toEqual(settings);
    }
    expect(readSettings(file).sidebarWidth).toBe(280);
  });

  it("keeps Large and Larger interface text across a restart, reading an older file or an unknown size as Standard", () => {
    expect(readSettings(file).interfaceText).toBe("standard");
    for (const size of ["large", "larger"] as const) {
      const sized = file.replace('"light",', `"light",\n  "interfaceText": "${size}",`);
      expect(writeSettings({ ...settings, interfaceText: size })).toBe(sized);
      expect(readSettings(sized)).toEqual({ ...settings, interfaceText: size });
    }
    for (const value of ['"standard"', '"Larger"', '"huge"', "15", "null"]) {
      const sized = file.replace('"light",', `"light",\n  "interfaceText": ${value},`);
      expect(readSettings(sized)).toEqual(settings);
    }
  });

  it("keeps typewriter scrolling on across a restart, and reads a file without it as off", () => {
    expect(readSettings(file).typewriter).toBe(false);
    const on = file.replace('"collapsed"', '"collapsed",\n  "typewriter": true');
    expect(readSettings(on)).toEqual({ ...settings, typewriter: true });
    expect(writeSettings({ ...settings, typewriter: true })).toBe(on);
    expect(readSettings(on.replace("true\n", '"on"\n')).typewriter).toBe(false);
  });

  it("keeps the places drafts were left, and reads a file without them as none", () => {
    const at = { project: "salt", draft: "first", folder: "Salt Line", file: "First Draft.tir" };
    const places = [
      keptPlace(null, at, {
        texts: ["INT. HARBOUR OFFICE - NIGHT"],
        caret: { element: 0, offset: 4 },
        view: { line: { element: 0, offset: 0 }, below: 120, pan: 0.5 },
      }),
    ];
    const left = writeSettings({ ...settings, places });
    expect(readSettings(left)).toEqual({ ...settings, places });
    expect(left).not.toContain("HARBOUR");
    expect(readSettings(left.replace('"places": [', '"places": 7, "was": [')).places).toEqual([]);
  });

  it.each(["width", "page"] as const)("keeps Fit %s beside the last fixed step", (fit) => {
    const fitted = file.replace('"zoom": 1.25,', `"zoom": 1.25,\n  "fit": "${fit}",`);
    expect(writeSettings({ ...settings, fit })).toBe(fitted);
    expect(readSettings(fitted)).toEqual({ ...settings, fit });
    expect(readSettings(fitted.replace(fit, "unknown"))).toEqual(settings);
  });

  it("takes the nearest zoom step for a zoom that is not one", () => {
    const zoom = (value: string) => readSettings(file.replace("1.25", value)).zoom;
    expect(zoom("1.2")).toBe(1.25);
    expect(zoom("1.04")).toBe(1);
    expect(zoom("0.66")).toBe(0.7);
    expect(zoom("9")).toBe(2);
    expect(zoom("-1")).toBe(0.5);
  });
});

describe("zoom steps", () => {
  it("step in and out by tens of percent below 100% and wider steps above", () => {
    const up = [0.5];
    while (up.length < 12) up.push(zoomIn(up.at(-1) as number));
    expect(up).toEqual([0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2]);
    const down = [2];
    while (down.length < 12) down.push(zoomOut(down.at(-1) as number));
    expect(down).toEqual([2, 1.75, 1.5, 1.25, 1.1, 1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.5]);
  });
});
