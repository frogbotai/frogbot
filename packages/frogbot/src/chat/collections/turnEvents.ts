import type { CollectionConfig } from '../../collections/config/types.js';

export const CHAT_TURN_EVENTS_SLUG = 'frogbot-chat-turn-events';

export function defaultChatTurnEventsCollection(): CollectionConfig {
  return {
    slug: CHAT_TURN_EVENTS_SLUG,
    versions: false,
    authorship: false,
    custom: { frogbot: { internal: true } },
    typescript: { interface: 'FrogBotChatTurnEvent' },
    admin: { hidden: true },
    graphQL: false,
    access: {
      create: () => false,
      read: () => false,
      update: () => false,
      delete: () => false,
    },
    indexes: [{ fields: ['chat', 'messageId', 'seq'], unique: true }],
    fields: [
      { name: 'chat', type: 'text', required: true, index: true },
      { name: 'messageId', type: 'text', required: true },
      { name: 'turnId', type: 'text', required: true, index: true },
      { name: 'seq', type: 'number', required: true },
      {
        name: 'chunks',
        type: 'json',
        required: true,
        jsonSchema: [() => ({ tsType: "import('frogbot').UIMessageChunk[]" })],
      },
    ],
  };
}
