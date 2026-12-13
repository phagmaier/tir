import { devScript } from "../../../src/ui/development.ts";
import { pdfOptions } from "./drafts.ts";
import type { Driver } from "./driver.ts";
import { type Flow, withSaltLineFirstDraft } from "./flow.ts";

function writeSpikeFirstDraft(): void {
  withSaltLineFirstDraft(devScript("spike"));
}

async function exportPdf(driver: Driver): Promise<void> {
  await driver.step("start", { picture: true });
  await pdfOptions(driver);
  await driver.key("Return");
  await driver.idle();
  await driver.step("pdf");
}

export const pdf: Flow = {
  prepare: writeSpikeFirstDraft,
  drive: exportPdf,
};
