# FrogBot Gateway Template

One AI API and chat for your whole team. Every person gets their own API keys, a model list and a
monthly budget, and the app logs every call. Clients talk to it as they would to OpenAI or
Anthropic, and the provider keys never leave the server.

| Who     | Can                                                                                                                        |
| ------- | -------------------------------------------------------------------------------------------------------------------------- |
| `admin` | Add and remove people, make someone an admin, set each person's models and budget, see and revoke every key, see all usage |
| `user`  | Chat, create and revoke their own API keys, and see their own usage. Can't add people or raise their own limits            |

The first person to sign up is an admin. Everyone an admin adds is a user. An API key can do
whatever its owner can, so scripts and MCP clients stay useful, but it can't change a password or
email, so a leaked key can't take over its owner's sign-in. An admin's key can still add admins:
give admins' keys an expiry.

## Quick Start

The template runs on PostgreSQL. Start one locally if you don't have one:

```bash
docker run -d --name gateway-db -p 5432:5432 -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=gateway postgres:17
```

`create-frogbot-app` already wrote a `.env` with a generated `FROGBOT_SECRET`, a `DATABASE_URL` and
the provider you picked. If you skipped the key, set it in `.env` now, for example
`AWS_BEARER_TOKEN_BEDROCK=...` for Bedrock. Then start the app. Any package manager works.

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) and create your admin account. You land in the
chat. **Connect a client** in the sidebar shows the base URL, the default model and a `curl` example.

1. Open **API Keys** and click **Create API key**. Copy the key: it is shown once.
2. Call the gateway with it:

```bash
curl http://localhost:3000/api/v1/chat/completions \
  -H "Authorization: Bearer $FROGBOT_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model": "<default model>", "messages": [{"role": "user", "content": "Hello"}]}'
```

`GET /api/v1/models` lists the models your key may use. Model IDs are `<provider>/<model>`; the
**Connect a client** page shows the default one.

The app checks its settings when it starts (`src/env.ts`). A missing or malformed one, such as an S3
access key without its secret, stops it with a list of everything to fix.

## Add people

Open **Users** and click **Create New**. Give the person an email, a placeholder password, and
optionally a model list and a **Monthly Budget (USD)**. Leave both empty for every model and no
limit. Change **Roles** to `admin` to let them manage people too.

The app emails them a link to set their own password, valid for two days. Without email set up, the
email is written to the server log instead.

