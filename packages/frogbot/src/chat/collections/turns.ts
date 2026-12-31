import type { CollectionConfig } from '../../collections/config/types.js';

export const CHAT_TURNS_SLUG = 'frogbot-chat-turns';

/**
 * The chat turn rows. With `jobs`, set when some turn can run as a job, each row also names the
 * job running its turn, counts the times the turn resumed, and lists the tool calls that started
 * since the reply was last saved and the turn ids it resumed from. With `threads`, set when some
 * agent has `coordinator`, it counts the turns its chat ran on its own for thread results since a
 * person last wrote, names the turn it last counted, says whether a Stop holds those results, and
 * marks a chat that is only being compacted. A thread's row holds the ends its parent has yet to hear.
 */
export function defaultChatTurnsCollection({
  jobs = false,
  threads = false,
}: { jobs?: boolean; threads?: boolean } = {}): CollectionConfig {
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
      ...(threads
        ? ([
            { name: 'threadWakes', type: 'number', defaultValue: 0 },
            { name: 'threadsHeld', type: 'checkbox', defaultValue: false },
            { name: 'wakeTurn', type: 'text' },
            { name: 'compacting', type: 'checkbox', defaultValue: false },
            { name: 'threadEnds', type: 'json' },
            { name: 'threadEndsVersion', type: 'text', index: true },
          ] as const)
        : []),
    ],
  };
}
