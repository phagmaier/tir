import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { brokenLinks } from "./links.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

const listed = execFileSync(
  "git",
  ["ls-files", "--cached", "--others", "--exclude-standard", "--deduplicate", "-z", "--", "*.md"],
  { cwd: ROOT, encoding: "utf8" },
);
const files = listed.split("\0").filter((file) => file !== "" && existsSync(join(ROOT, file)));
const broken = brokenLinks(files, {
  read: (file) => readFileSync(join(ROOT, file), "utf8"),
  exists: (path) => existsSync(join(ROOT, path)),
});

for (const { file, line, target, missing } of broken) {
  console.error(`${file}:${line}: ${target} names no such ${missing}`);
}
console.log(
  broken.length === 0
    ? `Every relative link in ${files.length} Markdown files resolves.`
    : `${broken.length} broken links in ${files.length} Markdown files.`,
);
process.exitCode = broken.length === 0 ? 0 : 1;
