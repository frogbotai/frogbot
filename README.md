<p align="center">
  <a href="https://www.frogbot.ai"><img src="./.github/assets/frogbot-logo-square.svg" width="120" alt="FrogBot logo" /></a>
</p>

<h1 align="center">FrogBot</h1>

<p align="center"><strong>The open-source lego bricks for coding agents.</strong></p>

<p align="center">Turn vibe-coded slop into apps clients pay for.</p>

<p align="center">
  <a href="https://github.com/frogbotai/frogbot/blob/main/LICENSE"><img alt="License" src="https://img.shields.io/badge/license-MIT-green?style=flat-square" /></a>
  &nbsp;
  <a href="https://www.npmjs.com/package/frogbot"><img alt="npm" src="https://img.shields.io/npm/v/frogbot?style=flat-square" /></a>
  &nbsp;
  <a href="https://www.npmjs.com/package/frogbot"><img alt="npm downloads" src="https://img.shields.io/npm/dw/frogbot?style=flat-square" /></a>
  &nbsp;
  <a href="https://discord.com/invite/JBZF7syAnU"><img alt="Discord" src="https://img.shields.io/badge/Discord-join%20chat-5865F2?logo=discord&logoColor=white&style=flat-square" /></a>
  &nbsp;
  <img alt="Node" src="https://img.shields.io/badge/node-%E2%89%A524.22.3-brightgreen?style=flat-square" />
</p>

<hr/>

<h4 align="center">
  <a href="#start-with-a-coding-agent"><strong>Start with a coding agent</strong></a>
  &nbsp;·&nbsp;
  <a href="#templates"><strong>Templates</strong></a>
  &nbsp;·&nbsp;
  <a href="#quickstart"><strong>Quickstart</strong></a>
  &nbsp;·&nbsp;
  <a href="https://docs.frogbot.ai"><strong>Explore the Docs</strong></a>
  &nbsp;·&nbsp;
  <a href="https://discord.com/invite/JBZF7syAnU"><strong>Join the Discord</strong></a>
</h4>

<hr/>

## Start with a coding agent

Paste this into Claude Code, Cursor, Codex, or OpenCode:

```text
Install the frogbot skill from github.com/frogbotai/frogbot and help me build my first app.
```

Your agent asks what the app is for, creates it, adds sample records and a login, and starts it.

