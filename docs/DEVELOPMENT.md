# Development and verification

## Safe local storage

`COMICPEDIA_DATA_DIR` optionally selects the physical directory for SQLite, images, trash and demo seed data. With no override the application retains `./data`. Persisted image references use logical `data/images/...` paths so new databases can be moved with their image directory. Existing absolute image paths are accepted only inside the configured media boundary.

Do not point test or build verification at real user data. Vitest setup allocates a fresh temporary data directory for every test file, regardless of inherited configuration. The database module refuses the default runtime directory in test mode without an explicit directory. Suite teardown closes all tracked SQLite connections before removing its exact temporary directory. Individual tests that create additional databases must close their handles before deleting their fixtures.

## Commands

```sh
corepack pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Use Node.js 22.x and pnpm 12.10.0. Corepack reads the pinned version from `package.json`. Run `corepack enable` to use the `pnpm` commands above, or prefix each with `corepack`. The checked-in `pnpm-workspace.yaml` permits the install script that provides the native `better-sqlite3` binding.

`pnpm build` uses a fresh temporary data directory for static generation and removes it on completion. `pnpm dev` and `pnpm start` use `COMICPEDIA_DATA_DIR`, which defaults to `./data`.

`pnpm clean` removes generated build and test artifacts such as `.next`, `coverage`, and Playwright reports. To try a fresh database, stop the app and run it with `COMICPEDIA_DATA_DIR` set to a new directory. Keep the previous directory as a backup.

CI runs lint, typecheck, tests, and a production build on Ubuntu and Windows. Ubuntu also runs the Playwright smoke tests against that build with separate runtime storage.

## Docker readiness and ports

Compose publishes `127.0.0.1:61323` by default. Set `COMICPEDIA_HOST_PORT` to choose a different host port. Set `COMICPEDIA_HOST_BIND` to publish on a different host address. The container listens on port `61323` and its health check probes `/api/ready`, which verifies SQLite access. The `comicpedia-data` volume is mounted at `/app/data`.

## Live accuracy smoke tests

Ordinary tests never invoke live providers. To explicitly run the existing live accuracy suite, provide a private version-2 API configuration file via `SMOKE_CONFIG_PATH`, plus the existing `SMOKE_BASE_URL` or script-managed server settings. Keep that JSON outside tracked files (for example inside the ignored `.codex` directory). It may contain credentials and must not be committed or printed.

The smoke test reads this explicit configuration, not the runtime SQLite database. Reports default to `.codex/smoke-reports`; `SMOKE_REPORT_DIR` can select another private output directory. `RUN_ACCURACY_SMOKE=1` explicitly opts into provider requests and possible cost. Text-only smoke success is not proof of VLM or image-generation capability.

## Storage regression coverage

- Windows-safe database close/reopen and ownership surviving module resets.
- Refusal to implicitly use runtime data during tests.
- Single-component storage identifiers, lexical path bounds, junction rejection.
- Missing-key cache refresh after write and after trash/restore.
- Existing trash copies are not overwritten; canonical and migrated groups are preflighted together.
- Bulk delete rejects malformed identifiers before I/O and preserves restorable task metadata.
- Single delete preserves the live record when its image transfer fails.
- Real SQLite/filesystem/API restore roundtrip verifies returned PNG bytes, not only mock calls.
- Image registry path reads use the same boundary as direct storage reads.

Remaining authorization, generation lifecycle, provider, export and UI work is tracked in `REFACTOR_PROGRESS.md`; these regressions do not constitute complete application security or full refactor acceptance.
