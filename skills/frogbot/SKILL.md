---
name: frogbot
description: >-
  Builds and maintains FrogBot applications. Use when setting up FrogBot or building a first
  FrogBot app from scratch, or when working with
  frogbot.config.ts, getFrogBot, collections, fields, hooks, access control,
  Local API queries, agents, tools, pieces, connections, jobs, automations, webhooks, KV, chat or gateway configuration,
  or when sharing, hosting or deploying a FrogBot app on Dojo with `frogbot deploy`, or managing
  its keys, custom domain, people, deployments or logs with `frogbot dojo`.
license: MIT
metadata:
  author: 'frogbotai'
  version: '0.46.2'
---

# FrogBot Application Development

Use FrogBot names, imports, generated types, and request APIs. Check the installed source and types before assuming an API exists.

A FrogBot error you can't fix from the app, or a person frustrated with FrogBot itself? See [Reporting issues](#reporting-issues).

## Starting From Zero

When the folder has no `frogbot.config.ts` and the person wants to set up FrogBot or build their first app, follow [FIRST-APP.md](reference/FIRST-APP.md): one question and an optional follow-up on how people will use it, then a running app with their data, a login and sample records.

## Task Routing

Read the smallest relevant reference before editing:

| Task                                                                               | Reference                                                          |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Set up FrogBot and build a first app from an empty folder                          | [FIRST-APP.md](reference/FIRST-APP.md)                             |
| Define auth, upload, draft, preview, or managed collections                        | [COLLECTIONS.md](reference/COLLECTIONS.md)                         |
| Configure fields, edit page layout, recursive structures, slugs, or rich text      | [FIELDS.md](reference/FIELDS.md)                                   |
| Inspect or traverse field configuration safely                                     | [FIELD-TYPE-GUARDS.md](reference/FIELD-TYPE-GUARDS.md)             |
| Add collection or field lifecycle behavior                                         | [HOOKS.md](reference/HOOKS.md)                                     |
| Define collection or field permissions                                             | [ACCESS-CONTROL.md](reference/ACCESS-CONTROL.md)                   |
| Build scoped, role-aware, or reusable permissions                                  | [ACCESS-CONTROL-ADVANCED.md](reference/ACCESS-CONTROL-ADVANCED.md) |
| Query through Local, REST, or GraphQL APIs                                         | [QUERIES.md](reference/QUERIES.md)                                 |
| Add root or collection HTTP routes                                                 | [ENDPOINTS.md](reference/ENDPOINTS.md)                             |
| Configure database, storage, or email services                                     | [ADAPTERS.md](reference/ADAPTERS.md)                               |
| Configure auth, admin UI, dashboard, navigation, preview, or localization          | [ADVANCED.md](reference/ADVANCED.md)                               |
| Choose fields and views, or build a widget, view or field from UI components       | [ADMIN-DESIGN.md](reference/ADMIN-DESIGN.md)                       |
| Decide each collection's views, or change views in an app people use               | [DESIGN-JUDGMENT.md](reference/DESIGN-JUDGMENT.md)                 |
| Author a config-transforming plugin                                                | [PLUGIN-DEVELOPMENT.md](reference/PLUGIN-DEVELOPMENT.md)           |
| Configure and run agents or runtime skills                                         | [AGENTS.md](reference/AGENTS.md)                                   |
| Define and register agent tools                                                    | [TOOLS.md](reference/TOOLS.md)                                     |
| Configure AI providers or call model operations                                    | [AI.md](reference/AI.md)                                           |
| Render chat in React                                                               | [CHAT-UI.md](reference/CHAT-UI.md)                                 |
| Use or author pieces, actions, and triggers                                        | [PIECES.md](reference/PIECES.md)                                   |
| Store user credentials or configure OAuth flows                                    | [CONNECTIONS.md](reference/CONNECTIONS.md)                         |
| Define, queue, pause and resume jobs, or run workers                               | [JOBS.md](reference/JOBS.md)                                       |
| Build a "when X happens, wait, then do Y" rule, send webhooks, or show run history | [AUTOMATIONS.md](reference/AUTOMATIONS.md)                         |
| Store expiring values or coordinate with locks                                     | [KV.md](reference/KV.md)                                           |
| Expose operations to MCP clients, or call MCP servers                              | [MCP.md](reference/MCP.md)                                         |
| Run or embed the AI gateway                                                        | [GATEWAY.md](reference/GATEWAY.md)                                 |
| Configure roles or API keys                                                        | [PLUGINS-ROLES-KEYS.md](reference/PLUGINS-ROLES-KEYS.md)           |
| Parse typed server environment variables                                           | [ENV.md](reference/ENV.md)                                         |
| Manage an app on Dojo: keys, domains, people, deployments, logs                    | [DOJO.md](reference/DOJO.md)                                       |

