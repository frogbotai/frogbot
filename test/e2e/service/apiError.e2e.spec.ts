import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { BUILD, catchAll, get, registrationOf, setText, useApps, write } from './harness';

describe('frogbot up checks the API of a new version', { timeout: 600_000 }, () => {
  const { one } = useApps('api', ['one']);

  it('keeps the old version when the new one answers the API with an error', async () => {
    const { url } = registrationOf(one)!;
    const original = readFileSync(join(one, catchAll), 'utf8');

    expect((await get(`${url}/api/access`)).status).toBe(200);

    write(
      one,
      catchAll,
      "export function GET(): Response {\n  throw new Error('smoke: api blew up');\n}\n",
    );

    setText(one, "'broken api'");
    await vi.waitFor(() => expect(registrationOf(one)?.state).toBe('update failed'), BUILD);

    expect(registrationOf(one)?.lastError).toMatch(
      /\/api\/(health|access) with 500: Error: smoke: api blew up/,
    );
    expect(await get(`${url}/text`)).toEqual({ status: 200, text: 'first' });

    write(one, catchAll, original);
    setText(one, "'first'");
    await vi.waitFor(() => expect(registrationOf(one)?.state).toBe('running'), BUILD);
  });
});
