import os from 'node:os';
import path from 'node:path';

export const filesDir = path.join(os.tmpdir(), 'frogbot-template-asana-files');

export const importsDir = path.join(os.tmpdir(), 'frogbot-template-asana-imports');

export const ownerCredentials = {
  email: 'owner@frogbot.local',
  password: 'frogbot-owner',
};
