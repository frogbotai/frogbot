import { fileURLToPath } from 'node:url';

export const databasePath = fileURLToPath(new URL('./record-tools.db', import.meta.url));

export const agentSlug = 'assistant';
export const tasksSlug = 'record-tasks';
export const usersSlug = 'record-users';

export type Role = 'editor' | 'viewer';

export type RecordUser = { id: number | string; email: string; role: Role; team: string };

export type RecordTask = {
  id: number | string;
  title: string;
  status?: string | null;
  budget?: number | null;
  team: string;
};
