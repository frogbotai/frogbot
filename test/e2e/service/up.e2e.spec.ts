import { rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { alive, frogbot, get, ipv6, registrationOf, stateDir, useApps } from './harness';

describe('frogbot up and status', { timeout: 600_000 }, () => {
  const { one, two } = useApps('up', ['one', 'two'], { up: false });

  it('runs two apps on different URLs, a repeat `up` keeps the URL, and `status` lists both from anywhere', async () => {
    const first = await frogbot(one, 'up');

    expect(first.code, first.output).toBe(0);

    const second = await frogbot(two, 'up');

    expect(second.code, second.output).toBe(0);

    const a = registrationOf(one)!;
    const b = registrationOf(two)!;

    expect(a.url).not.toBe(b.url);
    expect(a.port).toBeGreaterThanOrEqual(9696);
    expect(await get(`${a.url}/text`)).toEqual({ status: 200, text: 'first' });
    expect(await get(`${b.url}/text`)).toEqual({ status: 200, text: 'first' });

    const again = await frogbot(one, 'up');

    expect(again).toEqual({ code: 0, output: expect.stringContaining(`already up at ${a.url}`) });

    const listed = await frogbot(tmpdir(), 'status');

    expect(listed.code).toBe(0);
    expect(listed.output).toContain(one);
    expect(listed.output).toContain(two);
    expect(listed.output).toMatch(/running/);
  });

  it.skipIf(!ipv6)('serves `localhost` on IPv6 too, where the host has it', async () => {
    const { port } = registrationOf(one)!;

    expect(await get(`http://[::1]:${port}/text`)).toEqual({ status: 200, text: 'first' });
  });

  it('stops a supervisor whose registration another one overwrote within 10 s', async () => {
    const found = registrationOf(two)!;
    const file = join(stateDir(), 'frogbot', 'services', `${found.id}.json`);

    writeFileSync(file, JSON.stringify({ ...found, id: 'someone-else' }));

    await vi.waitFor(() => expect(alive(found.pid)).toBe(false), {
      timeout: 10_000,
      interval: 100,
    });

    await vi.waitFor(() => expect(alive(found.serverPid)).toBe(false), {
      timeout: 5000,
      interval: 100,
    });

    rmSync(file);
  });
});
