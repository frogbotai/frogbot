const offset = Number(process.env.FROGBOT_TEST_PORT_OFFSET ?? 0);

export const usersSlug = 'users';
export const chatsSlug = 'chats';
export const messagesSlug = 'messages';
export const assetsSlug = 'frogbot-chat-assets';
export const agentSlug = 'designer';
export const notesSlug = 'notes';
/** The chat model's stub. */
export const modelPort = offset + 3159;
/** The image model's stub. */
export const imagePort = offset + 3160;
/** The video model's stub, an xAI-shaped video API. */
export const videoPort = offset + 3161;
