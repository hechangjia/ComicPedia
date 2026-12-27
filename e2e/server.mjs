// Exercise the same standalone entry point as Docker, with disposable storage.
// Never read a developer's .env files or reuse their running application.
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

const sandbox = mkdtempSync(join(tmpdir(), "comicpedia-e2e-"));
const root = join(sandbox, "app");
process.once("exit", () => rmSync(sandbox, { recursive: true, force: true, maxRetries: 3 }));
cpSync(".next/standalone", root, {
  recursive: true,
  verbatimSymlinks: true,
  filter: (file) => !basename(file).startsWith(".env"),
});
cpSync(".next/static", join(root, ".next/static"), { recursive: true });
cpSync("public", join(root, "public"), { recursive: true });

const child = spawn(process.execPath, ["server.js"], {
  cwd: root,
  stdio: "inherit",
  env: {
    PATH: process.env.PATH,
    NODE_ENV: "production",
    NEXT_TELEMETRY_DISABLED: "1",
    HOSTNAME: "127.0.0.1",
    PORT: "4173",
    COMICPEDIA_DATA_DIR: join(sandbox, "data"),
  },
});
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => child.kill(signal));
}
child.once("exit", (code, signal) => {
  process.exitCode = code ?? (signal === "SIGTERM" || signal === "SIGINT" ? 0 : 1);
});
