import type { CaptureStorage } from '@frogbotai/plugin-ai-capture';
import { aiCapturePlugin } from '@frogbotai/plugin-ai-capture';
import { apiKeysPlugin } from '@frogbotai/plugin-api-keys';
import type { CollectionConfig } from 'frogbot';

import { buildTestConfig, openAccess } from '../__helpers/shared/buildTestConfig.js';
import { testPort } from '../__helpers/shared/testPorts.js';

export const upstreamPort = testPort(3989);

export const captureBlobs = new Map<string, Uint8Array>();

const captureStorage: CaptureStorage = {
  put(key, bytes) {
    captureBlobs.set(key, bytes);

    return Promise.resolve();
  },
  get(key) {
    const bytes = captureBlobs.get(key);

    if (!bytes) return Promise.reject(new Error(`Missing capture blob ${key}`));

    return Promise.resolve(bytes);
  },
  delete(key) {
    captureBlobs.delete(key);

    return Promise.resolve();
  },
};

const Accounts: CollectionConfig = {
  slug: 'accounts',
  auth: true,
  access: openAccess,
  fields: [
    process.env.FROGBOT_DATABASE === 'mongodb'
      ? { name: 'apiKeyId', type: 'text' }
      : { name: 'apiKeyId', type: 'number' },
  ],
};

export default await buildTestConfig({
  collections: [Accounts],
  ai: {
    providers: {
      test: {
        type: 'openai-compatible',
        baseUrl: `http://127.0.0.1:${upstreamPort}/v1`,
        apiKey: 'test-key',
        models: [{ id: 'priced', mode: 'chat', cost: { input: 1, output: 2 } }],
      },
    },
  },
  plugins: [
    apiKeysPlugin({
      authCollection: 'accounts',
      overrides: { slug: 'credentials' },
      tokenPrefix: 'attr',
    }),
    aiCapturePlugin({ enabled: true, overrides: { slug: 'captures' }, storage: captureStorage }),
  ],
});
