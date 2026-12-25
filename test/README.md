# Test Infrastructure

`test/` is its own pnpm workspace package (`frogbot-test-suite`) with
`"type": "module"` set so every config file under `test/<suite>/`
loads as ESM. It mirrors Payload's `test/` layout.

## Quick Start

```bash
# Unit tests (no Docker needed)
pnpm test:unit

# Integration tests with SQLite (default, no Docker needed)
pnpm test:int

# Integration tests with MongoDB (needs Docker)
docker compose -f test/docker-compose.yml --profile mongodb up -d
pnpm test:int:mongo

# MongoDB search suites (test/search/mongodb) also need a search-enabled server
docker compose -f test/docker-compose.yml --profile mongodb-search up -d
pnpm test:int:mongo test/search/mongodb

# Integration tests with Postgres
docker compose -f test/docker-compose.yml --profile postgres up -d
pnpm test:int:pg

# All services (storage, kv, db)
pnpm docker:start
pnpm test:int

# Only the kv and storage adapter suites
pnpm test:int test/kv/int.spec.ts test/storage/int.spec.ts test/storage-s3/int.spec.ts test/storage-gcs/int.spec.ts test/storage-azure/int.spec.ts test/storage-vercel-blob/int.spec.ts
```

Unit specs share a process, one file after another, so FrogBot's dependencies load once instead of once per file. Each file still gets a fresh copy of our own modules, and `test/unit/setup.ts` puts timers, globals and environment variables back after it. It also hides the methods that a library adds to arrays and strings, because `for...in` in another library would pick them up. A spec that calls `vi.mock`, `vi.doMock` or `vi.resetModules` runs in a process of its own (the `unit-isolated` project); `vitest.config.ts` finds those by itself. They are the slow ones, so pass a fake in where you can. An import of `frogbot` or `@frogbotai/*` in a unit spec loads that package's source, so it doesn't need a mock that points there.

The int, gateway-integration, e2e and browser runs and `pnpm check test-types` each hold one of 3 machine-wide slots (`scripts/lib/slot.mjs`), so parallel worktrees wait for a free one instead of running more at once.

## Layout

```
test/
├── __helpers/shared/           # boot harness, REST client, seeders
│   ├── bootFrogBot.ts          # boots a frogbot HTTP server + DB
│   ├── buildTestConfig.ts      # shared config builder (db, secret, defaults)
│   ├── FrogBotRESTClient.ts    # fetch wrapper bound to the booted port
│   ├── db/                     # adapter registry + codegen
│   │   └── dbAdapters.ts       # maps FROGBOT_DATABASE to adapter imports
│   ├── storage/                # storage contract suite + skip helpers
│   │   ├── storageContractSuite.ts
│   │   └── skipIfUnreachable.ts
│   └── clearAndSeed/           # truncate + named scenarios
├── database/                   # db adapter contract suite (CRUD)
├── storage/                    # storage adapter suites
│   ├── s3/
│   ├── gcs/
│   ├── azure/
│   ├── vercel-blob/
│   ├── local/
│   └── r2/                     # todo — no local emulator
├── kv/                         # KV adapter suite (Redis)
├── email/                      # piece-backed email suite (mocked fetch)
├── collections-rest/           # CRUD, pagination, filtering, 404s
├── auth/                       # login, tokens, access control
├── config/                     # buildConfig validation, edge cases
├── plugins/                    # plugin lifecycle, mutation, errors
├── e2e/                        # end-to-end specs (*.e2e.spec.ts)
│
│   Each suite contains:
│   ├── config.ts               # default export of buildTestConfig(...)
│   ├── frogbot-types.ts        # committed generated types (per-suite)
│   ├── shared.ts               # slug + fixture constants
│   └── int.spec.ts             # tests (run by `pnpm test:int`)
│
├── docker-compose.yml          # all Docker emulator services
├── vitest.setup.ts             # generates adapter file + TCP probes
└── package.json                # frogbot-test-suite (workspace package)
```

## Principles

1. **Tests speak FrogBot, not Payload.** Use `booted.frogbot.create(...)`,
   never `payload.create(...)`. The test surface is `FrogBotInstance`.
2. **Feature-focused suites.** One directory per concern (auth, config,
   database, plugins, storage, kv, email). Not monolithic.
