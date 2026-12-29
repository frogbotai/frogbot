import type { CollectionConfig } from '../../collections/config/types.js';

export const CHAT_TURNS_SLUG = 'frogbot-chat-turns';

/**
 * The chat turn rows. With `jobs`, set when some turn can run as a job, each row also names the
 * job running its turn, counts the times the turn resumed, and lists the tool calls that started
 * since the reply was last saved and the turn ids it resumed from.
 */
export function defaultChatTurnsCollection({
  jobs = false,
}: { jobs?: boolean } = {}): CollectionConfig {
  return {
    slug: CHAT_TURNS_SLUG,
    versions: false,
    authorship: false,
    custom: { frogbot: { internal: true } },
    typescript: { interface: 'FrogBotChatTurn' },
    admin: { hidden: true },
    graphQL: false,
    access: {
      create: () => false,
      read: () => false,
      update: () => false,
      delete: () => false,
    },
    fields: [
      { name: 'id', type: 'text', required: true },
      {
        name: 'state',
        type: 'select',
        options: ['idle', 'running', 'awaiting'],
        required: true,
        defaultValue: 'idle',
      },
      { name: 'attempt', type: 'text' },
      { name: 'leaseUntil', type: 'date' },
      { name: 'stopRequestedAt', type: 'date' },
      ...(jobs
        ? ([
            { name: 'job', type: 'text' },
            { name: 'resumes', type: 'number', defaultValue: 0 },
            { name: 'startedCalls', type: 'json' },
            { name: 'resumedFrom', type: 'json' },
          ] as const)
        : []),
    ],
  };
}
