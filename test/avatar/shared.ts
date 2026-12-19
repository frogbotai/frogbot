import os from 'node:os';
import path from 'node:path';

import { testDatabaseName } from '../__helpers/shared/testPorts.js';

export const usersSlug = 'users';
export const membersSlug = 'members';
export const staffSlug = 'staff';
export const filesSlug = 'files';
export const staticDir = path.join(os.tmpdir(), testDatabaseName('frogbot-avatar-files'));