3. **`buildTestConfig` for all suite configs.** Every `config.ts` uses the
   shared helper — never raw `buildConfig` with manual db/secret/typescript.
4. **`openAccess` for non-auth suites.** Payload denies unauthenticated
   requests by default. Test collections that aren't specifically testing
   access control must use `openAccess`.
5. **No server boot for pure logic.** Suites like `config/` and `plugins/`
   call `buildConfig()` directly without booting a server — fast and isolated.
6. **`typescript: { autoGenerate: false }`** is injected by `buildTestConfig`.
   Payload auto-runs `generate:types` on boot in non-production envs, which
   spawns a child process that hits pre-existing import errors. Disabling it
   keeps test boot clean.
7. **Adapters via `@frogbotai/*` packages.** Never import `@payloadcms/db-*`
   directly in tests. Use `@frogbotai/db-mongodb` (or future adapters).
8. **Graceful local skipping.** Tests that require Docker services skip with a
   clear message if the service is unreachable locally.
9. **Per-suite DB isolation.** Each suite gets a unique database name
   (derived from filename) to avoid conflicts when suites run sequentially
   against shared Docker services.
   Git worktrees can run tests at the same time: fixed ports and database
   names get a per-checkout offset from `test/__helpers/shared/testPorts.ts`
   (0 for the `frogbot` checkout and CI, `(n % 50 || 50) × 100` for a folder ending in
   a number `n`, otherwise a hash of the folder name). Docker storage
   emulators still share their buckets.
10. **Start long-running servers with `spawnServer`.** Any spec that starts
    `next dev`, `next build` or another long-lived process must use
    `spawnServer` from `test/e2e/process.ts`, and stop it with
    `terminateProcess`. Each server then runs under `test/e2e/guardian.mjs`,
    which kills its whole process group as soon as the test process dies, even
    on Ctrl-C, a crash or SIGKILL. Never use `spawn(..., { detached: true })`
    directly. An orphaned `next dev` holds about 2 GB, and leftovers pile up
    across runs. Get ports from `getFreePort()` instead of hard-coding them.
    The e2e project's `globalSetup` (`test/e2e/sweep.ts`) also kills orphaned
    servers left over from earlier runs.

## Environment Variables

