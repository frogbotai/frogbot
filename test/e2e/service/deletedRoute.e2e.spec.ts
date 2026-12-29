import { rmSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { BUILD, get, registrationOf, setText, useApps, write } from './harness';

describe('frogbot up after a deleted route', { timeout: 600_000 }, () => {
  const { one } = useApps('route', ['one']);

  it('keeps updating after a route is deleted', async () => {
    const { url } = registrationOf(one)!;

    write(one, 'src/app/gone/route.ts', "export const GET = () => new Response('here');\n");
    await vi.waitFor(async () => expect((await get(`${url}/gone`)).text).toBe('here'), BUILD);

    rmSync(join(one, 'src', 'app', 'gone'), { recursive: true });
    await vi.waitFor(async () => expect((await get(`${url}/gone`)).status).toBe(404), BUILD);

    expect(registrationOf(one)).toMatchObject({ state: 'running' });

    setText(one, "'fourth'");
    await vi.waitFor(async () => expect((await get(`${url}/text`)).text).toBe('fourth'), BUILD);

    setText(one, "'third'");
    await vi.waitFor(async () => expect((await get(`${url}/text`)).text).toBe('third'), BUILD);
  });
});