On Dojo (`npx frogbot deploy`), whoever deploys the app is its first admin, and the login page
gets **Continue with Dojo**. Add each person in **Users** with their email; they sign in with that
button, no password needed. See [Sign in with Dojo](https://docs.frogbot.ai/plugins/dojo#sign-in-with-dojo).

## Point a client at it

| Client                | Base URL                       | Key header                    |
| --------------------- | ------------------------------ | ----------------------------- |
| OpenAI SDK, LangChain | `http://localhost:3000/api/v1` | `Authorization: Bearer <key>` |
| Anthropic SDK         | `http://localhost:3000/api`    | `x-api-key: <key>`            |
| opencode              | `http://localhost:3000/api/v1` | `apiKey` in `opencode.json`   |

For opencode, add the gateway as a provider in `opencode.json`:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "provider": {
    "frogbot": {
      "npm": "@ai-sdk/openai-compatible",
      "name": "FrogBot Gateway",
      "options": {
        "baseURL": "http://localhost:3000/api/v1",
        "apiKey": "{env:FROGBOT_API_KEY}"
      },
      "models": {
        "<default model>": { "name": "Default model" }
      }
    }
  }
}
```

The gateway serves the OpenAI Chat Completions, Responses, Embeddings, Images, Speech and
Transcriptions routes and the Anthropic Messages route. See
[Call over HTTP](https://docs.frogbot.ai/ai/overview#call-over-http).

## Providers and models

`ai.providers` in `src/frogbot.config.ts` lists Bedrock, OpenAI and Anthropic, each with the models
the app may call. Set the keys for the ones you use in `.env`; calls to a provider without a key
fail with a message naming the missing variable. Bedrock uses `us.` inference profiles where AWS
offers them, and signs in with `AWS_BEARER_TOKEN_BEDROCK`, AWS keys, a profile or an IAM role.

`ai.defaultModel` is the cheap model the chat starts on and clients get when they ask for no model.
Admins narrow each person's models in **Users**.

The model lists are part of the database schema, so after you change one, run
`npm run migrate:create` (see [Migrations](#migrations)). See
[Configure providers](https://docs.frogbot.ai/ai/overview#configure-providers) for more providers,
including your own OpenAI-compatible servers.

## API key prefix

Keys look like `gate_…`, set by `tokenPrefix: 'gate'` in `src/frogbot.config.ts`, so people and
secret scanners can tell them apart from other keys. Pick your own short prefix before you hand out
keys: only keys with the current prefix sign in.

## Chat attachments

Files people attach in chat are saved on the server's disk until you set `S3_BUCKET`. Then they go
to that bucket, which should stay private: the app serves each file itself after checking who may
see it. Set `S3_REGION`, and `S3_ENDPOINT` for S3-compatible storage such as Cloudflare R2 or MinIO
(MinIO usually also needs `S3_FORCE_PATH_STYLE=true`).
Set `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` together, or neither to use the AWS default
credential chain (an IAM role, for example). The credentials need `s3:GetObject`, `s3:PutObject` and
`s3:DeleteObject` on the bucket.

## Email

Invites and password resets are sent with [Resend](https://resend.com) once `RESEND_API_KEY`,
`EMAIL_FROM` (a sender on a domain you verified there) and `SERVER_URL` (the app's public URL, used
in the links) are set. See [Email](https://docs.frogbot.ai/email/overview).

## Migrations

In development, `npm run dev` updates the database to match the config as you edit. Production
changes only through the migrations in `src/migrations/`, which you commit:

1. After a change to collections, fields or model lists, run `npm run migrate:create <name>` and
   commit the new files.
2. Before each rollout, apply them once: `npm run migrate`, or run the production image with
   `MIGRATE_ONLY=true`. In that mode the container applies the pending migrations and exits with
   `0`, or `1` if one fails, instead of serving. Run it as a one-off job (a Kubernetes `Job`, an ECS
   task, a Fly release command) and start the new version only after it succeeds.

The app never migrates on boot, so replicas starting together never race to change the schema. Keep
`npm run dev` off the production database: its schema changes make `MIGRATE_ONLY` stop with exit
code `1` until you run `npm run migrate -- --yes` once.

On Dojo (`npx frogbot deploy`), Dojo updates the schema itself on every deploy, so skip these steps
there, and don't point a self-hosted copy at a Dojo database.

## Deploy

Put it online on Dojo with `npx frogbot deploy`, or build the included `Dockerfile` and run it
anywhere with the migration job above; see [Deployment](https://docs.frogbot.ai/deployment/overview). Sign up yourself before you share the
URL: on an empty app, the first person to sign up becomes the admin.

To run two or more replicas behind a load balancer:

- Give every replica the same `FROGBOT_SECRET` and `DATABASE_URL`, and set `SERVER_URL`.
- Use `GET /api/health` as the readiness probe. It answers `200` once the app can reach the
  database, and `503` otherwise.
- Set `S3_BUCKET`. Files on one replica's disk are missing on the others, and lost when it's
  replaced.
- Run migrations as the one-off job above, never from each replica.

## Make it yours

The app's name in browser tabs comes from `admin.meta.titleSuffix` in `src/frogbot.config.ts`. To
swap the logo and favicon, set `admin.components.graphics.Logo` and `Icon` to your own components and
`admin.meta.icons` to your favicon. See [Admin](https://docs.frogbot.ai/admin/overview).

## Project layout

| Path                           | Description                                                         |
| ------------------------------ | ------------------------------------------------------------------- |
| `src/frogbot.config.ts`        | Database, providers, storage, email, plugins and the sidebar        |
| `src/env.ts`                   | Every setting the app reads, checked at startup                     |
| `src/roles.ts`                 | Who can do what: the `admin` and `user` roles and every access rule |
| `src/invites.ts`               | The email a new person gets to set their password                   |
| `src/agents/assistant.ts`      | The chat on the home screen                                         |
| `src/collections/Users.ts`     | People, with the model list and budget only admins set              |
| `src/collections/UsageLogs.ts` | The log of every AI call, which users see only their own rows of    |
| `src/components/`              | The **Connect a client** page                                       |
| `src/migrations/`              | The database migrations production runs                             |
| `src/instrumentation.ts`       | The `MIGRATE_ONLY=true` mode                                        |
| `src/app/(frogbot)/api/v1/`    | The gateway route (owned by FrogBot, safe to leave alone)           |

The plugins that do the work:

- [API keys](https://docs.frogbot.ai/plugins/api-keys): named keys per person, each revocable,
  with an optional expiry.
- [Roles](https://docs.frogbot.ai/plugins/roles): the `admin` and `user` roles.
- [AI policy](https://docs.frogbot.ai/plugins/ai-policy): each person's models and monthly budget,
  and a model list and cap per key inside the owner's.
- [AI usage](https://docs.frogbot.ai/plugins/ai-usage): the **Usage** page in settings, by model,
  person and key.

## Scripts

| Script               | Description                                        |
| -------------------- | -------------------------------------------------- |
| `dev`                | Start the Next.js dev server (`frogbot dev`)       |
| `build`              | Production build (`next build`)                    |
| `start`              | Serve the production build (`frogbot start`)       |
| `migrate`            | Apply pending migrations                           |
| `migrate:create`     | Write a migration for your latest changes          |
| `generate:types`     | Regenerate `src/frogbot-types.ts` from this config |
| `generate:importmap` | Regenerate `src/app/(frogbot)/importMap.js`        |
| `format`             | Format the project with Prettier                   |
| `typecheck`          | Type-check the project                             |
