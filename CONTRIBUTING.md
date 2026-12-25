# Contributing to FrogBot

FrogBot is a pnpm monorepo that wraps Payload 3 with an AI-native layer (agents, tools, chat, pieces, connections, jobs, a gateway) and ships it under FrogBot names. This guide is for everyone who changes it. Agents also follow [CLAUDE.md](CLAUDE.md); work in `packages/ui` also follows [UI conventions](packages/ui/CONTRIBUTING.md).

## Setup

- Use the `pnpm` version and Node range in [package.json](package.json), and run every command from the repo root.
- `pnpm install` installs dependencies and the [git hooks](#commits). A new worktree runs its hooks only after its own `pnpm install`.
- `pnpm build` builds every package. It skips packages whose sources, config, lockfile and dependency types are unchanged; `pnpm -r clean` forces a full rebuild when you suspect a stale build.
- Examples run against the local packages with `pnpm --filter <example-name> dev`.
- Docker services are needed only for database integration and storage adapter tests. First browser run: `pnpm exec playwright install chromium firefox webkit`.

## Local layout

`~/code/frogbot/` holds only checkouts named after their `frogbotai/<repo>`. Ticket worktrees live outside it.

```
~/code/frogbot/
  frogbot/    (frogbot/.idea -> ../process)
  sidekick/
  platform/
  process/
~/code/frogbot-worktrees/
  <repo>-ticket<n>/
```

One-time migration on a machine that has the old layout (`frogbot-platform`, `*-ticket<n>` beside the repos):

```
cd ~/code/frogbot
mv frogbot-platform platform
mkdir -p ../frogbot-worktrees
for r in frogbot sidekick platform; do git -C $r worktree list; done   # note each *-ticket<n>
git -C <repo> worktree move ~/code/frogbot/<repo>-ticket<n> ~/code/frogbot-worktrees/<repo>-ticket<n>   # per open worktree
for r in frogbot sidekick platform; do git -C $r worktree prune; done
```

## Repository map

| Path                                                                                     | Contents                                                                                                                                                                                                 |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/frogbot`                                                                       | Core: `buildConfig`, the `FrogBot` class, `getFrogBot`, the CLI (`bin/`), typegen and every domain. The public boundary is `src/index.ts` plus `src/exports/*` (`frogbot/agents`, `frogbot/tools`, ...). |
| `packages/next`, `packages/ui`                                                           | Next.js integration (`withFrogBot`, admin routes, import map) and the UI and chat component library.                                                                                                     |
| `packages/db-*`, `packages/storage-*`, `packages/kv-redis`, `packages/transformer-sharp` | Thin wrappers over the Payload adapters, published as `@frogbotai/*`.                                                                                                                                    |
| `packages/plugins/plugin-*`                                                              | First-party plugins (api-keys, roles, mcp, audit-log, stripe, ...).                                                                                                                                      |
| `packages/pieces/piece-*`                                                                | Integration pieces (actions, triggers, OAuth recipes); [`packages/pieces/PORTING.md`](packages/pieces/PORTING.md) is the porting kit.                                                                    |
| `packages/gateway`, `packages/sdk`                                                       | The embeddable AI gateway and the client SDK.                                                                                                                                                            |
| `packages/create-frogbot-app`                                                            | The scaffolder; packs `templates/` into its `dist/` at build time.                                                                                                                                       |
| `templates/`, `examples/`                                                                | Starters the CLI installs (`blank`, `agency`, `asana`, `crm`, `gateway`), and reference apps that are not installable.                                                                                   |
| `docs/`                                                                                  | The Mintlify site (`docs.json`).                                                                                                                                                                         |
| `test/`                                                                                  | Every test and fixture, one folder per area, plus `test/unit/`, `test/e2e/`, `test/browser/` and the shared harness in `test/__helpers/`. See [test/README.md](test/README.md).                          |
| `scripts/`                                                                               | Repo tooling: `check.mjs` runs every `check-*.mjs`, `ticket.mjs` is `pnpm ticket`, `prerelease.mjs` is the `pnpm bump` release gate (CI: `gate.mjs`), `release-changelog.mjs` writes the release notes.  |
| `.github/feature-process/`                                                               | How tickets go from issue to commit. `.idea/` holds local ticket documents and is never committed.                                                                                                       |

Before reading code:

- `packages/frogbot/src/config/sanitize.ts` turns a `FrogBotConfig` into a Payload config. FrogBot-only keys (`agents`, `ai`, `connections`, `tools`, ...) are consumed there and never reach Payload. `rewriteComponentPaths.ts` renames component paths of Payload's own packages (`@payloadcms/ui`, `richtext-lexical`, `storage-*`) to `@frogbotai/*` in the generated import map. A plugin that wraps a Payload plugin renames its paths with `renamePluginComponents` from `frogbot/internal`.
- `FrogBotRequest` replaces `req.payload` with `req.frogbot`; user code never sees `payload`.
- The internal layout mirrors Payload core where a concept matches (see [Project structure](#project-structure)).

## Design principles

FrogBot is in beta. The goal is the best, most consistent developer experience across all of FrogBot, not the smallest diff. These principles decide between designs that all work.

- **Core is an execution engine.** `packages/frogbot` runs things (operations, agents, tools, hooks, jobs, collections, auth, config) and exposes the seams features build on. It does not contain features. A change belongs in core only when it improves execution for every app, whatever plugins it uses: a new hook argument, a missing seam, a bug in a lifecycle. Budgets, spend counters, per-key or per-user policy, exports for one plugin's data, and fields or jobs injected into an app's schema are features: they go in a plugin. Before changing core for a feature, show in the plan that existing hooks, collection hooks and public exports can't do it. If they can't, add the smallest generic seam, the same for every plugin, and put the feature itself in the plugin. Core never names a plugin, a plugin's collection slug, endpoint or user property. Decide with [Core or plugin](#core-or-plugin).
- **Payload first, with restraint.** FrogBot users build on Payload's model, so a familiar shape beats a clever one. Before designing an API, lifecycle or runtime flow, find Payload's closest equivalent in [`~/code/payload`](#reference-repos) and follow it unless there is a concrete reason not to; record the reason in the plan. Match Payload; don't exceed it. Agent-harness work (chat turns, agents, tools, sessions, streaming and their SQLite storage) follows OpenCode v2 in `~/code/opencode-v2` the same way. Examples: definitions are config; a hook returns the value core saves (`beforeChange`) instead of keeping its own state; side effects run in `afterChange` on the document that owns the data, so every write path triggers them; a job saves each task's output so a retry skips finished work.
- **Config first, not UI first.** An app's shape lives in config and code, written by the developer or their AI agent: collections and fields, statuses and pipelines, roles, and automations. Automations are code on hooks and durable jobs, with custom views where people need to see or steer them; FrogBot doesn't build admin UI for designing schemas, workflows or rules. What users create while using the app, such as a project, a sprint or a saved view, stays records. Any exception is an explicit owner decision.
- **No legacy.** No shims, flags, fallbacks, parallel old and new paths, data migrations, migration guides or upgrade notes. Each one is a second way to do the same thing, and the inconsistency outlives the beta. Delete dead code and buggy compatibility paths instead of keeping them "just in case". Don't ask whether to keep the old behavior.
- **Breaking changes are fine.** When a better API, schema or extension point needs one, make it and update every caller, piece, plugin, test and doc in the same commit. Mark it with `!` in the subject and a `BREAKING CHANGE:` footer.
- **One pattern per concept.** Extension points that do the same kind of job (piece hooks, plugin options, adapters, channel renderers) share naming, argument shapes, return shapes and lifecycle. When one integration needs a seam core lacks, change the core seam for every implementation instead of working around it in one package.
- **Plugins hand over their collections.** A plugin that adds a collection lets the app change all of it with Payload's override shape, `overrides: { fields?: ({ defaultFields }) => Field[] } & Partial<Omit<CollectionConfig, 'fields'>>` (`~/code/payload/packages/plugin-redirects/src/types.ts:8`), with a `<name>Overrides` key per collection when there are several. The override is spread over the defaults, with `access` and `admin` merged one level deep. It replaces one-off options such as `collectionSlug`, `access` or `fields`. A plugin may throw at config time when an override removes a field the plugin itself writes.
- **Generic where the variation is real.** Put shared behavior in core behind a typed, documented extension point once two implementations need it, and keep platform specifics in their own package. Handle the cases the feature needs: no unused options, abstractions or extension points for needs nobody has yet. Check that a library is installed before using it.

### API shape

These rules come from how the owner has settled past API questions. Each one is the short form of a [design case](.github/feature-process/design-cases.md), which says what was proposed, why it was turned down and what was chosen: read the cases, because the reasons decide the next question better than the rules do. Settle the next one the same way, and name the rule you used in the spec or the PR. A question one of these rules answers is not a question for the owner.

| Rule                                           | What it means                                                                                                                                                                                                            | How it was decided before                                                                                                                                                                |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **One job, one place.**                        | Before adding an option, hook or prop, find what already does that job. If something does, use it or extend it. Never add a second way to do the same thing.                                                             | A tool already has `approval`, so hooks don't also return allow, ask or deny. Asking a person lives only on the tool.                                                                    |
| **Same level as the precedent.**               | An agent is like a collection, and a tool is like a field. Put a new option at the level where Payload puts the same kind of thing. Nothing new goes at the root of the config.                                          | Tool and turn hooks live on `agents[].hooks`. The root `hooks` keeps only `afterError`. A plugin adds a hook to every agent by mapping over the agents, as plugins map over collections. |
| **A hook returns one thing.**                  | A hook gets a value and returns the new value, or nothing to keep it. It throws to reject. It doesn't mutate its arguments. If its return type needs a decision plus data, it's doing two jobs: split it or cut one.     | `beforeToolCall` returns the tool's input and throws to block the call. `afterToolCall` returns the result. There is no separate hook for rewriting input.                               |
| **Yes or no stays yes or no.**                 | `access` answers "may they have it" with true or false. A different question gets its own option, not a third return value on `access`.                                                                                  | `access` decides whether an agent or user gets a tool. `approval` decides whether a person confirms a call.                                                                              |
| **Once means once.**                           | A lifecycle hook fires one time per thing it names. Define the thing by what is saved, not by how many requests carried it.                                                                                              | A turn is one person's message through to the finished reply. A request that resumes it after an approval or a tool result is the same turn, so `beforeTurn` doesn't run again.          |
| **Leave it out until an app needs it.**        | When a piece has no app asking for it, don't build it, even when the precedent has one. It can be added later without breaking anyone; removing it can't.                                                                | Tool-level hooks, per-step hooks and a built-in plan mode were left out. A tool has `execute`, and an agent hook can check the tool's slug.                                              |
| **Core passes it along.**                      | When apps will want different behavior, core stores and passes a plain value and never reads it. The behavior goes in a plugin or the app.                                                                               | A chat's `mode` is a free-form string that reaches tools and hooks. Core has no plan, build or auto mode.                                                                                |
| **Use what the precedent has.**                | When Payload (or OpenCode v2 for agent-harness work) already has the feature, use it as is. Don't wrap it, and delete FrogBot's version once the precedent ships one.                                                    | Lookups are Payload's virtual path fields, authorship is Payload's `createdBy`, and run history is the jobs collection, not a new plugin.                                                |
| **Building blocks, not bundles.**              | Ship pieces that work alone and combine with the precedent's own tools. Split two features when one is useful without the other. Plugins find each other; they never require each other.                                 | `commentsField()` and `activityField()` are separate fields, alone or as tabs. The AI policy plugin works with or without the API keys plugin.                                           |
| **Access is the app's.**                       | Core and plugins ship no business rules. Where something is shared, take `access` functions (read and write, the owner always allowed) and refuse until the app sets them. Rules for one kind of app go in its template. | Shared memory and agent workspaces take the app's access functions. The gateway template keeps its own API key guardrails.                                                               |
| **On by default, one boolean to turn it off.** | A feature ships on with a sensible default and a boolean to turn it off. Never pick a vendor or a cost for the developer.                                                                                                | The "Made with FrogBot" badge is on, and `badge: false` turns it off. No AI provider is chosen by default.                                                                               |
| **Trust the developer.**                       | Guardrails protect end users and agents, not developers from steps they own. Agents never change safety settings or money.                                                                                               | The seed button works in production. An agent may change only harmless settings, never its permission mode.                                                                              |
| **Best design, no shims.**                     | FrogBot has no users to break: make the proper design, break the old one and mark the commit `!`. No aliases, deprecation paths or migration guides.                                                                     | The Bedrock provider config became a union of credential modes.                                                                                                                          |

When two rules disagree, the earlier row wins. A rule or ruling in the owner's own words outranks one that was taken by default (a recommended option nobody answered, or a choice an agent made), and the newest of his own words wins. A default settles nothing for a later design. When none of them answers the question and the options change what a developer writes, that is a [decision card](.github/feature-process/step2_spec.md#decision-card). After the owner answers in his own words, add the case to [design cases](.github/feature-process/design-cases.md), and the rule here if it will apply again.

### Core or plugin

A design is better when it scores well on all four of these:

1. **Time to a working app.** A new app gets sensible behavior on day one.
2. **Room to change it.** An app can replace the behavior without forking FrogBot.
3. **Safe upgrades.** Upgrading FrogBot never changes an app's schema or behavior unless the app's config asks for it.
4. **One way.** Each concept has one extension point, not a built-in version plus a plugin version.

Answer these in order. The first "yes" decides.

| Question                                                                                                                                                                                                                                             | If yes                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Is it part of the runtime that every app's requests pass through: auth, the gateway, AI operations, agents, the job runner, usage metering, querying an app's own data (find, lexical and vector search), the hooks and access functions themselves? | Core                                                                                            |
| Does it name a plugin, or a plugin's slug, endpoint or user property?                                                                                                                                                                                | Plugin                                                                                          |
| Can existing hooks, collection hooks, access functions or public exports already do it?                                                                                                                                                              | Plugin, with no core change                                                                     |
| Does it add fields, collections or scheduled jobs to an app's schema for a feature?                                                                                                                                                                  | Plugin. The app opts in by listing it                                                           |
| Would some apps reasonably want a different policy or business rule (another budget model, credits, per-team limits)? A different backend for a core capability is an adapter, not a plugin.                                                         | Plugin, even when most apps use it                                                              |
| Does a plugin need something no hook or export gives it?                                                                                                                                                                                             | Core gets the smallest generic seam, the same for every plugin. The feature stays in the plugin |
| None of the above                                                                                                                                                                                                                                    | Plugin                                                                                          |

Being on by default is not the same as being in core. When most new apps want a plugin, enable it in `templates/blank` and in the examples that use the feature. Don't move it into core.

Keep related behavior in one plugin. For example, model access and budgets are one policy plugin, not two.

Example: AI policy (model allowlists, monthly budgets, spend counters) goes in a plugin enabled by the template. Core keeps the gateway, usage metering and model-aware `ai.access`. A SaaS app can swap the policy plugin for a credits plugin on the same seam.

## Commands

| Task                                | Command                                                                                                                                                                                         |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Build every package                 | `pnpm build`; `pnpm build:templates` builds the templates only (`TEMPLATE=crm pnpm build:templates` for one)                                                                                    |
| Static checks                       | `pnpm check` (format, lint, stale-package build, fixture import maps, changed-workspace typecheck, every `scripts/check-*.mjs`; never tests or servers); `--full` checks everything             |
| One check                           | `pnpm check <name>`, where name is a `scripts/check-<name>.mjs` file (see [Checks](#checks))                                                                                                    |
| Format and lint                     | `pnpm prettier`, `pnpm lint` (report only); `pnpm prettier:write`, `pnpm lint:fix`; after fixing a baselined violation, `pnpm lint --prune-suppressions`                                        |
| Typecheck                           | `pnpm --filter <workspace> typecheck` (`frogbot` also takes area names: `pnpm --filter frogbot typecheck jobs`); `pnpm typecheck` builds and checks every workspace                             |
| Tests                               | `pnpm test` (every project), `pnpm test:unit`, `pnpm test:ui`, `pnpm test:int`, `pnpm test:gateway`, `pnpm test:e2e`, `pnpm test:browser --project <name>`; pass files to narrow                |
| Integration tests on one database   | `pnpm test:int:sqlite`, `pnpm test:int:pg`, `pnpm test:int:mongo` (`pnpm test:int:pg test/database`)                                                                                            |
| Docker services                     | `pnpm docker:start` (Postgres, Redis, MongoDB, MongoDB search, storage emulators), `pnpm docker:clean` (removes containers and volumes)                                                         |
| Live tests with real credentials    | `pnpm test:live` (see [Live tests](test/README.md#live-tests-real-credentials))                                                                                                                 |
| Regenerate a test suite's types     | `pnpm generate:types <suite>` (needs built packages)                                                                                                                                            |
| Sync the AI model catalog and types | `pnpm sync:catalog`                                                                                                                                                                             |
| Upstream changes to vendored code   | `pnpm vendored [--to <ref>] [--fetch]`                                                                                                                                                          |
| Tickets                             | `pnpm ticket new <slug>`, `new --issue <repo>#<n>`, `new <n>`, `status [--batch <n>]`, `decisions`, `found`, `stats`, `land <n>` (see [the feature process](.github/feature-process/README.md)) |
| Release                             | `pnpm bump <major\|minor\|patch>` (`--from <step>` resumes), `pnpm release` (owner only; publishes, tags, posts the GitHub release; `--resume` resumes), `pnpm release:status`                  |

`prepare` and `lint-staged` are git-hook plumbing and have no row. Packages have only `build`, `clean` and `typecheck`.

### Checks

`pnpm check` runs these; each also runs alone as `pnpm check <name>`. Checks marked `// check: heavy` (`test-types`, `typed-lint`) need several GB each, so it runs them one at a time after the rest.

| Name                 | Fails when                                                                                                                                                                                                            |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `branding`           | templates, examples, docs, skills or READMEs mention Payload                                                                                                                                                          |
| `core-boundaries`    | `packages/frogbot/src` names a plugin (`@frogbotai/plugin-`, `plugin-<name>` for each `packages/plugins/` folder, `apiKeyId`, `api-keys/`, `frogbotCapture`, `_roles`) beyond `scripts/core-boundaries-baseline.json` |
| `errors`             | a `defineErrors` code has no title or hint, a plugin code lacks its plugin's prefix, two catalogs define one code, a code is never raised, or `docs/errors.mdx` is stale (`--write` regenerates it)                   |
| `docs-fences`        | a docs code block has no language, or marks a shell command as plain text                                                                                                                                             |
| `docs-links`         | a docs link or local asset is broken, a docs page is not listed exactly once in `docs.json`, or a link or anchor in `CONTRIBUTING.md` or `CLAUDE.md` is broken                                                        |
| `docs-references`    | a docs or skill example imports a name `frogbot` or `@frogbotai/*` does not export                                                                                                                                    |
| `option-tables`      | a docs option table does not list exactly its type's properties, or a `\| Option \|` table is missing from `docs/option-tables.json`                                                                                  |
| `tests`              | a spec sits in `packages/**/src` or in no project, an int suite skips `clearAndSeed`, or scratch files go outside `os.tmpdir()`/`test/.tmp/`                                                                          |
| `packages`           | a workspace folder has no tracked `package.json`                                                                                                                                                                      |
| `scripts`            | a root script has no row in the command table above (or the reverse), or a package has scripts beyond the three                                                                                                       |
| `ui-architecture`    | `packages/ui` uses forbidden imports, globals or strings                                                                                                                                                              |
| `package-boundaries` | `@frogbotai/ui` uses Payload outside `src/admin` or Next, its manifest installs either, another package imports `@payloadcms/ui`, or code outside the Payload layer converts a request or config or reads `.payload`  |
| `generated`          | a tracked `importMap.js`, `frogbot-types.ts` or `piece-types.ts` is stale (`--full` only; `--write` rewrites them)                                                                                                    |
| `test-types`         | `test/` or a template has a type error beyond `test/typecheck-baseline.json`, or fewer than it lists (`--full` and CI's `test-types` job only; `--write` lowers it)                                                   |
| `typed-lint`         | a changed `.ts` or `.tsx` file breaks a type-aware rule in `.oxlintrc.json` (run on oxlint), or one of its `"warn"` overrides no longer warns (`--all` lints every file, as CI's `types` job does)                    |
| `dist-imports`       | a built relative import or entry point does not match a file name exactly, including case                                                                                                                             |
| `single-frogbot`     | a package lists `frogbot` as a regular dependency, or `frogbot` has framework peers                                                                                                                                   |
| `peer-variants`      | a dependency of several workspace folders installs as two peer variants of one version in `pnpm-lock.yaml`                                                                                                            |
| `ticket-docs`        | a ticket folder disagrees with the templates or `.idea/_process/decisions.md` (main checkout only)                                                                                                                    |

`package-boundaries` treats `frogbot`, `ui/src/admin`, `next`, `db-*`, `storage-*` and `graphql` as the Payload layer (DR-192). Every other package, `richtext-lexical` and the plugins included, and every template and example, in `.ts`, `.tsx`, `.js`, `.jsx`, `.mjs` and `.cjs`, may not use a request or config converter from `frogbot/internal` (`toPayloadRequest`, `attachRegisteredFrogBot`, `toPayload*`, `fromPayload*`, `wrapPayloadPlugin`, ...) or read `.payload` from a request or props. `KNOWN_GAPS` in `scripts/check-package-boundaries.mjs` counts the uses each file may keep until `frogbot` has a public piece for them.

## Code style

- Crisp, simple code. Lint caps package source at 500 lines (`max-lines`).
- No comments except JSDoc on exports, tool directives and `// Workaround: <upstream URL>, remove when <condition>`; `frogbot/no-comments` enforces it, and `pnpm lint:fix` removes the rest.
- Name consistently and briefly: `createTextDoc`/`updateTextDoc`, not `saveTextDocumentToDatabase`. Prefix types with their context (`ArtifactCreateProps`) and match them to their function (`dbCreate` → `ArtifactDBCreateProps`).
- Name a private component that continues past a provider or readiness guard `*Inner` (`ChatInner`).
- Brand casing: `frogbot` when the brand leads a camelCase identifier, `FrogBot` everywhere else in identifiers and file names (`frogbotFavicon`, `FrogBotConfig`, `getFrogBot`, `bootFrogBot.ts`). Lint rejects `frogBot` and `Frogbot` in identifiers and strings (`@typescript-eslint/naming-convention`, `no-restricted-syntax` in `eslint.config.js`). Package names, paths, CLI commands, slugs, environment variables and wire values stay lowercase (`FROGBOT_*` for constants).
- Use the `FrogBot*` prefix only for a type that wraps a `Payload*` type (`FrogBotConfig` wraps `PayloadConfig`). New domain types get no prefix (`CollectionConfig`, `Field`); on a name clash, import the Payload type under a `Payload*` alias.

### Blank lines

Favor breathing room over fewer lines; when a blank line is debatable, add it. Concise code means less logic, not compressed spacing. ESLint adds the mechanical ones (before a `return`, around loops, multiline statements, blocks, top-level declarations and `expect` groups); these need judgement:

- One blank line between logical steps, even within one phase: preparing input, validating, building a query, mutating, side effects and returning read as separate paragraphs.
- Short declarations stay grouped only when they prepare the same operation.
- Separate a condition's setup from its `if`, a guard from the work after it, and independent conditionals from each other. Separate calculations from mutations, and a base query from its optional modifiers.
- Never two blank lines in a row, and none directly inside a block, between every object property or inside one expression.

```ts
const manyTables = new Set(
  joins.filter((join) => join.isOneToMany).map((join) => getTableName(join.table)),
);

const groups: SQL[] = [sql`${table.id}`];
const selections: Record<string, SQL | SQL.Aliased> = { id: sql`${table.id}`.as('id') };

orderBy.forEach(({ column, order }, index) => {
  const many = manyTables.has(getTableName(column.table));

  if (!many) groups.push(sql`${column}`);

  const value = many ? (order === asc ? min(column) : max(column)) : column;

  selections[`order_${index}`] = sql`${value}`.as(`order_${index}`);
});

const joined = getJoinedJobQuery({ query, dialect, selections, groups });
```

## Domain rules

- **Type generation.** FrogBot is the only type generator (`frogbot generate:types` → `frogbot-types.ts`), and its output already includes Payload's shapes. Payload's boot-time `typescript.autoGenerate` is always force-disabled in `config/sanitize.ts`; never ask users to turn it off. The user-facing `typescript.autoGenerate` controls FrogBot's generation in `FrogBot.init()`.
- **Keep `req.frogbot` structural.** `FrogBot` and every class reachable from its public API (`Connections`, `ConnectionStore`, `TriggerSubscriptions`, piece instances) have no `private`, `protected`, `#private` or symbol-keyed members, or two installed copies of `frogbot` stop being compatible. Keep internal state in a module-level `WeakMap`; `pnpm --filter frogbot typecheck duplicate` enforces this.
- **The gateway template has one migration.** After a change to core's schema or the template's model lists, delete `templates/gateway/src/migrations/` and run `pnpm --filter gateway migrate:create initial` against an empty Postgres (packages built, `pnpm docker:start` up). Never add a second one: a new app starts from today's schema.
- **Errors are thrown, coded and documented.** Raise every failure as a `FrogBotError` from `frogbotError` or a plugin's `defineErrors` factory, never `Response.json({ error })` (lint rejects it in package source); the root `afterError` hook sends it as a Problem. A plugin's codes start with its short name, and `pnpm check errors` keeps `docs/errors.mdx` in step with the catalogs.
- **User-facing copy says FrogBot.** Docs, templates, examples, READMEs and scaffolded files describe everything as FrogBot behavior (`pnpm check branding`). A config object, option set or props type documented in `docs/` gets one table of every field its type accepts, on one page that others link to (`pnpm check option-tables`).

### CLI

- **A small core.** A new top-level `frogbot` command or `frogbot dojo` verb needs a daily-use reason: something people or agents run every day, such as `deploy`, `logs` or `status`. Admin-only Dojo actions (handovers, Trash, project sharing, key rotation, leaving a workspace, templates) belong in MCP and the API, not new CLI verbs. Matching an MCP tool is not a reason.
- **Agents first.** Every command that finishes takes `--json` and prints exactly one value on stdout, failures included (`bin/json.ts`); it uses the exit codes `0` success, `1` failure, `2` usage, `3` sign-in, `4` payment; its errors name the next CLI step, never a web page or "ask the person"; and anything it would ask takes `--yes`, so it never waits without a terminal.
- **Listed in help.** A built-in gets a group, summary and usage in `bin/help.ts`; a plugin command sets `summary`, `usage` and `group` on its handler.

### UI

- **FrogBot's UI is the spec.** Before building an admin or UI surface, find the closest FrogBot surface and follow its components, tokens and interactions. Firmware (`~/code/firmware`), FrogBot's previous iteration, shows how a feature used to behave; it is not a design to port.
- **Color tokens.** `packages/ui/src/theme.css` is FrogBot's theme, in two layers like the Figma design system: ramps (`--green-400`) and shadcn-named roles (`--primary`, `--muted-foreground`), plus Tailwind-named type, spacing and radius. Users retint by setting roles or ramps. Below them, theme.css points every Payload 4 token at one role, so styles read Payload's semantic tokens (`--color-bg*`, `--color-text*`, `--color-icon*`, `--color-border*`, `--field-color-*`, `--special-*`, `--elevation-*`, `--accessibility-*`), never `--ramp-*`. A new role comes from the design system, never from a component. The Figma design system is the standard: `packages/ui/design-system/figma.json` snapshots it, a unit test fails when theme.css drifts, and [its README](packages/ui/design-system/README.md) gives the update steps. Outside the admin the Payload tokens come from the generated `packages/ui/src/payload-tokens.css` (`node scripts/sync-payload-tokens.mjs` after a Payload bump). The FrogBot logo's frog head on green uses `--primary-foreground`, the dark green ink.
- **Layers.** Every surface (Next, TanStack, Vite, a desktop app, Sidekick) uses one UI package. From the bottom up, each layer may import only the ones above it in this table; `pnpm check package-boundaries` and lint enforce it.

  | Package or entry                                     | Holds                                            | May import                                  |
  | ---------------------------------------------------- | ------------------------------------------------ | ------------------------------------------- |
  | `@frogbotai/protocol`                                | contract types                                   | nothing                                     |
  | `@frogbotai/ui` outside `admin`                      | primitives, theme, icons, chat, board            | React and UI libraries                      |
  | `@frogbotai/ui/admin`, `/admin/shared`, `/admin/rsc` | curated Payload names, FrogBot's admin, adapters | the above, Payload, `frogbot`; never `next` |
  | `@frogbotai/next`                                    | Next entry, Next adapter implementations         | anything                                    |

  Admin code reaches the host only through `useRouterAdapter` (client) and `getServerAdapter` (server); a framework package installs them, as `@frogbotai/next` does in its `RootLayout` and pages.

## Verification

- Tests and fixtures are part of the work and need no separate request. Use unit tests for single pieces of logic, integration tests for parts working together, and end-to-end tests for affected user, API or CLI flows. Test the result, not whether an internal function was called.
- Integration suites boot a real instance with `bootFrogBot` from `test/__helpers/shared` and shut it down in `afterAll`. Delete anything created outside the seed in `afterEach`.
- Keep collection slugs and shared identifiers in the suite's `config.ts` or a constants file and reuse them. A new collection goes in that `config.ts`; run `pnpm generate:types <suite>` when its shape matters.
- For a bug fix, show the test fails on the original bug when you can, and say when you couldn't. Fix existing tests that expected the bug.
- While a feature is unfinished, run the checks that can say something useful and record what isn't connected yet. Investigate unexpected failures.
- Run the narrowest tests that cover the change, in the foreground with a timeout. Rebuild packages before tests that load built output. E2E and browser tests are different suites. Start Docker services only for suites that need them. State when a test needs a paid or live service.
- Browser runs: one Playwright process per checkout (two overwrite `test/browser/test-results`); other worktrees use their own ports. Run affected specs with `--project <name>`, so only that fixture builds, and the full suite at most once, at the end. After a failure, read the first error, then rerun with `--last-failed`. A failed `<server>-setup` project means that server is broken: fix it. See [Browser tests](test/README.md#browser-tests).
- Finish code changes with `pnpm check`. Typecheck affected workspaces while working; run the root `pnpm typecheck` at most once, at the end, when the change needs it.
- Markdown-only changes need formatting, links, anchors and accurate examples, not application tests, lint or typecheck. Docs with executable code may need the example run.
- Report the commands you ran, their results, and anything skipped or unavailable. A required check that couldn't run leaves the work unverified.

### When tests find a problem

A failing test shows behavior to understand; it doesn't by itself decide what the feature promises. Compare it with the agreed requirements and existing supported behavior:

- **Fix now** when it breaks a requirement or supported behavior, however rare. Rerun the affected checks.
- **Document** an agreed limitation: what users need to know and how to handle it.
- **Defer** anything that adds behavior or guarantees beyond the agreed work: file it with `pnpm ticket found` and carry on.

Raise security and data-loss findings right away, even when the fix is out of scope: what can happen to a user, how, how likely, and the simpler alternatives. A fix that needs a different core library or a substantial redesign waits for the owner; a new problem is not permission to redesign. Never patch a dependency or work around one with architecture; record the limitation and continue.

Don't weaken tests or mark failures expected to get a green suite. When the owner changes a requirement or accepts a limitation, update the requirements and tests and keep the limitation visible in the summary.

## Commits

- [Conventional Commits](https://www.conventionalcommits.org/): `type(scope): message`, with type `feat`, `fix`, `refactor`, `chore`, `docs`, `test`, `perf`, `build`, `ci` or `style` and the package or area as scope (`feat(gateway): add retry-after header support`). Breaking changes add `!` and a `BREAKING CHANGE:` footer.
- One verified ticket is one commit, focused on its change.
- The hooks enforce the rest. [`.husky/pre-commit`](.husky/pre-commit) runs lint-staged (`eslint --fix`, oxlint's type-aware rules and `prettier --write`; any lint error, ESLint warning or unused `eslint-disable` fails), then [`scripts/precommit-guard.mjs`](scripts/precommit-guard.mjs) refuses `.idea/`, `CHANGELOG*`, `.changeset/`, `patches/` and new `patchedDependencies`. Older lint violations are baselined in `eslint-suppressions.json`, and older type-aware ones as `"warn"` overrides in `.oxlintrc.json`; both only shrink. Commits on a branch are not checked, so `git revert` and `fixup!` commits work; `pnpm ticket land` checks the one message that reaches `main` with [`scripts/commit-msg.mjs`](scripts/commit-msg.mjs), which checks the subject and refuses attribution lines (`Co-authored-by:`, `Claude-Session:`, "Generated with", claude.ai links). [`.husky/commit-msg`](.husky/commit-msg) strips those lines from every commit.

## Project structure

Internal structure is for contributors; exports are for consumers. Define code where it makes sense inside the package and control the public API separately in `src/index.ts` and `src/exports/`.

`packages/frogbot/src` follows Payload core's folders where FrogBot implements the same concept:

1. Check Payload core for an equivalent domain; if one exists, use its name and nesting.
2. Keep types with the domain that owns them, never in a catch-all.
3. Add a FrogBot-only top-level domain only when Payload has no equivalent, and never a Payload domain FrogBot doesn't implement.

For example: collection config in `collections/config/`, files in `uploads/`, import-map generation in `bin/generateImportMap/`, field types in `fields/config/`, operation types across `auth/`, `collections/` and `versions/`. FrogBot-only domains (`agents/`, `ai/`, `chat/`, `connections/`, `pieces/`, `skills/`, `tools/`) stay top-level and own their types.

## Reference repos

Check local source, types and tests instead of memory or web copies. These are local checkouts, not dependencies; [Step 1](.github/feature-process/step1_research.md#reference-repos) lists more.

| Checkout                           | Use                                                                                                                                                             |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `~/code/payload`                   | Payload source: the truth for its internals, types, tests and API.                                                                                              |
| `~/code/ai`                        | AI SDK by Vercel source: the truth for what it supports.                                                                                                        |
| `~/code/opencode`                  | `opencode` 1.x (`dev` branch).                                                                                                                                  |
| `~/code/opencode-v2`               | `opencode` 2.x (`v2` worktree; Effect-based `core`, `protocol`, `server`, `ai`, `sdk`, `cli`). Use the line that matches the version in question and say which. |
| `~/code/firmware`                  | FrogBot's previous iteration: how a feature used to behave, not the UI spec.                                                                                    |
| `~/code/orca`                      | Orca (`stablyai/orca`, MIT): agent coordinator and sub-agent UI in a desktop app. Code may be copied; keep its MIT notice with the copied code.                 |
| `~/code/strapi`, `~/code/directus` | Ideas for CMS and data-platform design; never the truth for FrogBot behavior.                                                                                   |