## Built Bricks

Before you build a feature from scratch, check this table. If a package covers it, install the package and follow its guide.

| Need                                                                     | Package                                                                  | Guide                                                                                              |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| Roles, record ownership and role-aware access                            | `@frogbotai/plugin-roles`                                                | [PLUGINS-ROLES-KEYS.md](reference/PLUGINS-ROLES-KEYS.md)                                           |
| Named API keys that can be revoked one at a time                         | `@frogbotai/plugin-api-keys`                                             | [PLUGINS-ROLES-KEYS.md](reference/PLUGINS-ROLES-KEYS.md)                                           |
| Sign-in with Google, Microsoft, Okta or any OpenID Connect provider      | `@frogbotai/piece-google`, `piece-microsoft`, `piece-okta`, `piece-oidc` | [Sign-in](https://docs.frogbot.ai/authentication/sign-in)                                          |
| Two-factor codes after the password or sign-in provider                  | `@frogbotai/plugin-two-factor`                                           | [Two-factor](https://docs.frogbot.ai/plugins/two-factor)                                           |
| Comments with @mentions on any record                                    | `@frogbotai/plugin-comments`                                             | [Comments](https://docs.frogbot.ai/plugins/comments)                                               |
| A "Mentioned in" list of records that @mention a record, and @agent runs | `@frogbotai/plugin-mentions`                                             | [Mentions](https://docs.frogbot.ai/plugins/mentions)                                               |
| A notification bell and inbox                                            | `@frogbotai/plugin-notifications`                                        | [Notifications](https://docs.frogbot.ai/plugins/notifications)                                     |
| An audit log of every create, update and delete                          | `@frogbotai/plugin-audit-log`                                            | [Audit log](https://docs.frogbot.ai/plugins/audit-log)                                             |
| Public forms that create records                                         | `@frogbotai/plugin-forms`                                                | [Forms](https://docs.frogbot.ai/plugins/forms)                                                     |
| CSV and JSON import and export                                           | `@frogbotai/plugin-import-export`                                        | [Import and export](https://docs.frogbot.ai/plugins/import-export)                                 |
| One tenant per client, with a tenant picker                              | `@frogbotai/plugin-multi-tenant`                                         | [Multi-tenant](https://docs.frogbot.ai/plugins/multi-tenant)                                       |
| Parent and child records with breadcrumbs                                | `@frogbotai/plugin-nested-docs`                                          | [Nested docs](https://docs.frogbot.ai/plugins/nested-docs)                                         |
| Stripe billing and webhooks                                              | `@frogbotai/plugin-stripe`                                               | [Stripe](https://docs.frogbot.ai/plugins/stripe)                                                   |
| SEO fields and URL redirects                                             | `@frogbotai/plugin-seo`, `@frogbotai/plugin-redirects`                   | [SEO](https://docs.frogbot.ai/plugins/seo), [Redirects](https://docs.frogbot.ai/plugins/redirects) |
| Error reporting to Sentry                                                | `@frogbotai/plugin-sentry`                                               | [Sentry](https://docs.frogbot.ai/plugins/sentry)                                                   |
| Per-user model lists and monthly AI budgets                              | `@frogbotai/plugin-ai-policy`                                            | [AI policy](https://docs.frogbot.ai/plugins/ai-policy)                                             |
| AI token and cost reports                                                | `@frogbotai/plugin-ai-usage`                                             | [AI usage](https://docs.frogbot.ai/plugins/ai-usage)                                               |
| Scoring agents on saved test cases                                       | `@frogbotai/plugin-ai-evals`                                             | [AI evals](https://docs.frogbot.ai/plugins/ai-evals)                                               |
| Capturing AI calls and exporting training data                           | `@frogbotai/plugin-ai-capture`                                           | [AI capture](https://docs.frogbot.ai/plugins/ai-capture)                                           |
| Collections and tools as an MCP server                                   | `@frogbotai/plugin-mcp`                                                  | [MCP.md](reference/MCP.md)                                                                         |
| Hosting and deploys on Dojo                                              | `@frogbotai/plugin-dojo`                                                 | [DOJO.md](reference/DOJO.md)                                                                       |
| Slack, Gmail, Stripe, HubSpot, Notion and 45 more services               | `@frogbotai/piece-*`                                                     | [PIECES.md](reference/PIECES.md)                                                                   |

## Quick Start

The blank template keeps collections and agents in separate files and registers them in `src/frogbot.config.ts`:

```ts
import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { lexicalEditor } from '@frogbotai/richtext-lexical';
import type { FrogBotConfig } from 'frogbot';
import { buildConfig } from 'frogbot';
import { general } from 'frogbot/agents';
import { todoTools } from 'frogbot/tools';

import { assistant } from './agents/assistant';
import { Files } from './collections/Files';
import { Users } from './collections/Users';

const config: FrogBotConfig = {
  secret: process.env.FROGBOT_SECRET || '',
  db: sqliteAdapter({
    client: { url: process.env.DATABASE_URL || '' },
  }),
  editor: lexicalEditor(),
  collections: [Users, Files],
  tools: [...todoTools],
  ai: {
    defaultModel: 'openai/gpt-5.4-mini',
    providers: { openai: true }, // reads OPENAI_API_KEY from .env
  },
  admin: { autoLogin: {} }, // signs you in on this computer under `frogbot dev`/`up`
  agents: [general(), assistant],
};

export default buildConfig(config);
```

Run `frogbot generate:types` after schema changes. Import application document types from `frogbot-types.ts`.

## Essential Patterns

A callback that receives a `req` (hooks, access, endpoints, jobs, tool `execute`, skill content, schedule handlers) reaches the app through `req.frogbot`; none gets a separate `frogbot`. Only `onInit(frogbot)`, a memory adapter's `init({ frogbot })` and auth strategies, whose `req` is optional, get `frogbot` directly.

### Collection

```ts
import type { CollectionConfig } from 'frogbot';

export const Posts: CollectionConfig = {
  slug: 'posts',
  admin: {
    icon: 'newspaper',
    useAsTitle: 'title',
  },
  fields: [
    { name: 'title', type: 'text', required: true, index: true },
    { name: 'slug', type: 'text', required: true, unique: true },
    {
      name: 'status',
      type: 'select',
      options: ['draft', 'published'],
      defaultValue: 'draft',
    },
  ],
  timestamps: true,
};
```

### Hook

```ts
import type { CollectionBeforeChangeHook } from 'frogbot';

import type { Post } from '@/frogbot-types';

export const setPublishedAt: CollectionBeforeChangeHook<Post> = ({ data, operation }) => {
  if (operation !== 'update' || data.status !== 'published') return data;

  return {
    ...data,
    publishedAt: new Date().toISOString(),
  };
};
```

### Agent

```ts
import type { AgentConfig } from 'frogbot';

export const assistant: AgentConfig = {
  slug: 'assistant',
  instructions: 'You are a concise and friendly assistant.',
};
```

An agent without `model` uses `ai.defaultModel`. Root tools are inherited unless `inheritTools: false` is set.

Use `model: { default, options: [...] }` for curated choices or `model: { options: '*' }` for every configured chat model; omitted `default` uses `ai.defaultModel`, and the default is included automatically. `general()` uses `'*'`; override its `model` with a string for one choice, subject to `ai.access.generate`, which hides models a user may not use.

### Initialized Instance

```ts
import { getFrogBot } from 'frogbot';

import config from './frogbot.config';

const frogbot = await getFrogBot({ config });
const posts = await frogbot.find({
  collection: 'posts',
  overrideAccess: true,
  where: {
    status: { equals: 'published' },
  },
  sort: '-createdAt',
});
```

Inside hooks, endpoints, tools, and other request-aware callbacks, use `req.frogbot` and pass the same `req` into nested operations.

## Critical Pitfalls

### Local API Access Control

Local API operations enforce access control by default, for the `user` or `req` they're given (anonymous without one). Pass `overrideAccess` on every call so it says which it is: `true` for trusted server work such as scripts, seeds, jobs and system hooks, and `false` with the user for work done on a user's behalf:

```ts
const posts = await frogbot.find({
  collection: 'posts',
  user,
  overrideAccess: false,
});
```

Use `overrideAccess: true` only for deliberate trusted server work. Field access returns booleans; collection access may also return query constraints.

### Lost Request And Transaction Context

Nested operations without the current request do not share its context or active transaction:

```ts
await req.frogbot.create({
  collection: 'audit-events',
  overrideAccess: true,
  data: {
    action: 'post-created',
    document: doc.id,
  },
  req,
});
```

Pass `req` from hooks, endpoints, tools, and access functions. Add `overrideAccess: false` when the nested operation must enforce the current user's permissions.

### Hook Loops

A hook that writes to the same collection can trigger itself repeatedly. Carry a context flag through the nested operation:

```ts
async ({ context, doc, req }) => {
  if (context.syncingPost) return doc;

  await req.frogbot.update({
    collection: 'posts',
    overrideAccess: true,
    id: doc.id,
    data: { synced: true },
    context: { syncingPost: true },
    req,
  });

  return doc;
};
```

Choose a domain-specific flag and check it before side effects.

## Sharing The App

`npx frogbot deploy` takes the app live on Dojo and prints its URL; it is the one command that ships an app there. Its `dojo` target comes from `dojo()` (`@frogbotai/plugin-dojo`), which new apps list in `plugins`; in an app that doesn't list it, add `dojo()` to `plugins` first. Run it from anywhere inside the app when the user asks to share, host, publish or deploy it, or to send someone a link. Suggest it, without running it, when the user wants someone else to try the app or asks how to put it online. Don't deploy without being asked: it uploads the code and keys.

Your shell has no terminal, so `deploy` never prompts you. Settle these with the user first:

- **Data.** On the first deploy, when the app has local records or files, pass `--data` or `--no-data`; without either, `deploy` stops before sending anything. Ask the user: `--data` brings a copy of the local database and the upload files, including users with their passwords. Only SQLite `file:` databases can bring data. Data comes only with the first deploy; later deploys send code only. `--replace-data` replaces a live app's data with this computer's, losing anything written live since; only an owner can. Run it only when the user asks, after telling them what is lost and getting the app's slug from them in this conversation: pass it as `--replace-data --confirm <app-slug>`.
- **Keys.** Every key in the `.env` files comes along without asking (`DATABASE_URL`, `FROGBOT_SECRET`, `NODE_ENV`, `PORT`, `HOSTNAME`, `FROGBOT_DOJO_TOKEN` and `FROGBOT_DOJO_URL` never do). Leave keys out with `--skip-key NAME` (repeatable, case-sensitive) or `--no-keys`. On later deploys, keys whose local value differs from live keep their live value unless you pass `--update-keys`.
- **Workspace and name.** With more than one Dojo workspace, pass `--workspace <slug>`. The address is `https://<name>.frogbot.app`, named from `package.json`; when that's taken, rerun with `--name <another name>`.

The first time, `deploy` prints `[frogbot] Sign in to Dojo: open this link and confirm the code.`, then the link and `Code: <code>` on their own lines, and waits until the user confirms. Run it where you can read its output while it waits, such as a background shell, and pass the link and code on. When the code expires, it prints `[frogbot] The sign-in code expired. Here's a new one.` and a new link and code (up to three codes); pass the new ones on.

When the workspace's Dojo plan doesn't cover the app yet, `deploy` prints why, then the upgrade link on its own line, and waits up to 30 minutes for the payment before it carries on; pass the link on.

`deploy` needs a `pnpm-lock.yaml`, `package-lock.json` or `yarn.lock` (not Bun) and an upload under 100 MB. It writes the app's id to `.frogbot/app.json`, so later deploys from the folder update the same app; delete that file only when the user wants a new app. It ends with `[frogbot] Share it: <link>` and then the live URL as the last line: give the user both.

| Exit | Meaning                                                                                                      |
| ---- | ------------------------------------------------------------------------------------------------------------ |
| `0`  | Live. The last line is the URL.                                                                              |
| `1`  | Stopped. The last `[frogbot]` line on stderr says why and what to rerun with; fix it or ask the user.        |
| `2`  | Bad flags, such as `--data` with `--no-data` or a `--skip-key` that names no key. Fix the command and rerun. |

On Dojo the app runs as it does with `frogbot start`. Jobs run in the web server, and Dojo wakes a sleeping app when a task or agent schedule is due, so add no worker, external cron or `jobs.access.run` rule for Dojo. Dojo checks `GET /api/health` (`src/app/(frogbot)/api/health/route.ts`, `200` once FrogBot starts, `503` when it can't); keep that route. See the [CLI reference](https://docs.frogbot.ai/getting-started/cli#deploy-to-dojo).

For everything after the first deploy (pulling, logs, keys, a custom domain, inviting people, workspaces, Dojo API keys, billing), read [DOJO.md](reference/DOJO.md).

## Running The App In The Background

`frogbot up` runs the app as a production build in the background and prints its URL; it rebuilds and swaps in each edit by itself, so don't restart it after editing. After an edit, check `frogbot status`: `update failed` means the last edit didn't build or start and the previous version is still serving; read `LAST ERROR` and the end of `.frogbot/service.log`, fix the cause, and the next save rebuilds. `building` means the update isn't live yet. With SQLite and no `prodMigrations`, `up`, `frogbot dev` and `frogbot run` follow one schema rule and never ask: new tables, columns and indexes are added, removed fields stay hidden with their data, and a change that would lose data (dropping something, or a type change over values the new type can't read) is skipped with an error line, which under `up` is `update failed`. To drop or convert data on purpose, write a migration. The app keeps its port (from `9696`, or the one set with `frogbot up --port <n>`; `--port auto` goes back to picking); `frogbot up --port <n>` on a running app moves it. `frogbot down` stops it. See the [CLI reference](https://docs.frogbot.ai/getting-started/cli#run-in-the-background).

## Project Layout

```text
src/
├── agents/
│   ├── assistant.ts
│   └── supportAgent/
│       ├── index.ts
│       └── system.ts
├── app/
│   └── (frogbot)/
│       ├── [[...segments]]/
│       ├── api/[...slug]/route.ts
│       ├── api/health/route.ts
│       └── layout.tsx
├── collections/
│   ├── Files.ts
│   ├── Posts/
│   │   ├── hooks/
│   │   └── index.ts
│   └── Users.ts
├── frogbot-types.ts
├── frogbot.config.ts
└── pieces/
    └── gmail.ts
```

Before you choose a collection's fields, columns and views, or build a dashboard widget, custom view or field, read [ADMIN-DESIGN.md](reference/ADMIN-DESIGN.md). Decide who uses each screen and what for (from the optional follow-up answer, or your own judgement), show read-only data as text rather than grey inputs, open on the view that fits the job (a gallery for videos), and build from the `@frogbotai/ui` components it lists, such as `Stat`, `Value`, `StatusBadge`, `FactList` and `ReportView`, on the theme tokens.

Before you pick each collection's views, or change the views, columns or dashboard of an app people already use, read [DESIGN-JUDGMENT.md](reference/DESIGN-JUDGMENT.md): the shape of each collection's work decides its first view, and changing a view's defaults can reset what each person set up for themselves.

Give every collection that shows in the sidebar an `admin.icon` that says what it holds, Users included; without one the sidebar shows a folder. Pick from the names in [COLLECTIONS.md](reference/COLLECTIONS.md#icons).

Each collection is a TitleCase file with a named export, imported by its own path; when it grows hooks, access rules, or endpoints, move it to `<Name>/index.ts` — the config import doesn't change.

Each agent is a camelCase file with a named export. Keep a short prompt inline; when it grows past a few paragraphs, move the agent to `<agent>/index.ts` and the prompt to `<agent>/system.ts`, exported as `instructions` ([AGENTS.md](reference/AGENTS.md#long-instructions)). Create each piece instance once, in `src/pieces/<piece>.ts`, and import it from there into every agent, plugin and job that uses it ([PIECES.md](reference/PIECES.md#use-a-piece)).

Use `frogbot.config.ts` as the configuration entry, `req.frogbot` in request callbacks, and `frogbot-types.ts` for generated application types.

## Working Rules

- Verify imports against installed public exports; do not invent package subpaths.
- Make the first login with `npx frogbot users create <email>` (add `--set <field>=<value>` for required fields): it prints a random password once; `npx frogbot users reset-password <email>` prints a new one for an existing user. Auto sign-in is on only where the config sets `admin.autoLogin`: for a brand-new app or a first build, set `admin: { autoLogin: {} }` (the templates do), so the app that `frogbot up` or `frogbot dev` runs opens signed in as the first user on this computer and you can just hand the person the link. That user is their dev login: with auto sign-in off, the same email and password sign in on the login page, and `frogbot users reset-password <email>` prints a new password if it's lost. It never runs in production (`frogbot start`, deploys). After the first build, remove the line unless the person wants to keep it. Never write a password into a script, seed, template or config. After making a local login, ask the person before `frogbot deploy --data`, which copies users with their passwords.
- Keep server credentials, database adapters, pieces, and gateway construction out of client components.
- Pass `req` through nested operations and decide explicitly whether access should be overridden.
- Prefer indexed query constraints over per-record or network checks in access functions.
- Use `depth: 0` when relationship IDs are sufficient and `select` when only specific fields are needed.
- Remember that `select` changes returned data but does not narrow the TypeScript return type.
- Configure an editor for every rich text field; nested rich text fields need their own editor.
- Keep coding-agent reference files separate from runtime skills configured on an application agent.
- Preserve existing config arrays and nested objects when writing plugins; plugin order is behavior.

## Before You Finish

Run these steps, in order, before you say a task is done:

1. After changing collections, fields, jobs, or other generated schemas, run `frogbot generate:types`.
2. Then run `frogbot generate:importmap`: field kinds such as `moneyField`, views and `admin.components` add admin components, and `generate:types` doesn't update the import map. `frogbot check` reports `IMPORT_MAP_STALE` when you skip it.
3. Run `frogbot check`, and fix what it reports until it passes, including `MISSING_ICON` warnings.
4. Run the app's `typecheck` script.
5. Run the app's `test` script, if it has one.
6. Run each job you added or changed once, with a run-once script like the one in [JOBS.md](reference/JOBS.md#workflow-waits), and say what it did.

Then report one line per step: passed, failed, or not run and why, for example "not run: no test script" or "not run: no AI provider configured".

## Reference Files

Prefer each bundled local file. If only this hosted entry is available, use its raw fallback; `main` may be newer than installed APIs.

| Topic                   | Local                                                              | Raw fallback                                                                                                        |
| ----------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| First app               | [FIRST-APP.md](reference/FIRST-APP.md)                             | [raw](https://raw.githubusercontent.com/frogbotai/frogbot/main/skills/frogbot/reference/FIRST-APP.md)               |
| Collections             | [COLLECTIONS.md](reference/COLLECTIONS.md)                         | [raw](https://raw.githubusercontent.com/frogbotai/frogbot/main/skills/frogbot/reference/COLLECTIONS.md)             |
| Fields                  | [FIELDS.md](reference/FIELDS.md)                                   | [raw](https://raw.githubusercontent.com/frogbotai/frogbot/main/skills/frogbot/reference/FIELDS.md)                  |
| Field type guards       | [FIELD-TYPE-GUARDS.md](reference/FIELD-TYPE-GUARDS.md)             | [raw](https://raw.githubusercontent.com/frogbotai/frogbot/main/skills/frogbot/reference/FIELD-TYPE-GUARDS.md)       |
| Hooks                   | [HOOKS.md](reference/HOOKS.md)                                     | [raw](https://raw.githubusercontent.com/frogbotai/frogbot/main/skills/frogbot/reference/HOOKS.md)                   |
| Access control          | [ACCESS-CONTROL.md](reference/ACCESS-CONTROL.md)                   | [raw](https://raw.githubusercontent.com/frogbotai/frogbot/main/skills/frogbot/reference/ACCESS-CONTROL.md)          |
| Advanced access control | [ACCESS-CONTROL-ADVANCED.md](reference/ACCESS-CONTROL-ADVANCED.md) | [raw](https://raw.githubusercontent.com/frogbotai/frogbot/main/skills/frogbot/reference/ACCESS-CONTROL-ADVANCED.md) |
| Queries                 | [QUERIES.md](reference/QUERIES.md)                                 | [raw](https://raw.githubusercontent.com/frogbotai/frogbot/main/skills/frogbot/reference/QUERIES.md)                 |
| Endpoints               | [ENDPOINTS.md](reference/ENDPOINTS.md)                             | [raw](https://raw.githubusercontent.com/frogbotai/frogbot/main/skills/frogbot/reference/ENDPOINTS.md)               |
| Adapters                | [ADAPTERS.md](reference/ADAPTERS.md)                               | [raw](https://raw.githubusercontent.com/frogbotai/frogbot/main/skills/frogbot/reference/ADAPTERS.md)                |
| Advanced features       | [ADVANCED.md](reference/ADVANCED.md)                               | [raw](https://raw.githubusercontent.com/frogbotai/frogbot/main/skills/frogbot/reference/ADVANCED.md)                |
| Admin design            | [ADMIN-DESIGN.md](reference/ADMIN-DESIGN.md)                       | [raw](https://raw.githubusercontent.com/frogbotai/frogbot/main/skills/frogbot/reference/ADMIN-DESIGN.md)            |
| Design judgment         | [DESIGN-JUDGMENT.md](reference/DESIGN-JUDGMENT.md)                 | [raw](https://raw.githubusercontent.com/frogbotai/frogbot/main/skills/frogbot/reference/DESIGN-JUDGMENT.md)         |
| Plugin development      | [PLUGIN-DEVELOPMENT.md](reference/PLUGIN-DEVELOPMENT.md)           | [raw](https://raw.githubusercontent.com/frogbotai/frogbot/main/skills/frogbot/reference/PLUGIN-DEVELOPMENT.md)      |
| Agents                  | [AGENTS.md](reference/AGENTS.md)                                   | [raw](https://raw.githubusercontent.com/frogbotai/frogbot/main/skills/frogbot/reference/AGENTS.md)                  |
| Tools                   | [TOOLS.md](reference/TOOLS.md)                                     | [raw](https://raw.githubusercontent.com/frogbotai/frogbot/main/skills/frogbot/reference/TOOLS.md)                   |
| AI                      | [AI.md](reference/AI.md)                                           | [raw](https://raw.githubusercontent.com/frogbotai/frogbot/main/skills/frogbot/reference/AI.md)                      |
| Chat UI                 | [CHAT-UI.md](reference/CHAT-UI.md)                                 | [raw](https://raw.githubusercontent.com/frogbotai/frogbot/main/skills/frogbot/reference/CHAT-UI.md)                 |
| Pieces                  | [PIECES.md](reference/PIECES.md)                                   | [raw](https://raw.githubusercontent.com/frogbotai/frogbot/main/skills/frogbot/reference/PIECES.md)                  |
| Connections             | [CONNECTIONS.md](reference/CONNECTIONS.md)                         | [raw](https://raw.githubusercontent.com/frogbotai/frogbot/main/skills/frogbot/reference/CONNECTIONS.md)             |
| Jobs                    | [JOBS.md](reference/JOBS.md)                                       | [raw](https://raw.githubusercontent.com/frogbotai/frogbot/main/skills/frogbot/reference/JOBS.md)                    |
| KV                      | [KV.md](reference/KV.md)                                           | [raw](https://raw.githubusercontent.com/frogbotai/frogbot/main/skills/frogbot/reference/KV.md)                      |
| MCP                     | [MCP.md](reference/MCP.md)                                         | [raw](https://raw.githubusercontent.com/frogbotai/frogbot/main/skills/frogbot/reference/MCP.md)                     |
| Gateway                 | [GATEWAY.md](reference/GATEWAY.md)                                 | [raw](https://raw.githubusercontent.com/frogbotai/frogbot/main/skills/frogbot/reference/GATEWAY.md)                 |
| Roles and API keys      | [PLUGINS-ROLES-KEYS.md](reference/PLUGINS-ROLES-KEYS.md)           | [raw](https://raw.githubusercontent.com/frogbotai/frogbot/main/skills/frogbot/reference/PLUGINS-ROLES-KEYS.md)      |
| Environment variables   | [ENV.md](reference/ENV.md)                                         | [raw](https://raw.githubusercontent.com/frogbotai/frogbot/main/skills/frogbot/reference/ENV.md)                     |
| Dojo                    | [DOJO.md](reference/DOJO.md)                                       | [raw](https://raw.githubusercontent.com/frogbotai/frogbot/main/skills/frogbot/reference/DOJO.md)                    |

## Resources

- Docs: <https://docs.frogbot.ai>
- GitHub: <https://github.com/frogbotai/frogbot>
- Examples: <https://github.com/frogbotai/frogbot/tree/main/examples>
- Templates: <https://github.com/frogbotai/frogbot/tree/main/templates>

## Reporting issues

The FrogBot team works through reported issues quickly, and an issue is the fastest way to get something fixed. Offer to file one when:

- You're confident a bug is in a FrogBot package (`frogbot`, `@frogbotai/*`), not the app: the stack trace points into FrogBot's code, or it still fails with the app's own code ruled out.
- The person is frustrated with FrogBot itself, even if it isn't a clear bug: a confusing error, a missing feature, docs that sent them the wrong way.

1. Ask in plain, human words. For a bug: "This looks like a FrogBot bug, not your app. The team fixes reported issues fast, and filing one is the quickest way to get it sorted. Want me to file it?" For frustration, acknowledge it first: "That's a fair complaint. FrogBot should make this easier, and the team reads every issue. Want me to write it up for them?"
2. Draft it and show the person: a short title, what they were doing, what happened and what they expected, the error text, the smallest steps to reproduce, and the `frogbot` version from `package.json`. Leave out keys, private data and business details they haven't agreed to share.
3. File it only after they say yes, at [frogbotai/frogbot issues](https://github.com/frogbotai/frogbot/issues/new) (`gh issue create --repo frogbotai/frogbot` when `gh` is signed in), and give them the link. If you can't file it, give them the draft and the link.
4. Keep going: work around the problem in the app while the fix comes.
