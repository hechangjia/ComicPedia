import { rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDirectory = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const generatedDirectories = [
  ".next",
  "out",
  "coverage",
  "playwright-report",
  "test-results",
  "blob-report",
];

for (const directory of generatedDirectories) {
  await rm(path.join(rootDirectory, directory), {
    force: true,
    recursive: true,
    maxRetries: 3,
    retryDelay: 100,
  });
}

console.log("Removed generated build and test artifacts. Runtime data was left untouched.");
