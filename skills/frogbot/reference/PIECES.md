# Pieces

Docs: https://docs.frogbot.ai/pieces/overview, https://docs.frogbot.ai/pieces/index, and https://docs.frogbot.ai/pieces/triggers

Pieces package reusable actions, triggers, authentication, and service clients. Import authoring APIs from `frogbot/pieces` and installed factories from their piece package.

## Use a piece

Create each piece instance once, in its own file under `src/pieces/<piece>.ts`, and import it from there into every agent, plugin, job and config that uses it. Never create one inside the agent or job that first needs it: the next user then imports it from that agent's file or creates a second instance.

```ts
// src/pieces/gmail.ts
import { createGmail } from '@frogbotai/piece-gmail';

export const gmail = createGmail({
  oauth: {
    clientId: process.env.GOOGLE_CLIENT_ID!,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
  },
});
```

A factory accepts an optional instance `slug`, static `auth`, OAuth app credentials when the definition has an OAuth recipe, and fields declared by its `options` schema. Actions become methods on the instance. They parse input, resolve the request-scoped client, run the action, and parse a declared output. The following uses `const piece = createExample({})` from the authoring example below and an authenticated `req` with an active connection for that instance.

```ts
const result = await piece.lookup({
  input: { id: '123' },
  req,
});
```

Pass a request when credentials may come from the signed-in user's connection. Static-auth pieces can use their configured credential when no user connection exists.

## Give an agent piece tools

Each action of a piece instance is a tool, and so is the whole instance: put either straight into an agent's `tools`. The tool's slug is the instance slug and the action joined by `_`, so `gmail.send` is `gmail_send`. Spread an action to change it for one agent. This whole file is an agent that searches Gmail with the instance from `src/pieces/gmail.ts` and asks before each send:

```ts
// src/agents/inboxAssistant.ts
import type { AgentConfig } from 'frogbot';

import { gmail } from '../pieces/gmail';

export const inboxAssistant: AgentConfig = {
  slug: 'inbox-assistant',
  instructions: 'Find emails and write replies. Send only what the user asks you to send.',
  tools: [gmail.searchEmails, { ...gmail.send, approval: 'ask' }],
};
```

Register it in `frogbot.config.ts`, and add `connections` when users link their own Gmail account ([Connections](https://raw.githubusercontent.com/frogbotai/frogbot/main/skills/frogbot/reference/CONNECTIONS.md)):

```ts
import { inboxAssistant } from './agents/inboxAssistant';

const agents: FrogBotConfig['agents'] = [general(), inboxAssistant];
```

## Author a piece

Create the piece's typed helpers once, in `src/define.ts`:

```ts
import { createPieceHelpers } from 'frogbot/pieces';

export type ExampleClient = { token: string };

export const { defineAction } = createPieceHelpers<ExampleClient>();
```

Wrap each action in `defineAction`, then pass it to `definePiece` in `src/index.ts`:

```ts
import { definePiece } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from './define.js';

const auth = z.object({ token: z.string().min(1) });

const lookup = defineAction({
  slug: 'lookup',
  description: 'Look up an item',
  input: z.object({ id: z.string() }),
  output: z.object({ id: z.string() }),
  async run({ client, input }) {
    const response = await fetch(`https://api.example.com/items/${input.id}`, {
      headers: { authorization: `Bearer ${client.token}` },
    });

    return response.json();
  },
});

