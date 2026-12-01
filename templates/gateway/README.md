# FrogBot Gateway Template

One AI API for your whole team. Every person gets their own API keys, a model list and a monthly
budget, and the app logs every call. Clients talk to it as they would to OpenAI or Anthropic, and
the provider keys never leave the server.

| Who     | Can                                                                                                                        |
| ------- | -------------------------------------------------------------------------------------------------------------------------- |
| `admin` | Add and remove people, make someone an admin, set each person's models and budget, see and revoke every key, see all usage |
| `user`  | Create and revoke their own API keys, chat, and see their own usage. Can't add people or raise their own limits            |

The first person to sign up is an admin. Everyone an admin adds is a user.

## Quick Start

`create-frogbot-app` already wrote a `.env` with a generated `FROGBOT_SECRET` and the provider you
picked. If you skipped the key, set it in `.env` now, for example `AWS_BEARER_TOKEN_BEDROCK=...`
and `AWS_REGION=us-east-1` for Bedrock. Then start the app. Any package manager works.

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) and create your admin account. The dashboard's
**Connect a client** card shows the base URL, the default model and a `curl` example.

1. Open **API Keys** and click **Create API key**. Copy the key: it is shown once.
2. Call the gateway with it:

```bash
curl http://localhost:3000/api/v1/chat/completions \
  -H "Authorization: Bearer $FROGBOT_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model": "<default model>", "messages": [{"role": "user", "content": "Hello"}]}'
```

`GET /api/v1/models` lists the models your key may use. Model IDs are `<provider>/<model>`, such as
`bedrock/global.anthropic.claude-haiku-4-5-20251001-v1:0`.

To keep the app running in the background while you or a coding agent edit it, run
`npx frogbot up` instead. It serves a production build that rebuilds on every save and prints its
URL; `npx frogbot down` stops it.

## Add people

Open **Users** and click **Create New**. Give the person an email and a password, and optionally a
model list and a **Monthly Budget (USD)**. Leave both empty for every model and no limit. Change
**Roles** to `admin` to let them manage people too.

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
        "bedrock/global.anthropic.claude-haiku-4-5-20251001-v1:0": {
          "name": "Claude Haiku 4.5 (Bedrock)"
        }
      }
    }
  }
}
```

The gateway serves the OpenAI Chat Completions, Responses, Embeddings, Images, Speech and
Transcriptions routes and the Anthropic Messages route. See
[Call over HTTP](https://docs.frogbot.ai/ai/overview#call-over-http).

## Add providers

Add more providers under `ai.providers` in `src/frogbot.config.ts`. Each one reads its key from the
environment, and its models appear under its prefix:

```ts
ai: {
  defaultModel: 'bedrock/global.anthropic.claude-haiku-4-5-20251001-v1:0',
  providers: {
    bedrock: { region: process.env.AWS_REGION || 'us-east-1' },
    anthropic: true, // ANTHROPIC_API_KEY, models as anthropic/...
    openai: true, // OPENAI_API_KEY, models as openai/...
    // Your own GPUs: any OpenAI-compatible server, such as vLLM, TGI or Ollama.
    'gpu-cluster': {
      type: 'openai-compatible',
      baseUrl: 'https://inference.internal.example.com/v1',
      apiKey: process.env.GPU_INFERENCE_API_KEY,
      models: [{ id: 'llama-3.3-70b', mode: 'chat' }],
    },
  },
},
```

Bedrock also signs in with `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`, an AWS profile, or an
IAM role, when `AWS_BEARER_TOKEN_BEDROCK` is empty. See
[Configure providers](https://docs.frogbot.ai/ai/overview#configure-providers).

## Project layout

| Path                           | Description                                                         |
| ------------------------------ | ------------------------------------------------------------------- |
| `src/frogbot.config.ts`        | Providers, plugins and the dashboard                                |
| `src/roles.ts`                 | Who can do what: the `admin` and `user` roles and every access rule |
| `src/collections/Users.ts`     | People, with the model list and budget only admins set              |
| `src/collections/UsageLogs.ts` | The log of every AI call, which users see only their own rows of    |
| `src/components/`              | The dashboard's **Connect a client** card                           |
| `src/app/(frogbot)/api/v1/`    | The gateway route (owned by FrogBot, safe to leave alone)           |

The plugins that do the work:

- [API keys](https://docs.frogbot.ai/plugins/api-keys): named keys per person, each revocable,
  with an optional expiry.
- [Roles](https://docs.frogbot.ai/plugins/roles): the `admin` and `user` roles.
- [AI policy](https://docs.frogbot.ai/plugins/ai-policy): each person's models and monthly budget,
  and a model list and cap per key inside the owner's.
- [AI usage](https://docs.frogbot.ai/plugins/ai-usage): the **Usage** page in settings, by model,
  person and key.

## Deploy

Put it online with `npx frogbot deploy`, or run the included `Dockerfile` anywhere; see
[Deployment](https://docs.frogbot.ai/deployment/overview). Sign up yourself before you share the
URL: on an empty app, the first person to sign up becomes the admin.

## Scripts

| Script               | Description                                        |
| -------------------- | -------------------------------------------------- |
| `dev`                | Start the Next.js dev server (`frogbot dev`)       |
| `build`              | Production build (`next build`)                    |
| `start`              | Serve the production build (`frogbot start`)       |
| `generate:types`     | Regenerate `src/frogbot-types.ts` from this config |
| `generate:importmap` | Regenerate `src/app/(frogbot)/importMap.js`        |
| `format`             | Format the project with Prettier                   |
| `typecheck`          | Type-check the project                             |