| Variable                   | Values                          | Default      | Description                                                                                                                                                      |
| -------------------------- | ------------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FROGBOT_DATABASE`         | `mongodb`, `postgres`, `sqlite` | `sqlite`     | Which DB adapter to use                                                                                                                                          |
| `FROGBOT_SEARCH_DRIVER`    | `postgres`, `vercel-postgres`   | `postgres`   | Driver for `test/search/postgres/`; `vercel-postgres` runs through a local WebSocket proxy                                                                       |
| `FROGBOT_TEST_TOOLS`       | directory path                  | unset        | Directory that resolves `ws` for the Vercel Postgres proxy                                                                                                       |
| `FROGBOT_TEST_PORT_OFFSET` | non-negative integer            | per checkout | Added to every fixed test port (`testPort` moves a port `fetch` blocks up by 20000); non-zero also suffixes Postgres and Mongo test databases with `_wt<offset>` |
| `SQLITE_URL`               | libSQL URL                      | per run      | SQLite database for int runs; unset (with no `DATABASE_URL`), each run uses `<os temp>/frogbot-int-db/<pid>/test.db` and deletes it at the end                   |

## Docker Profiles

| Profile    | Services                                               | Port(s)                 |
| ---------- | ------------------------------------------------------ | ----------------------- |
| `mongodb`  | MongoDB 8                                              | 27018                   |
| `postgres` | PostgreSQL (PostGIS + pgvector)                        | 5433                    |
| `storage`  | LocalStack (S3), Azurite, fake-gcs-server, Vercel Blob | 4566, 10000, 4443, 3100 |
| `redis`    | Redis 7                                                | 6379                    |
| `all`      | Everything above                                       | All                     |

## Convenience Scripts

```bash
pnpm test:int:mongo    # FROGBOT_DATABASE=mongodb
pnpm test:int:pg       # FROGBOT_DATABASE=postgres
pnpm test:int:sqlite   # FROGBOT_DATABASE=sqlite
pnpm docker:start      # Start every service the int suites use
pnpm docker:clean      # Tear down all containers + volumes
```

## Architecture

### Two-Layer Testing Strategy

- **Layer 1 (Unit)**: Export resolution specs for all 14 adapter packages + 4 drizzle subpaths. Catches broken re-exports on version bumps. No Docker, no services — pure import assertions.
- **Layer 2 (Integration)**: Real Docker emulators running contract suites. Tests exercise frogbot's API surface, not Payload internals directly.

### Database Adapter Swap

The `FROGBOT_DATABASE` env var controls which adapter is used at runtime. The mechanism:

1. `test/vitest.setup.ts` runs before any test imports
2. It reads `FROGBOT_DATABASE` and generates `test/databaseAdapter.js` (a codegen'd file, gitignored)
3. `test/__helpers/shared/buildTestConfig.ts` builds the SQLite adapter directly and dynamically imports the generated adapter for the other databases
4. Each test suite gets a unique DB name (derived from filename) for isolation

This mirrors Payload's adapter swap pattern from their test infrastructure.

### Storage Adapters

Storage adapters are wrapped in `@frogbotai/storage-*` packages and go in the root `storage` key, as in Payload. The execution flow:

1. `sanitize()` adds FrogBot's collections, then resolves each adapter, adding the collection marked `file: true` (if any) and `frogbot-chat-assets` (when chat is enabled) to the first adapter's `collections`
2. Payload's `buildConfig` runs the adapters after plugins, injecting `upload.handlers` and hooks

Test configs use `storage: [s3Storage(...)]`, same as a real app would.

### FrogBotInstance Facade

KV and email are exposed through `FrogBotInstance.kv` and `FrogBotInstance.email`:

- `kv` is wired directly from the Payload instance
- `email.sendEmail` sends through the email-capable piece configured in `email`
- Tests speak frogbot (`frogbot.kv.set(...)`) not Payload (`payload.kv.set(...)`)

All adapter types (`KVAdapter`, `SendEmailOptions`, etc.) are re-exported from the `frogbot` package so users never import from `'payload'` directly.

## Adding a new suite

### 1. Create the directory

```sh
mkdir test/my-feature
```

### 2. Create `shared.ts` — slugs and constants

```ts
export const thingsSlug = 'things';
export const usersSlug = 'users';
```

### 3. Create `config.ts` — use `buildTestConfig`

```ts
import type { CollectionConfig } from 'frogbot';

import { buildTestConfig, openAccess } from '../__helpers/shared/buildTestConfig.js';
import { thingsSlug, usersSlug } from './shared.js';

const Users: CollectionConfig = {
  slug: usersSlug,
  auth: true,
  access: openAccess,
  fields: [{ name: 'name', type: 'text' }],
};

const Things: CollectionConfig = {
  slug: thingsSlug,
  access: openAccess,
  fields: [{ name: 'title', type: 'text', required: true }],
};

export default buildTestConfig({ collections: [Users, Things] });
```

**`buildTestConfig`** injects:

- `secret: 'test-secret'`
- `db`: the adapter selected by `FROGBOT_DATABASE` (SQLite by default)
- `typescript: { autoGenerate: false }`

You only provide `collections` (and optionally `plugins`, `endpoints`, etc).

**`openAccess`** is an object matching Payload's pattern:

```ts
const openAccess = {
  create: () => true,
  delete: () => true,
  read: () => true,
  update: () => true,
};
```

### 4. Create `int.spec.ts`

Two patterns depending on whether you need a server:

#### Pattern A: Server boot (REST or local API tests)

```ts
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, it, expect } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed';
import { thingsSlug } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

describe('my-feature', () => {
  let booted: BootedFrogBot;

  beforeAll(async () => {
    booted = await bootFrogBot(dirname);
  });
  afterAll(async () => {
    await booted.shutdown();
  });
  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
  });

  it('creates via REST', async () => {
    const res = await booted.restClient.post(`/api/${thingsSlug}`, { title: 'Hi' });
    expect(res.status).toBe(201);
  });

  it('creates via local API', async () => {
    const doc = await booted.frogbot.create({
      collection: thingsSlug,
      data: { title: 'Hi' },
      overrideAccess: true,
    });
    expect(doc.title).toBe('Hi');
  });
});
```

#### Pattern B: No server boot (pure `buildConfig` logic)

```ts
import { describe, it, expect } from 'vitest';
import { mongooseAdapter } from '@frogbotai/db-mongodb';
import { buildConfig } from 'frogbot';
import type { FrogBotConfig } from 'frogbot';

