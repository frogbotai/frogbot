import { tmpdir } from 'node:os';

import { describe, expect, it, vi } from 'vitest';

import { BUILD, frogbot, get, registrationOf, setText, useApps } from './harness';

describe('frogbot up swaps in an update', { timeout: 600_000 }, () => {
  const { one } = useApps('live', ['one']);

  it('finishes a stream on the old server while an edit goes live, with no failed request', async () => {
    const { url } = registrationOf(one)!;
    const stream = get(`${url}/stream?chunks=60`);
    const seen = new Set<string>();

    setText(one, "'second'");

    await vi.waitFor(async () => {
      const response = await get(`${url}/text`);

      expect(response.status).toBe(200);

      seen.add(response.text);

      expect(response.text).toBe('second');
    }, BUILD);

    const streamed = await stream;

    expect(streamed.status).toBe(200);
    expect(streamed.text.trim().split('\n')).toHaveLength(60);
    expect([...seen].every((text) => ['first', 'second'].includes(text))).toBe(true);
  });

  it('keeps the old version serving on a type error, then serves the fix', async () => {
    const { url } = registrationOf(one)!;

    setText(one, '42');
    await vi.waitFor(() => expect(registrationOf(one)?.state).toBe('update failed'), BUILD);

    expect(registrationOf(one)?.lastError).toMatch(/^build failed \(exit 1\): .*src\/text\.ts/);
    expect(registrationOf(one)?.lastError).toMatch(/error TS2322|Type error/);
    expect(await get(`${url}/text`)).toEqual({ status: 200, text: 'second' });

    const listed = await frogbot(tmpdir(), 'status');

    expect(listed.output).toMatch(/update failed .*src\/text\.ts/);

    setText(one, "'third'");
    await vi.waitFor(async () => expect((await get(`${url}/text`)).text).toBe('third'), BUILD);

    expect(registrationOf(one)).toMatchObject({ state: 'running' });
    expect(registrationOf(one)?.lastError).toBeUndefined();
  });
});
