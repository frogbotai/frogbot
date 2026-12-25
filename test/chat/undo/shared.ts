import { fileURLToPath } from 'node:url';

export const databasePath = fileURLToPath(new URL('./chat-undo.db', import.meta.url));

export const usersSlug = 'undo-users';
export const chatsSlug = 'undo-chats';
export const messagesSlug = 'messages';
export const dealsSlug = 'undo-deals';
export const accountsSlug = 'undo-accounts';
export const agentSlug = 'closer';

/** Switches the tests flip to make the next save fail, or a field or record unreadable. */
export const switches: {
  failHook: boolean;
  failValidation: boolean;
  hideAmount: boolean;
  lockStage: boolean;
  readOwner: string | undefined;
} = {
  failHook: false,
  failValidation: false,
  hideAmount: false,
  lockStage: false,
  readOwner: undefined,
};
