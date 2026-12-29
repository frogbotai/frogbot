import { tmpdir } from 'node:os';

import { describe, expect, it, vi } from 'vitest';

import {
  frogbot,
  get,
  registrationOf,
  serversIn,
  serviceLog,
  unusedPort,
  useApps,
} from './harness';

describe('frogbot up recovers its server', { timeout: 600_000 }, () => {
  const { one } = useApps('recovery', ['one']);

  it('restarts a killed server on the same build after the 1 s wait: `crashed`, then `running`', async () => {
    const before = registrationOf(one)!;
    const logged = serviceLog(one).length;

    process.kill(-before.serverPid!, 'SIGKILL');

    await vi.waitFor(() => expect(registrationOf(one)?.state).toBe('crashed'), {
      timeout: 5000,
      interval: 20,
    });

    await vi.waitFor(() => expect(registrationOf(one)?.state).toBe('running'), {
      timeout: 10_000,
      interval: 20,
    });

    expect(serviceLog(one).slice(logged)).toContain('server exited (SIGKILL); restarting in 1 s');
    expect(registrationOf(one)?.serverPid).not.toBe(before.serverPid);
    expect(await get(`${before.url}/text`)).toEqual({ status: 200, text: 'first' });
    expect(serviceLog(one)).toContain(`server back up (pid ${registrationOf(one)?.serverPid})`);
  });

  it('moves a running app to `--port <n>` without a rebuild, and keeps `n` after `down` and `up`', async () => {
    const port = await unusedPort();
    const moved = await frogbot(one, 'up', '--port', String(port));

    expect(moved.code, moved.output).toBe(0);
    expect(moved.output).toContain(`moved ${one} to http://127.0.0.1:${port}`);
    expect(await get(`http://127.0.0.1:${port}/text`)).toEqual({
      status: 200,
      text: 'first',
    });

    expect((await frogbot(one, 'down')).code).toBe(0);

    const again = await frogbot(one, 'up');

    expect(again.code, again.output).toBe(0);
    expect(registrationOf(one)?.url).toBe(`http://127.0.0.1:${port}`);
  });

  it('leaves no server behind when the supervisor is killed, and the next `up` starts one', async () => {
    const before = registrationOf(one)!;

    expect(serversIn(one)).toEqual([before.serverPid]);

    process.kill(before.pid, 'SIGKILL');

    await vi.waitFor(() => expect(serversIn(one)).toEqual([]), { timeout: 2000, interval: 50 });

    const listed = await frogbot(tmpdir(), 'status');

    expect(listed.output).toMatch(new RegExp(`${one}\\s+\\S+\\s+production\\s+stopped\\s`));

    const again = await frogbot(one, 'up');

    expect(again.code, again.output).toBe(0);
    expect(serversIn(one)).toEqual([registrationOf(one)?.serverPid]);
  });
});