describe('my-feature', () => {
  it('validates something', async () => {
    const config: FrogBotConfig = {
      secret: 'x',
      db: mongooseAdapter({ url: 'mongodb://localhost:27017/x' }),
      collections: [{ slug: 'users', auth: true, fields: [] }],
    };
    const sanitized = await buildConfig(config);
    expect(sanitized.collections).toBeDefined();
  });
});
```

### 5. Generate types

```sh
pnpm generate:types my-feature
```

This creates `frogbot-types.ts` in your suite directory. Commit it.

### 6. Key rules

- **`FrogBotInstance` methods**: `find`, `findByID`, `create`, `update`, `delete`, `count`.
  - `update` and `delete` are overloaded: pass `id` for single-doc, `where` for bulk.
  - There is no `updateByID` or `deleteByID` — use `update({ id, ... })`.
- **Auth in tests**: For suites testing auth flows, manually POST to
  `/api/<slug>/login` to get a JWT, then pass `Authorization: JWT <token>`
  in subsequent requests. See `test/auth/int.spec.ts`.
- **`overrideAccess: true`**: Use this on local API calls in non-auth suites
  to bypass access control. REST requests rely on `openAccess` in the config.
- **Scenarios**: `clearAndSeed(frogbot, 'empty')` truncates all collections.
  Add richer scenarios under `__helpers/shared/clearAndSeed/scenarios/`.

## `bootFrogBot` internals

`bootFrogBot(dirname)` does:

1. Reads `FROGBOT_DATABASE` to pick the suite's database
2. Dynamic-imports `<dirname>/config.ts` (must default-export a `buildTestConfig(...)` call)
3. Calls `bootPayload({ config })` via `frogbot/test` (thin wrapper around Payload's `getPayload`)
4. Wraps Payload in a `FrogBotInstance` (same surface as `req.frogbot`)
5. Creates a Hono server via `createServer(payload)`
6. Listens on an ephemeral port
7. Returns `{ frogbot, payload, restClient, baseUrl, shutdown }`

Callers **must** call `shutdown()` in `afterAll`.

The `payload` reference is exposed for adapter injection in tests (e.g., KV tests
wire `payload.kv` through the frogbot facade).

## Adding a scenario

Scenarios live under `__helpers/shared/clearAndSeed/scenarios/` and
compose atomic seeders from `seeders/`. The dispatcher
`clearAndSeed(frogbot, name)` truncates every slug on
`frogbot.collections` (registration order) then invokes the named scenario.

To add a scenario:

1. Add an atomic seeder under `seeders/` if needed
   (e.g. `seeders/projects.ts`). Use `frogbot.create(...)`.
2. Add `scenarios/myScenario.ts` exporting
   `async function myScenario(frogbot: FrogBotInstance)`.
3. Wire into `clearAndSeed/index.ts`: extend the `Scenario` union + map.

## Per-suite generated types

Every suite under `test/<suite>/` owns a committed `frogbot-types.ts` and
a `tsconfig.json`. Each suite's tsconfig includes only its own files so the
`declare module 'frogbot'` augmentation in `frogbot-types.ts` doesn't
conflict across suites.

**FrogBot has its own type generation** (`packages/frogbot/src/bin/generateTypes.ts`).
It does NOT use Payload's `generate:types`. It reads the sanitized config,
runs `configToJSONSchema` + `json-schema-to-typescript`, and emits a
FrogBot-branded file with `declare module 'frogbot' { export interface GeneratedTypes extends Config {} }`.

### Generating types

```sh
# All suites, plus every template (from repo root):
pnpm generate:types

