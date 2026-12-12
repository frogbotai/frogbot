import os from 'node:os';
import path from 'node:path';

export const filesDir = path.join(os.tmpdir(), 'frogbot-template-agency-files');

export const mediaDir = path.join(os.tmpdir(), 'frogbot-template-agency-media');

export const importsDir = path.join(os.tmpdir(), 'frogbot-template-agency-imports');

export const brokenSeedPath = '/seed-broken';

export const brokenSeedError = 'sample records are broken';

export const ownerCredentials = {
  email: 'owner@frogbot.local',
  password: 'frogbot-owner',
};
