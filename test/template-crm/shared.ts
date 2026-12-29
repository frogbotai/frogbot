import os from 'node:os';
import path from 'node:path';

export const mediaDir = path.join(os.tmpdir(), 'frogbot-template-crm-media');

export const importsDir = path.join(os.tmpdir(), 'frogbot-template-crm-imports');

export const ownerCredentials = {
  email: 'owner@frogbot.local',
  password: 'frogbot-owner',
};