# Single suite:
pnpm generate:types database
```

The script (`test/generateTypes.ts`) finds every suite with a `config.ts`,
sets `FROGBOT_CONFIG_PATH` and `FROGBOT_TS_OUTPUT_PATH`, and invokes
`frogbot generate:types` per suite. It always generates with SQLite and a
placeholder `FROGBOT_SECRET`, so the output doesn't depend on
`FROGBOT_DATABASE`, `test/databaseAdapter.js`, or a previous test run.
Requires the packages to be built first (`pnpm build`).

### When to regenerate

Run `pnpm generate:types` after:

- Editing a suite's `config.ts` (adding/removing collections or fields)
- Adding a new suite (create config first, then generate)

`pnpm check generated` reports every stale generated file, including the
suite types, and `pnpm check generated --write` regenerates them. Commit the
output. Browser and e2e fixture import maps are not committed.

## Known Quirks & Emulator Notes

### Vercel Blob Emulator

The first PUT to the vercel-blob emulator sometimes returns "Unknown error". Fixed by clearing all blobs in a `beforeAll` hook before each test run (using `@vercel/blob` SDK's `list()` + `del()`). This matches Payload's approach.

### R2 (Cloudflare)

No local emulator exists. Payload also only has type-compatibility tests for R2 (no integration tests). Our R2 suite is `it.todo` only. In theory R2 is S3-compatible and could use LocalStack, but the adapter uses wrangler bindings which require a Workers runtime.

### MongoDB Port

Uses port 27018 (not default 27017) to avoid conflicts with any local MongoDB instance you might have running.

### Postgres Image

Uses `ghcr.io/payloadcms/postgis-vector:latest` which bundles PostGIS + pgvector extensions. Same image Payload uses in their CI.

### Email Tests

Fully mocked — no real API calls. Resend tests mock `global.fetch`, Nodemailer tests mock `createTransport().sendMail`. No Docker needed.

## Where to add a test

| Kind                                  | Location                     | Pattern                        |
| ------------------------------------- | ---------------------------- | ------------------------------ |
| Unit (pure logic)                     | `test/unit/**`               | `*.spec.ts`                    |
| Unit (React components)               | `test/ui/**`                 | `*.spec.tsx`                   |
| Integration (boot frogbot, hit REST)  | `test/<feature>/int.spec.ts` | one suite dir per feature      |
| End-to-end (processes, CLI, packages) | `test/e2e/**`                | `*.e2e.spec.ts`, run by Vitest |
| Browser (Playwright)                  | `test/browser/**`            | `*.browser.spec.ts`            |

## Running

```sh
pnpm generate:types              # regenerate frogbot-types.ts for ALL suites
pnpm generate:types database     # regenerate for a single suite
pnpm test                        # unit + int
pnpm test:unit                   # test/unit/**/*.spec.ts
pnpm test:int                    # test/**/*int.spec.ts
pnpm test:int:mongo              # int with MongoDB adapter
pnpm test:int:pg                 # int with Postgres adapter
pnpm test:int:sqlite             # int with SQLite adapter
pnpm test:e2e                    # test/e2e/**/*.e2e.spec.ts
pnpm docker:clean                # tear down all containers + volumes
```

## Browser tests

`pnpm test:browser` runs the Playwright suite in `test/browser/` against production servers, like Payload's `test:e2e:prod`:

1. **Build.** The first web server, `[build]`, runs `next build` for each fixture the selected projects need, two at a time, then pushes the schema into an empty database (production servers don't push their own). A fixture whose files, workspace package builds, lockfile and build environment are unchanged prints `<fixture> up to date` and is skipped; otherwise it prints `built <fixture> in Ns`. The fixtures load package `dist` output, so run `pnpm build` after changing a package.
2. **Serve.** Each project gets its own `next start` server, port and SQLite database, reset from the schema database on every start. The Firefox and WebKit projects share their fixture's build.
3. **Run.** A setup project per server signs in once and saves `test/browser/.auth/<server>.json`. Projects run in parallel, four at a time; tests within a project run one at a time because they share its database.

```sh
pnpm test:browser                                                              # every project
pnpm test:browser --project question                                           # builds and starts only the question server
pnpm test:browser test/browser/breadcrumbs.browser.spec.ts --project question  # one spec in one project
pnpm test:browser --workers 2                                                  # fewer projects at once
FROGBOT_BROWSER_DEV=1 pnpm test:browser --project blank                        # next dev, one project at a time
```

Pass `--project` to narrow a run: a spec path alone still builds and starts every server. `FROGBOT_BROWSER_DEV=1` is for debugging: it runs `next dev`, one project at a time, and the Firefox and WebKit projects reuse their Chromium project's server. `next dev` clears the fixture's production build, so the next normal run rebuilds it. Production builds minify CSS and prefetch links, so assert computed values rather than source text.

In CI, `test/browser/shardByDuration.ts` splits a project over machines by the seconds each file takes in `test/browser/durations.json`, and splits a file longer than an even share into its tests. A file that isn't listed counts as average. When one machine of a project runs much longer than the others, record the times again from a few green `browser` runs:

```sh
node scripts/browser-durations.mjs <run id> <run id> <run id>
```

## Live tests (real credentials)

Live tests call real providers and services with your own keys. They run locally, and in the `live` workflow when you start it (below). `pnpm bump` starts Docker Desktop if needed, starts the Docker services (`pnpm docker:start`) and runs every project except unit and UI, which CI runs on every PR, with live suites on and at most 4 workers (`RUN_E2E=1 pnpm vitest run --project int --project e2e ... --maxWorkers=4`), then the Postgres and MongoDB adapter suites (`pnpm test:int:pg` and `pnpm test:int:mongo` with `test/database`, `test/search/*` and `test/kv/mongo-native.int.spec.ts`). Before the services it runs the UI packaging checks (`scripts/test-ui-package.mjs`, `scripts/test-ui-next.mjs`). `pnpm release` only builds and publishes.

1. Copy `.env.live.example` to `.env.live.local` and fill in keys. Put credential files (GitHub app key, Vertex service account) in `.live-credentials/`. Both locations are gitignored.
2. Run `node test/live/doctor.ts` to check every key with one cheap read-only call.
3. Run `pnpm test:live`. Narrow a run with `E2E_PROVIDERS=openai,anthropic` or `E2E_ROUTES=cache,chat`, and override models with `E2E_MODEL_<LABEL>_<ROUTE>` (for example `E2E_MODEL_OPENAI_TEXT=gpt-5.5`).

A suite whose keys are missing is skipped with the missing names in its title. With `E2E_REQUIRE_KEYS=1` it registers one failing test named `missing <keys>` instead, so a missing key can't pass for a green run; `pnpm bump` and the workflow set it. `E2E_PROVIDERS` still decides which entries are selected.

Each provider runs one text model: its newest fast-tier model. When a provider ships a new generation, update that one entry in `test/gateway/live/matrix.ts`. Provider suites run concurrently, so a full gateway pass takes about a minute.

### Features come from the catalog

An entry's `text` names only the model. The scenarios it runs come from that model's `DEFAULT_MODEL_CATALOG` entry (`<provider>/<model>`):

| Feature                  | Catalog source                                  |
| ------------------------ | ----------------------------------------------- |
| `tools`                  | `capabilities.toolCalling`                      |
| `json`                   | `capabilities.structuredOutput`                 |
| `reasoning`              | `capabilities.reasoning`                        |
| `thinking`               | `capabilities.reasoning`, and a Claude model id |
| `cache`                  | `capabilities.promptCaching`                    |
| `vision`, `pdf`, `audio` | `modalities.input` has `image`, `pdf`, `audio`  |

- `skip: { <feature>: '<reason>' }` turns a feature off; the reason shows in the skipped suite's title (`PDFs (skipped: <reason>)`). Use it for a provider bug with an issue link, never to hide a gateway bug.
- A model missing from the catalog fails the run. A provider with no catalog models at all (deepseek, azure) sets `uncataloged: '<reason>'` and hand-lists `features`; `test/unit/gateway/liveCoverage.spec.ts` refuses a hand list for a provider the catalog has.
- `LIVE_EXCLUDED` in `matrix.ts` names each chat provider with catalog models but no entry, and why. The coverage spec runs in CI with no keys and fails when a provider is neither in `LIVE_MATRIX` nor in `LIVE_EXCLUDED`, or when a matrix key isn't passed to `.github/workflows/live.yml`.
- `reasoningModels: ['<model>']` adds models that run only the reasoning and thinking scenarios, for a provider whose generations take different reasoning formats (Claude's adaptive effort versus a manual budget).

### Reasoning scenarios

`test/gateway/live/reasoning.ts` checks that reasoning happened, not just the answer:

- Every value of the model's catalog `effort` option (or the gateway's `low, medium, high` for a budget-only model) on chat (`reasoning_effort`) and responses (`reasoning.effort`): 200 and the right answer.
- At the highest effort, a multi-step question must come back with reasoning: chat `reasoning_content`, `reasoning_details` or `completion_tokens_details.reasoning_tokens`; responses a `reasoning` item or `output_tokens_details.reasoning_tokens`.
- Claude models with an `effort` option, on `/v1/messages`: adaptive thinking with `output_config.effort` at the highest value returns a `thinking` block.

`E2E_SWEEP=1` runs only these scenarios, for every catalog model with reasoning options on the selected providers (openrouter and vercel left out; on Bedrock only `us.` and unprefixed ids). Run it after `pnpm sync:catalog`, for example `RUN_E2E=1 E2E_SWEEP=1 E2E_PROVIDERS=bedrock pnpm vitest run --project gateway-e2e`.

### Gate workflow

`.github/workflows/gate.yml` runs what `pnpm bump` builds and tests, split over about 50 machines by `scripts/gate.mjs`. It runs nightly on `main`, on a PR labeled `gate`, and when you start it from the Actions tab. It has no provider keys: `gateway-e2e`, `gateway-zen` and `live` don't run, and a suite that misses a key skips. It is not a required check.

### Live workflow

`.github/workflows/live.yml` runs `RUN_E2E=1 E2E_REQUIRE_KEYS=1 pnpm vitest run --project gateway-e2e` only when you start it from the Actions tab (`workflow_dispatch`). When `LIVE_PROVIDERS` includes `bedrock`, it then runs `test/live/modelSwitch.live.spec.ts`. It never runs on a schedule or a PR, because live calls cost money. Its `sweep` input runs only the reasoning scenarios. It is not a required check.

To turn it on, add in the repository's Actions settings:

- The variable `LIVE_PROVIDERS`: the matrix labels to run, comma-separated (for example `openai,anthropic,bedrock,google`). The job doesn't run while it is unset.
- A secret for each key those entries list in `matrix.ts`, named the same (`OPENAI_API_KEY`, `AWS_BEARER_TOKEN_BEDROCK`, ...). `GOOGLE_APPLICATION_CREDENTIALS` holds the Vertex service account JSON itself; the workflow writes it to a file.

| File                                      | Covers                                                                                                                             |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `test/gateway/live/matrix.ts`             | Which providers and models run, their catalog-derived features, `LIVE_EXCLUDED`, and the sweep set                                 |
| `test/gateway/live/matrix.e2e.spec.ts`    | Each provider's text model on all three wires, streamed and not, plus prompt caching; embeddings, rerank, audio, images            |
| `test/gateway/live/scenarios.e2e.spec.ts` | Tools, images, PDFs, audio input, structured output, reasoning, thinking, multi-turn, errors, overflow                             |
| `test/gateway/live/sweep.e2e.spec.ts`     | `E2E_SWEEP=1`: the reasoning scenarios on every catalog reasoning model                                                            |
| `test/live/rag.live.spec.ts`              | RAG: real embeddings, tenant-filtered hybrid search, model answers from the hit; local and hosted databases                        |
| `test/live/modelSwitch.live.spec.ts`      | One Claude thinking turn on Bedrock, then a reply from GPT, gpt-oss, Grok, Kimi, GLM, DeepSeek, Nova and Gemini, then Claude again |
| `test/live/fixtures/`                     | Receipt photo, shapes image, two-page PDF, spoken WAV; facts they contain live in `FIXTURE_FACTS`                                  |

The RAG suite needs the docker `postgres` and `mongodb-search` profiles running (`docker compose -f test/docker-compose.yml --profile postgres --profile mongodb-search up -d`). Set `NEON_DATABASE_URL` (a throwaway Neon branch) and `ATLAS_URI` (an M0 cluster is enough) to also smoke-test the hosted services; each run creates and drops its own schema or database, so it never touches existing data.

Assertions check meaning (the receipt total, the code on page 2 of the PDF), not just response shape. When a live test fails, first decide whether it is a real failure users would hit before changing code or the test.

## Payload Reference

This test infrastructure is modeled after Payload's (v3.85.1). Key differences:

- Payload tests against their own API directly; we test through the `FrogBotInstance` facade
- Payload uses a monorepo with per-package test configs; we use a centralized `test/` directory
- Payload has MongoDB replica set + Atlas search tests; we skip those (not needed for v0)
- Our storage adapters are wrapped so FrogBot's upload collections join the first one

## First-run caveats

- **Docker images** download on first `docker compose up` (~1-2 GB total for all profiles).
- **Playwright Chromium** downloads ~150 MB; cached at
  `~/Library/Caches/ms-playwright/` (macOS).
  First run: `pnpm exec playwright install chromium firefox webkit` (the browser projects use all three)
