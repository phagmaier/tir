import { load, Page, usingPage } from "../inspector.ts";
import { runTool } from "../options.ts";
import { pageModule } from "../page-module.ts";
import { changeSettings, puttingSettingsBack } from "../window-settings.ts";
import { type Options, optionsFrom, USAGE } from "./options.ts";
import { missesIn, report } from "./report.ts";

const IN_PAGE = new URL("./in-page.ts", import.meta.url);

async function checkEditor({ trial, fixture, settings }: Options): Promise<number> {
  const result = await puttingSettingsBack(trial, () =>
    usingPage(
      fixture === undefined ? Page.open(trial) : load(trial, `?fixture=${fixture}`),
      async (page) => {
        await changeSettings(page, settings);
        return pageModule<typeof import("./in-page.ts")>(page, IN_PAGE)("checkPlacement");
      },
    ),
  );
  console.log(report(result));
  return missesIn(result) > 0 ? 1 : 0;
}

await runTool(USAGE, optionsFrom, checkEditor);
