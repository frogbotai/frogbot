import { describe, expect, it } from 'vitest';

import { videoEndpoints } from '../../../packages/plugins/plugin-ai-media/src/endpoints.js';

const [readVideo] = videoEndpoints;

function requestWith(get: () => Promise<unknown>) {
  return {
    user: { id: 1, collection: 'users' },
    routeParams: { id: 'job-1' },
    frogbot: { kv: { get } },
  } as never;
}

describe('GET /ai-media/videos/:id', () => {
  it('lets a failed lookup through instead of calling it not found', async () => {
    const locked = new Error('database is locked');

    await expect(readVideo.handler(requestWith(() => Promise.reject(locked)))).rejects.toBe(locked);
  });

  it('answers not found for a job that does not exist', async () => {
    await expect(readVideo.handler(requestWith(() => Promise.resolve(null)))).rejects.toMatchObject(
      {
        code: 'doc.not-found',
        status: 404,
        message: 'No video job "job-1" that you can read.',
      },
    );
  });
});
