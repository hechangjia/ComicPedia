import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDirectory = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const require = createRequire(import.meta.url);
const nextCli = require.resolve("next/dist/bin/next");
const dataDirectory = mkdtempSync(path.join(os.tmpdir(), "comicpedia-build-"));

try {
  const result = spawnSync(process.execPath, [nextCli, "build", ...process.argv.slice(2)], {
    cwd: rootDirectory,
    env: { ...process.env, COMICPEDIA_DATA_DIR: dataDirectory },
    stdio: "inherit",
  });

  if (result.error) throw result.error;
  if (result.signal) console.error(`Next.js build stopped with ${result.signal}.`);
  process.exitCode = result.status ?? 1;
} finally {
  rmSync(dataDirectory, { force: true, recursive: true, maxRetries: 3, retryDelay: 100 });
}
