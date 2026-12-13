import type { Access, CollectionConfig, Field, Where } from 'frogbot';
import { toPayloadRequest } from 'frogbot/internal';

const STATUSES = ['working', 'needs-you', 'done', 'failed'] as const;

const notAgent: Where = {
  or: [{ 'agent.slug': { exists: false } }, { 'agent.slug': { equals: null } }],
};

const agentField: Field = {
  name: 'agent',
  type: 'group',
  access: { create: () => false, update: () => false },
  admin: { hidden: true },
  fields: [
    { name: 'slug', type: 'text', index: true },
    { name: 'name', type: 'text' },
    { name: 'chat', type: 'text', index: true },
    {
      name: 'link',
      type: 'text',
      virtual: true,
      hooks: {
        afterRead: [
          ({ req, siblingData }) => {
            const chat = (siblingData as { chat?: unknown } | undefined)?.chat;
            const config = req.frogbot.config.chat;

            if (typeof chat !== 'string' || !chat || !config.enabled) return null;

            const admin = toPayloadRequest(req).payload.config.routes.admin;

            return `${admin === '/' ? '' : admin}/collections/${config.chatsSlug}/${chat}`;
          },
        ],
      },
    },
    { name: 'message', type: 'text' },
    { name: 'status', type: 'select', index: true, options: [...STATUSES] },
  ],
};

function withoutAnswers(update: Access | undefined): Access {
  return async (args) => {
    const allowed = update ? await update(args) : Boolean(args.req.user);

    if (!allowed) return false;

    return allowed === true ? notAgent : { and: [allowed, notAgent] };
  };
}

/**
 * The comments collection with the `agent` group an answer comment carries, and an update rule
 * that keeps answers the agent's: nobody edits one through the API, whatever the app allows on
 * other comments.
 */
export function withAnswerField(collection: CollectionConfig): CollectionConfig {
  return {
    ...collection,
    access: { ...collection.access, update: withoutAnswers(collection.access?.update) },
    fields: [...collection.fields, agentField],
  };
}
