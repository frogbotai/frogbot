<p align="center">
  <a href="https://www.frogbot.ai"><img src="./.github/assets/frogbot-logo-square.svg" width="96" alt="FrogBot logo" /></a>
</p>

<h1 align="center">FrogBot</h1>

<p align="center"><strong>The open-source Lego bricks for coding agents.</strong></p>

<p align="center">Give your AI the tested parts every app needs.</p>

<p align="center">
  <a href="https://www.frogbot.ai">Website</a>
  &nbsp;·&nbsp;
  <a href="https://docs.frogbot.ai">Docs</a>
  &nbsp;·&nbsp;
  <a href="https://discord.com/invite/JBZF7syAnU">Discord</a>
  &nbsp;·&nbsp;
  <a href="https://cal.com/frogbotai/30min">Book a call</a>
  &nbsp;·&nbsp;
  <a href="./CONTRIBUTING.md">Contribute</a>
</p>

<p align="center">
  <a href="https://github.com/frogbotai/frogbot/blob/main/LICENSE"><img alt="License" src="https://img.shields.io/badge/license-MIT-green?style=flat-square" /></a>
  <a href="https://www.npmjs.com/package/frogbot"><img alt="npm" src="https://img.shields.io/npm/v/frogbot?style=flat-square" /></a>
  <a href="https://www.npmjs.com/package/frogbot"><img alt="npm downloads" src="https://img.shields.io/npm/dw/frogbot?style=flat-square" /></a>
</p>

<img src="./.github/readme/hero.png" width="100%" alt="A FrogBot CRM: deals on a board, and the app's assistant listing which deals close before New Year and the next step for each" />

Paste this into Claude Code, Cursor, Codex or OpenCode:

```text
Install the frogbot skill from github.com/frogbotai/frogbot and help me build my first app.
```

Your agent asks what the app is for, creates it, adds a login and sample records, and starts it on your computer. Every screenshot on this page is the `crm` template with its sample data, plus the short `find_deals` tool shown below.

