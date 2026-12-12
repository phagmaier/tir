import { dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "./inspector.ts";

const SERVED_FOLDER = dirname(import.meta.dirname);

export type PageModule<Module> = <Name extends keyof Module & string>(
  name: Name,
  ...args: Module[Name] extends (...args: infer Args) => unknown ? Args : never
) => Promise<Module[Name] extends (...args: never[]) => infer Result ? Awaited<Result> : never>;

export function pageModule<Module>(page: Page, file: URL): PageModule<Module> {
  const path = `/${relative(SERVED_FOLDER, fileURLToPath(file))}`;
  return async (name, ...args) => {
    const call = `module.${name}(...${JSON.stringify(args)})`;
    try {
      return await page.evaluate(`import(${JSON.stringify(path)}).then((module) => ${call})`);
    } catch (error) {
      throw new Error(`${name} failed in the page.`, { cause: error });
    }
  };
}
