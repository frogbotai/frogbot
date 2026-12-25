import { describe, expect, it } from 'vitest';

import { apiKeyProvider } from '../../../../packages/gateway/src/providers/apiKeyProvider.js';
import { testEnv } from '../config/fixtures.js';

const create = (settings?: { apiKey?: string; baseURL?: string }) => ({ settings });
const provider = apiKeyProvider(create, 'EXAMPLE_API_KEY', 'EXAMPLE_BASE_URL');

describe('apiKeyProvider', () => {
  it('is skipped without its key, even when the base URL is set', () => {
    expect(provider.fromEnv(testEnv())).toBeUndefined();
    expect(provider.fromEnv(testEnv({ EXAMPLE_API_KEY: '' }))).toBeUndefined();
    expect(provider.fromEnv(testEnv({ EXAMPLE_BASE_URL: 'https://example.com' }))).toBeUndefined();
  });

  it('reads a key alone', () => {
    expect(provider.fromEnv(testEnv({ EXAMPLE_API_KEY: 'secret' }))).toEqual({ apiKey: 'secret' });
  });

  it('reads a key with a base URL', () => {
    const env = testEnv({ EXAMPLE_API_KEY: 'secret', EXAMPLE_BASE_URL: 'https://example.com' });

    expect(provider.fromEnv(env)).toEqual({ apiKey: 'secret', baseURL: 'https://example.com' });
  });

  it('names its environment variables and passes the config to the SDK', () => {
    expect(provider.credentials).toEqual([{ apiKey: 'EXAMPLE_API_KEY' }]);
    expect(provider.envVars).toEqual(['EXAMPLE_API_KEY', 'EXAMPLE_BASE_URL']);
    expect(apiKeyProvider(create, 'EXAMPLE_API_KEY').envVars).toEqual(['EXAMPLE_API_KEY']);
    expect(provider.build({ apiKey: 'secret' })).toEqual({ settings: { apiKey: 'secret' } });
  });
});