> **Coding agents:** in an empty folder, follow [skills/frogbot/reference/FIRST-APP.md](./skills/frogbot/reference/FIRST-APP.md). `create-frogbot-app` installs the [FrogBot skill](https://docs.frogbot.ai/skills/coding-agents) into the new app, so don't install it separately first. In an existing app, install the skill with `npx skills add frogbotai/frogbot`. Its [SKILL.md](./skills/frogbot/SKILL.md) lists every plugin and integration, so check it before you build a feature from scratch.

## Why FrogBot

Ask a coding agent for a CRM and it starts from an empty folder. It writes a login page, a users table, password resets, roles, a list page and a form for every table. Ask again next week and you get a different login, built a different way, with different bugs.

That's where vibe-coded slop comes from. The agent can write code. It just rewrites the same parts of every app from memory, and nobody tests them.

FrogBot is those parts, written once and tested. Your agent describes the data in one TypeScript file and snaps the bricks in. Then it spends its time on the part your client pays for.

## Screens for every table, without a page for each

An app needs a table, a form, a search box and filters for every kind of record. An agent writes each one by hand, and each one breaks in its own way.

With FrogBot you describe a collection once. You get a list, a board, a calendar or a timeline, plus search, filters, forms, drafts, version history and a REST API for it.

<img src="./.github/readme/views.png" width="100%" alt="The CRM's activities on a month calendar: calls, meetings, a demo and an event, each linked to its deal" />

[Admin views docs →](https://docs.frogbot.ai/admin/overview)

## An assistant that only sees what the user can see

Adding AI to an app usually means one API key that reads every row for every user.

In FrogBot an agent lives in the same config file as your data. Its tools run as the person who is chatting, so the assistant reads only the records that person can read. It works with OpenAI, Anthropic, Google and 30+ other providers through the built-in [gateway](./packages/gateway).

```ts
const findDeals: Tool<typeof schema> = {
  slug: 'find_deals',
  description: 'Find open deals that close before a date.',
  inputSchema: schema,
  execute: ({ closesBefore }, ctx) =>
    ctx.req.frogbot.find({
      collection: 'deals',
      where: { closeDate: { less_than: closesBefore } },
      req: ctx.req,
      overrideAccess: false, // the signed-in user's permissions apply
    }),
};
```

<img src="./.github/readme/agent.png" width="100%" alt="The CRM's assistant calling find_deals and answering with three deals, their amounts, close dates and next steps" />

[Agents and chat docs →](https://docs.frogbot.ai/chat/overview)

## Roles in one file, not `if (user.isAdmin)` in forty

Permissions an agent writes end up as checks scattered across pages and API routes. Miss one and an intern at your client can delete the pipeline.

FrogBot keeps roles in one file, and the same rules apply in the admin, the API and every agent tool. In the CRM, a member can read Maya's deal but can't change it. The fields are locked, the Save button is gone, and the API answers 403.

```ts
access: {
  read: allow('admin', 'manager', 'member'),
  update: allow('admin', 'manager', { role: 'member', own: 'owner' }),
  delete: allow('admin', 'manager'),
},
```

<img src="./.github/readme/roles.png" width="100%" alt="Priya, a member, viewing a deal she doesn't own: every field is read-only and there is no Save button" />

People sign in with a password, Google, Microsoft, Okta or any OpenID Connect provider, and can turn on two-factor codes.

[Roles docs →](https://docs.frogbot.ai/plugins/roles) · [Sign-in docs →](https://docs.frogbot.ai/authentication/sign-in)

## Comments and a change history on every record

Once your client's team uses the app, someone asks who moved a deal or changed a price, and the app can't say.

FrogBot adds comments with @mentions to any record, a notification inbox, and an Activity tab that shows who changed which field and when. Admins can also read a full audit log of every create, update and delete.

<img src="./.github/readme/team.png" width="100%" alt="Maya mentions Sam in a comment on a deal, and Sam sees it in his notifications" />

[Comments](https://docs.frogbot.ai/plugins/comments) · [Notifications](https://docs.frogbot.ai/plugins/notifications) · [Audit log](https://docs.frogbot.ai/plugins/audit-log)

## The tools your client already pays for

Every app ends up talking to Slack, Gmail or Stripe, and every time the agent writes a new OAuth flow.

FrogBot ships 50 [pieces](./packages/pieces), including Slack, Gmail, Stripe, HubSpot, Salesforce, Notion, Xero and Zendesk. Each handles its own sign-in, and your agents and background jobs call them as tools. Jobs and cron schedules run from the same database.

[Connections docs →](https://docs.frogbot.ai/connections/overview)

## Online in one command

```bash
npx frogbot deploy
```

That puts the app on Dojo, FrogBot's hosting. You can deploy the same app to Docker, Fly, AWS, Google Cloud or Azure instead. The code is MIT licensed, so it's yours either way.

[Deployment docs →](https://docs.frogbot.ai/deployment/overview)

## Start from a template

| [`agency`](./templates/agency)                                                                            | [`asana`](./templates/asana)                                                                      | [`crm`](./templates/crm)                                                                       | [`gateway`](./templates/gateway)                                                                     | [`blank`](./templates/blank)                                                                     |
| --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| <img src="./docs/images/templates/agency.png" width="220" alt="The agency template's projects gallery" /> | <img src="./docs/images/templates/asana.png" width="220" alt="The asana template's task board" /> | <img src="./docs/images/templates/crm.png" width="220" alt="The crm template's deals board" /> | <img src="./docs/images/templates/gateway.png" width="220" alt="The gateway template's dashboard" /> | <img src="./docs/images/templates/blank.png" width="220" alt="The blank template's dashboard" /> |
| A studio's projects, clients, time and invoices                                                           | Projects, tasks, a board and a timeline                                                           | Companies, contacts, deals and a calendar                                                      | One AI API for your team, with budgets                                                               | Users, uploads and the admin                                                                     |
| `--template agency`                                                                                       | `--template asana`                                                                                | `--template crm`                                                                               | `--template gateway`                                                                                 | `--template blank`                                                                               |

```bash
npx create-frogbot-app@latest my-app --template agency
cd my-app
npm run dev
```

You need Node.js 24.22.3 or newer. Open [http://localhost:3000](http://localhost:3000), create your admin account, and load the sample data from the dashboard. See [Templates](https://docs.frogbot.ai/getting-started/templates) and [Installation](https://docs.frogbot.ai/getting-started/installation).

<details>
<summary><strong>All packages</strong></summary>

| Package                                                      | Description                                                                                       |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| [`frogbot`](./packages/frogbot)                              | FrogBot core: typed configuration surface, collections, agent runtime, jobs, CLI, and HTTP server |
| [`create-frogbot-app`](./packages/create-frogbot-app)        | CLI scaffolder for new FrogBot apps and coding-agent skills                                       |
| [`@frogbotai/next`](./packages/next)                         | Next.js App Router integration for the Admin UI, REST API, and GraphQL endpoints                  |
| [`@frogbotai/ui`](./packages/ui)                             | React UI components, Table/Kanban/Calendar views, and Chat UI library                             |
| [`@frogbotai/gateway`](./packages/gateway)                   | Embeddable, self-hostable MIT AI gateway built on the Vercel AI SDK                               |
| [`@frogbotai/sdk`](./packages/sdk)                           | Typed client SDK for calling FrogBot APIs from external frontends and services                    |
| [`@frogbotai/protocol`](./packages/protocol)                 | Zero-dependency types contract shared by the FrogBot server and its clients                       |
| [`@frogbotai/richtext-lexical`](./packages/richtext-lexical) | Lexical rich-text editor and field adapter                                                        |
| [`@frogbotai/graphql`](./packages/graphql)                   | GraphQL helper types and schema generator CLI                                                     |

**Plugins**

| Package                                                                      | Description                                                                 |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| [`@frogbotai/plugin-dojo`](./packages/plugins/plugin-dojo)                   | Dojo deploys (`frogbot deploy`, `share`) and every Dojo action from the CLI |
| [`@frogbotai/plugin-roles`](./packages/plugins/plugin-roles)                 | Role-based access control (RBAC) collections and permission helpers         |
| [`@frogbotai/plugin-audit-log`](./packages/plugins/plugin-audit-log)         | Immutable audit trail for collection and auth operations                    |
| [`@frogbotai/plugin-mcp`](./packages/plugins/plugin-mcp)                     | Expose collections and tools as a Model Context Protocol (MCP) server       |
| [`@frogbotai/plugin-ai-capture`](./packages/plugins/plugin-ai-capture)       | Capture AI calls and export JSONL chat training data                        |
| [`@frogbotai/plugin-ai-evals`](./packages/plugins/plugin-ai-evals)           | Score agents on saved test cases, from the admin or CI                      |
| [`@frogbotai/plugin-ai-policy`](./packages/plugins/plugin-ai-policy)         | Per-user model allowlists and monthly AI budgets                            |
| [`@frogbotai/plugin-ai-usage`](./packages/plugins/plugin-ai-usage)           | AI token and cost usage reporting                                           |
| [`@frogbotai/plugin-api-keys`](./packages/plugins/plugin-api-keys)           | Multiple named, independently revocable API keys                            |
| [`@frogbotai/plugin-import-export`](./packages/plugins/plugin-import-export) | CSV and JSON collection import and export                                   |
| [`@frogbotai/plugin-stripe`](./packages/plugins/plugin-stripe)               | Stripe webhooks and billing sync                                            |
| [`@frogbotai/plugin-multi-tenant`](./packages/plugins/plugin-multi-tenant)   | Tenant-scoped collections and a tenant picker in the sidebar                |
| [`@frogbotai/plugin-nested-docs`](./packages/plugins/plugin-nested-docs)     | Hierarchical parent/child document trees and breadcrumbs                    |
| [`@frogbotai/plugin-redirects`](./packages/plugins/plugin-redirects)         | URL redirect management collection                                          |
| [`@frogbotai/plugin-seo`](./packages/plugins/plugin-seo)                     | SEO metadata fields and preview helpers                                     |
| [`@frogbotai/plugin-sentry`](./packages/plugins/plugin-sentry)               | Sentry error reporting integration                                          |

**Pieces (40+ Integrations & Channels)**

See [`packages/pieces`](./packages/pieces) for all 40+ native integrations, including [`@frogbotai/piece-openai`](./packages/pieces/piece-openai), [`@frogbotai/piece-slack`](./packages/pieces/piece-slack), [`@frogbotai/piece-discord`](./packages/pieces/piece-discord), [`@frogbotai/piece-linear`](./packages/pieces/piece-linear), [`@frogbotai/piece-github`](./packages/pieces/piece-github), [`@frogbotai/piece-microsoft-teams`](./packages/pieces/piece-microsoft-teams), [`@frogbotai/piece-telegram-bot`](./packages/pieces/piece-telegram-bot), [`@frogbotai/piece-gmail`](./packages/pieces/piece-gmail), [`@frogbotai/piece-google-sheets`](./packages/pieces/piece-google-sheets), [`@frogbotai/piece-notion`](./packages/pieces/piece-notion), [`@frogbotai/piece-airtable`](./packages/pieces/piece-airtable), [`@frogbotai/piece-stripe`](./packages/pieces/piece-stripe), [`@frogbotai/piece-xero`](./packages/pieces/piece-xero), and [`@frogbotai/piece-resend`](./packages/pieces/piece-resend).

**Database adapters**

| Package                                                          | Description     |
| ---------------------------------------------------------------- | --------------- |
| [`@frogbotai/db-sqlite`](./packages/db-sqlite)                   | SQLite          |
| [`@frogbotai/db-postgres`](./packages/db-postgres)               | Postgres        |
| [`@frogbotai/db-mongodb`](./packages/db-mongodb)                 | MongoDB         |
| [`@frogbotai/db-vercel-postgres`](./packages/db-vercel-postgres) | Vercel Postgres |
| [`@frogbotai/db-d1-sqlite`](./packages/db-d1-sqlite)             | Cloudflare D1   |

**Storage, KV, VM, Image & Live Preview adapters**

| Package                                                            | Description                                                                        |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| [`@frogbotai/storage-s3`](./packages/storage-s3)                   | Amazon S3                                                                          |
| [`@frogbotai/storage-r2`](./packages/storage-r2)                   | Cloudflare R2                                                                      |
| [`@frogbotai/storage-gcs`](./packages/storage-gcs)                 | Google Cloud Storage                                                               |
| [`@frogbotai/storage-azure`](./packages/storage-azure)             | Azure Blob Storage                                                                 |
| [`@frogbotai/storage-vercel-blob`](./packages/storage-vercel-blob) | Vercel Blob                                                                        |
| [`@frogbotai/kv-redis`](./packages/kv-redis)                       | Redis KV store                                                                     |
| [`@frogbotai/vm-smolvm`](./packages/vm-smolvm)                     | smolvm VMs for agents                                                              |
| [`@frogbotai/transformer-sharp`](./packages/transformer-sharp)     | Image resizing and optimization (Sharp)                                            |
| [`@frogbotai/live-preview`](./packages/live-preview)               | Live preview core (`@frogbotai/live-preview-react`, `@frogbotai/live-preview-vue`) |

</details>

## Contributing

Read [CONTRIBUTING.md](./CONTRIBUTING.md), keep changes focused, and make sure `pnpm check` and the relevant tests pass. To work on FrogBot itself:

```bash
pnpm install
pnpm build
pnpm test:unit <file>
```

Questions go to [Discord](https://discord.com/invite/JBZF7syAnU), [Issues](https://github.com/frogbotai/frogbot/issues) or [Discussions](https://github.com/frogbotai/frogbot/discussions). If FrogBot saves you a weekend, a star helps other builders find it.

## License

[MIT](./LICENSE) © Colby Gilbert

The MIT license covers the code. The FrogBot name and logos, including the files in [`.github/assets`](./.github/assets), are trademarks of FrogBot, Inc. and are not licensed under MIT.
