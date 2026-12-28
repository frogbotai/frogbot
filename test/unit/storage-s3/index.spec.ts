import type * as PayloadStorage from '@payloadcms/storage-s3';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { s3Storage } from '../../../packages/storage-s3/src/index.js';

const payloadStorage = vi.hoisted(() => vi.fn<typeof PayloadStorage.s3Storage>());

vi.mock('@payloadcms/storage-s3', () => ({ s3Storage: payloadStorage }));

function clientConfig(config: Parameters<typeof s3Storage>[0]['config']) {
  s3Storage({ bucket: 'files', collections: { media: true }, config }).init([]);

  return payloadStorage.mock.calls[0]?.[0].config;
}

describe('s3Storage', () => {
  beforeEach(() => {
    payloadStorage.mockReset();

    payloadStorage.mockReturnValue({
      collections: ['media'],
      init: (config) => config,
      name: 's3',
    });
  });

  it('gives up on storage that stops answering, and keeps connections open between files', () => {
    const agent = { keepAlive: true, maxSockets: 100 };

    expect(clientConfig({ region: 'auto' })).toEqual({
      region: 'auto',
      requestHandler: {
        connectionTimeout: 5_000,
        httpAgent: agent,
        httpsAgent: agent,
        socketTimeout: 30_000,
      },
    });
  });

  it("keeps an app's own request settings", () => {
    const requestHandler = { socketTimeout: 90_000 };

    expect(clientConfig({ requestHandler })).toEqual({ requestHandler });
  });
});
