import { type AgentEnvironment, type Field, frogbotError, type FrogBotRequest } from 'frogbot';
import { z } from 'zod';

import { validateEnvironment } from '../config.js';
import { resolveRepositories } from '../repositories.js';
import type { Environment } from '../types.js';
import { asEnvironment, editable, resolveSavedEnvironment } from './store.js';
import { keySchema, parse } from './validation.js';

const prefix = 'workspace:';
const schema = z.strictObject({
  environmentKey: keySchema,
  repositories: z.array(
    z.strictObject({
      url: z.string(),
      branch: z.string().optional(),
      directory: z.string().optional(),
    }),
  ),
});

type Selection = z.infer<typeof schema>;

function compose(environment: Environment, selection: Selection, name: string): Environment {
  const { repo: _repo, ...base } = environment;

  return { ...base, name, repositories: selection.repositories };
}

/** Pin one saved environment revision and its checkouts on a chat. Never copy secrets into chats. */
export function workspaceField(): Field {
  return {
    name: 'workspace',
    type: 'json',
    admin: { hidden: true },
    access: { update: () => false },
    hooks: {
      beforeChange: [
        async ({ operation, value, previousValue, req }) => {
          if (operation === 'update') return previousValue;
          if (value == null) return;
          const selection = parse(schema, value);
          const row = await editable(req, selection.environmentKey);
          const machine = asEnvironment(req, row);

          try {
            selection.repositories = resolveRepositories(selection.repositories);
            validateEnvironment(compose(machine, selection, selection.environmentKey));
          } catch (error) {
            throw frogbotError(
              'request.invalid',
              error instanceof Error ? error.message : 'Check the workspace.',
            );
          }

          return selection;
        },
      ],
    },
  };
}

async function readWorkspace(req: FrogBotRequest, id: number | string) {
  const chat = req.frogbot.config.chat;
  if (!chat.enabled || !req.user) throw frogbotError('auth.forbidden');

  const doc = await req.frogbot.findByID({
    collection: chat.chatsSlug,
    id,
    req,
    depth: 0,
    overrideAccess: false,
    disableErrors: true,
  });

  if (!doc) throw frogbotError('doc.not-found', 'Chat unavailable.');

  return doc.workspace == null ? undefined : parse(schema, doc.workspace);
}

/** Resolve the selection on a chat, or the app's default when the user skipped the picker. */
export function workspaceEnvironment(fallback: string): AgentEnvironment {
  return async ({ req, chatId }) =>
    (await readWorkspace(req, chatId)) ? prefix + chatId : fallback;
}

/** Resolve as the VM owner on every cold start, including after a server restart. */
export async function resolveWorkspace({ name, req }: { name: string; req: FrogBotRequest }) {
  if (!name.startsWith(prefix)) return resolveSavedEnvironment({ name, req });

  const selection = await readWorkspace(req, name.slice(prefix.length));
  if (!selection) return;
  const saved = await resolveSavedEnvironment({ name: selection.environmentKey, req });
  if (saved) return compose(saved, selection, name);
}