export const createExample = definePiece({
  slug: 'example',
  label: 'Example',
  auth,
  client: ({ auth: credential }) => ({ token: auth.parse(credential).token }),
  actions: [lookup],
});
```

`run` receives `{ input, client, options, req, signal, overrideAccess, instanceSlug }`. Pass `signal` to every vendor call, so stopping the run stops it. `overrideAccess` is the agent run's trust flag (`false` when a person chats, `true` on schedules); forward it to every Local API call, such as `req.frogbot.create` for a file, instead of hard-coding one.

`defineAction` also takes `approval` (`'ask'`, `'required'`, or a function of `{ input, req, agent, tool }`) when a person should approve each call; see [tool approval](https://docs.frogbot.ai/chat/tool-approval). An app sets or changes it per agent by spreading the action, `{ ...gmail.send, approval: 'ask' }`: a spread keeps `execute` and the connection, and replaces the piece's tool with the same slug.

`defineAction` types `run` and `options` callbacks with the piece's client and the parsed input, and keeps the slug literal so `piece.lookup` accepts only its own input. Pass the options type second when the piece has an `options` schema, for example `createPieceHelpers<ExampleClient, ExampleOptions>()`. Wrap triggers in `defineAppTrigger`, `definePollingTrigger`, or `defineWebhookTrigger` from the same call; a webhook trigger's `state` is inferred from `onEnable`. Callbacks written directly in `definePiece`, such as `client`, still receive `unknown` values; parse them with the declared schemas.

On TypeScript 6, a `run()` with no parameters is checked before `output` is inferred, so a literal it returns widens to `string` and fails a `z.literal` output. Add `as const` to the literal:

```ts
output: z.object({ status: z.literal('expired') }),
run() { return Promise.resolve({ events: [{ status: 'expired' as const }] }); },
```

| Capability         | Definition field                                       |
| ------------------ | ------------------------------------------------------ |
| Static credentials | `auth` schema and `client`                             |
| OAuth              | `oauth` recipe plus `auth` and `client`                |
| Actions            | `actions`                                              |
| Triggers           | `triggers` with `app`, `polling`, or `webhook` type    |
| Email              | `email.send`                                           |
| Webhook handling   | `webhook.verify`, `webhook.handshake`, `webhook.parse` |
| Chat identity      | `channel.adapter` and `channel.identity`               |

Piece and instance slugs must be URL-safe. Action and trigger slugs must be valid JavaScript method names, unique, and not reserved. OAuth recipes require HTTP authorization and token URLs, an auth schema, and non-empty scope strings.

An OAuth instance is eligible for interactive sign-in only when its recipe defines `account` and the factory receives OAuth app credentials. `account` may return an email only after the provider has verified it.

## Trigger lifecycle

Mount an instance's trigger reference in an agent's `triggers` array, then register the agent. Use `AgentConfig<typeof instance.triggers.triggerName>` to infer handler events from the trigger schema. Distinct instances need unique slugs.

| Type      | Default callback route                            | Lifecycle                                                                                                                                                             |
| --------- | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `webhook` | `/api/webhooks/<instance-slug>/<subscription-id>` | Set `serverURL`. Boot reconciliation calls `onEnable` with the generated `webhookUrl`, persists its returned state, and supplies that state to `run` and `onDisable`. |
| `app`     | `/api/webhooks/<instance-slug>`                   | Register the URL with the provider. `webhook.parse` selects the declared event; no provider-subscription lifecycle runs.                                              |
| `polling` | None                                              | No `serverURL`. Each mount polls on its own jobs-queue schedule (mount `schedule`, else the trigger's, else every 5 minutes); the first poll only stores a cursor.    |

The configured `routes.api` replaces `/api`. Automatic subscription renewal is not implemented. Webhook definitions require `onEnable` and `onDisable`; configure credentials that boot-time server requests can resolve. Reconciliation reuses unchanged subscriptions, replaces changed input, and cleans up removed mounts. Keep an instance and its credentials available while removing its subscriptions: missing cleanup credentials leave a retained ledger entry and warning.

If provider registration succeeds but saving state fails, FrogBot attempts cleanup. Pending cleanup or unresolved registration is retained for recovery rather than blindly registering a duplicate. A process crash before state is persisted can still require manual provider cleanup.

### Manage mounted subscriptions

Use these helpers only in trusted server code with an initialized instance. `mount` contains the existing agent slug, instance slug, and webhook trigger slug; optional `input` replaces the mount's input after schema validation. `enable` cannot create an undeclared trigger mount. `list` includes pending/error entries. Disable a returned subscription when provider cleanup is intended:

```ts
import type { FrogBotInstance, Subscription, SubscriptionEnableProps } from 'frogbot';

export async function enableMountedTrigger({
  frogbot,
  mount,
}: {
  frogbot: FrogBotInstance;
  mount: SubscriptionEnableProps;
}) {
  const subscription = await frogbot.triggers.enable(mount);
  const subscriptions = await frogbot.triggers.list();

  return { subscription, subscriptions };
}

export async function disableMountedTrigger({
  frogbot,
  subscription,
}: {
  frogbot: FrogBotInstance;
  subscription: Subscription;
}) {
  await frogbot.triggers.disable(subscription.id);
}
```

Disabling a missing ID is a no-op. Cleanup failures reject and retain the ledger entry. Runtime changes do not edit the application config: the next boot restores declarative input and re-enables mounts that remain configured.

### Delivery and workers

Configure `webhook.verify` for provider authentication; a failed check returns `401` before events are queued. Check a signature with `hmacMatches({ secret, body, signature, encoding })` from `frogbot/pieces`. Each emitted event requires `{ dedupeKey, data }`; without a delivery ID from the provider, use `payloadDedupeKey(payload)`. Agent handlers receive `data` and `req.context.trigger` with the agent, instance, and trigger slugs. Dedupe lasts 24 hours per recipient. Enqueue and dedupe persistence are separate, so handler side effects must tolerate duplicate delivery. The generated trigger task does not configure automatic handler retries.

Mounted triggers add an all-queues autorun entry every minute. For dedicated workers, use the execution guard and queue coverage described in [Jobs](https://raw.githubusercontent.com/frogbotai/frogbot/main/skills/frogbot/reference/JOBS.md#run-workers).