> **Coding agents:** in an empty folder, follow [skills/frogbot/reference/FIRST-APP.md](./skills/frogbot/reference/FIRST-APP.md). `create-frogbot-app` installs the [FrogBot skill](https://docs.frogbot.ai/skills/coding-agents) into the new app, so don't install it separately first.

## Templates

Start from the app closest to yours. Every template runs on SQLite, Postgres or MongoDB, and `asana` and `crm` come with sample data you load from the dashboard.

| Preview                                                                                                                  | Template                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| <img src="./docs/images/templates/asana.png" width="400" alt="The asana template's task board, grouped by status" />     | **`asana`**: a task tracker like Asana. Projects, tasks with keys such as `WEB-12` on a list, a board by status and a timeline, and a task panel with subtasks, attachments and comments.<br /><br />`npx create-frogbot-app@latest my-app --template asana` |
| <img src="./docs/images/templates/crm.png" width="400" alt="The crm template's deals board, from lead to won or lost" /> | **`crm`**: a CRM for a small sales team. Companies with logos, contacts, a deals board from lead to won or lost, a calendar of calls and meetings, and tasks.<br /><br />`npx create-frogbot-app@latest my-app --template crm`                               |
| <img src="./docs/images/templates/blank.png" width="400" alt="The blank template's dashboard" />                         | **`blank`**: users, file uploads and the admin panel, ready for your own collections.<br /><br />`npx create-frogbot-app@latest my-app --template blank`                                                                                                     |

See [Templates](https://docs.frogbot.ai/getting-started/templates) for what each one includes and how its sample data loads.

## Quickstart

You need Node.js 24.22.3 or newer. An AI provider key is optional: the CLI asks for one, and you can add it to `.env` later. Create and boot a project from a [template](#templates), or leave out `--template` and the CLI asks:

```bash
npx create-frogbot-app@latest my-app --template asana
cd my-app
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) to create your admin account, view your collections, and open **Chats** to talk to your agent. See [Installation](https://docs.frogbot.ai/getting-started/installation) for every CLI flag.

## How it works

Everything lives in one typed configuration file—database collections, Admin UI views, AI providers, tools, and agents:

```ts
// frogbot.config.ts
import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { buildConfig } from 'frogbot';
import type { Tool } from 'frogbot';
import { z } from 'zod';

const lookupDealSchema = z.object({
  dealId: z.string().describe('The deal ID to look up.'),
});

const lookupDeal: Tool<typeof lookupDealSchema> = {
  slug: 'lookup_deal',
  description: 'Fetch a deal record using the signed-in user permissions.',
  inputSchema: lookupDealSchema,
  execute: ({ dealId }, ctx) =>
    ctx.req.frogbot.findByID({
      collection: 'deals',
      id: dealId,
      req: ctx.req,
      overrideAccess: false,
    }),
};

export default buildConfig({
  secret: process.env.FROGBOT_SECRET!,
  db: sqliteAdapter({ client: { url: 'file:./frogbot.db' } }),
  collections: [
    {
      slug: 'deals',
      fields: [
        { name: 'title', type: 'text', required: true },
        {
          name: 'stage',
          type: 'select',
          options: ['lead', 'qualified', 'proposal', 'won'],
          defaultValue: 'lead',
        },
        { name: 'value', type: 'number' },
      ],
    },
  ],
  ai: {
    providers: {
      openai: {},
    },
  },
  agents: [
    {
      slug: 'assistant',
      model: 'openai/gpt-4.1-mini',
      instructions: 'You are FrogBot, a concise sales and operations assistant.',
      tools: [lookupDeal],
      access: ({ req }) => !!req.user,
    },
  ],
});
```

Boot locally with `frogbot dev`, generate end-to-end TypeScript types with `frogbot generate:types`, or put it online in one command with `npx frogbot deploy`.

## Features

- **Full data layer & Admin UI** — collections, fields, auth, access control, versions, drafts, and hooks, with instant Table, Kanban board, and Calendar views
- **Config-first AI agents** — typed [Zod](https://zod.dev) tool schemas, per-agent and per-request access control functions, and server-owned chat history
- **Automatic REST & streaming endpoints** — every agent (`POST /api/agents/:slug`) and collection (`/api/:slug`) gets instant HTTP endpoints with JSON and SSE streaming
- **Embeddable MIT AI gateway** — route to OpenAI, Anthropic, Google, and 30+ more providers through one self-hosted [AI gateway](./packages/gateway)
- **40+ native OAuth pieces & chat channels** — connect Slack, Discord, Linear, GitHub, Teams, Telegram, Gmail, Stripe, Notion, Xero, and more with managed OAuth and human-in-the-loop channel approvals
- **Durable jobs & schedules** — background queues, cron schedules, retries, and workers backed by your database
- **Single-command type generation** — `frogbot generate:types` produces end-to-end TypeScript types for your collections, agents, and pieces
- **Own & deploy anywhere** — MIT licensed; swap SQLite, Postgres, or MongoDB and S3/R2/GCS/Azure/Vercel Blob adapters anytime, or deploy in one command with `npx frogbot deploy`

## Packages

This monorepo publishes the following packages:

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

**Storage, KV, Image & Live Preview adapters**

| Package                                                            | Description                                                                        |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| [`@frogbotai/storage-s3`](./packages/storage-s3)                   | Amazon S3                                                                          |
| [`@frogbotai/storage-r2`](./packages/storage-r2)                   | Cloudflare R2                                                                      |
| [`@frogbotai/storage-gcs`](./packages/storage-gcs)                 | Google Cloud Storage                                                               |
| [`@frogbotai/storage-azure`](./packages/storage-azure)             | Azure Blob Storage                                                                 |
| [`@frogbotai/storage-vercel-blob`](./packages/storage-vercel-blob) | Vercel Blob                                                                        |
| [`@frogbotai/kv-redis`](./packages/kv-redis)                       | Redis KV store                                                                     |
| [`@frogbotai/transformer-sharp`](./packages/transformer-sharp)     | Image resizing and optimization (Sharp)                                            |
| [`@frogbotai/live-preview`](./packages/live-preview)               | Live preview core (`@frogbotai/live-preview-react`, `@frogbotai/live-preview-vue`) |

## Development

```bash
pnpm install
pnpm build
pnpm test
```

Integration tests run against real databases via Docker:

```bash
pnpm docker:start
pnpm test:int:sqlite   # or test:int:pg / test:int:mongo
```

Requires Node ≥ 24.22.3 and [pnpm](https://pnpm.io).

## Examples

[`examples/`](./examples) shows other ways to set up FrogBot, such as the smallest possible config and Tailwind CSS in admin components.

## Contributing

Contributions are welcome! Read [CONTRIBUTING.md](./CONTRIBUTING.md) before opening a PR, keep changes focused, and make sure `pnpm check` and relevant tests pass.

## Need help?

- [Documentation](https://docs.frogbot.ai)
- [Discord](https://discord.com/invite/JBZF7syAnU)
- [GitHub Issues](https://github.com/frogbotai/frogbot/issues)
- [GitHub Discussions](https://github.com/frogbotai/frogbot/discussions)

## License

[MIT](./LICENSE) © Colby Gilbert

The MIT license covers the code. The FrogBot name and logos, including the files in [`.github/assets`](./.github/assets), are trademarks of FrogBot, Inc. and are not licensed under MIT.
