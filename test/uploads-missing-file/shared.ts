import { tmpdir } from 'node:os';
import path from 'node:path';

export const usersSlug = 'users';
export const localSlug = 'media';
export const adaptedSlug = 'adapted';
export const mixedSlug = 'mixed';

export const uploadsRoot = path.join(tmpdir(), 'frogbot-uploads-missing-file');
export const adapterBody = 'served by the adapter';
