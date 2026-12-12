import { featureScript } from "../src/core/fixtures/scripts.ts";
import { paginate } from "../src/core/paginate.ts";

const SCENES = 150;
const FEATURE_PAGES = { from: 110, to: 135 };
const SAMPLES = 25;
const TARGET_MS = 16;

const script = featureScript(SCENES);
const pageCountOfWarmUp = paginate(script).length;
if (pageCountOfWarmUp < FEATURE_PAGES.from || pageCountOfWarmUp > FEATURE_PAGES.to) {
  console.error(
    `Expected ${FEATURE_PAGES.from}–${FEATURE_PAGES.to} pages in the timing fixture; got ${pageCountOfWarmUp}.`,
  );
  process.exit(1);
}

const samples = Array.from({ length: SAMPLES }, () => {
  const start = performance.now();
  paginate(script);
  return performance.now() - start;
}).sort((a, b) => a - b);
const median = samples[Math.floor(SAMPLES / 2)] as number;
console.log(
  `${pageCountOfWarmUp} pages: ${median.toFixed(2)} ms median over ${SAMPLES} runs (target <${TARGET_MS} ms).`,
);
process.exitCode = median < TARGET_MS ? 0 : 1;
