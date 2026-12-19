import { fileURLToPath } from 'node:url';

export const databasePath = fileURLToPath(new URL('./record-tools.db', import.meta.url));

export const agentSlug = 'assistant';
export const tasksSlug = 'record-tasks';
export const usersSlug = 'record-users';
export const notesSlug = 'record-notes';
export const postsSlug = 'record-posts';
export const dealsSlug = 'record-deals';

export type Role = 'editor' | 'viewer';
