const offset = Number(process.env.FROGBOT_TEST_PORT_OFFSET ?? 0);

export const usersSlug = 'users';
export const filesSlug = 'files';
export const chatsSlug = 'chats';
export const messagesSlug = 'messages';
export const assetsSlug = 'frogbot-chat-assets';
export const runsSlug = 'deep-research-runs';
export const agentSlug = 'researcher';
/** The chat model's stub: agent turns and chat titles. */
export const modelPort = offset + 3153;
/** The research model's stub, so the run's calls keep their order whatever the chat does. */
export const researchPort = offset + 3154;
/** Sources the fixture's search returns. `.invalid` never resolves, so each keeps its snippet. */
export const sources = [
  {
    url: 'https://frogs.invalid/jumps',
    title: 'How far frogs jump',
    description: 'Frogs jump 20 times their length.',
  },
  {
    url: 'https://leaps.invalid/records',
    title: 'Leap records',
    description: 'The record is 10 m.',
  },
];
