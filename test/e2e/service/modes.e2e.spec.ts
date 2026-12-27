import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import {
  alive,
  BUILD,
  frogbot,
  get,
  registrationOf,
  serversIn,
  serviceLog,
  setText,
  useApps,
} from './harness';

describe('frogbot down and up --dev', { timeout: 600_000 }, () => {
  const { one } = useApps('modes', ['one']);

  it('`down` stops the app, leaving no process, registration or build', async () => {
    const found = registrationOf(one)!;
    const stopped = await frogbot(one, 'down');

    expect(stopped.code, stopped.output).toBe(0);
    expect(alive(found.pid)).toBe(false);
    expect(alive(found.serverPid)).toBe(false);
    expect(registrationOf(one)).toBeUndefined();
    expect(existsSync(join(one, '.frogbot', 'builds'))).toBe(false);

    expect(await frogbot(one, 'down')).toEqual({
      code: 0,
      output: expect.stringContaining('is not running'),
    });
    expect(await frogbot(one, 'down', '--bogus')).toEqual({
      code: 2,
      output: expect.stringContaining('unknown option --bogus; usage: frogbot down [folder]'),
    });
  });

  it('`up --dev` hot reloads an edit with no build, `up` switches back to production, and `down` stops both', async () => {
    const started = await frogbot(one, 'up', '--dev');

    expect(started.code, started.output).toBe(0);
    expect(started.output).toContain('in dev mode, hot reloading');

    const { url } = registrationOf(one)!;

    expect(registrationOf(one)).toMatchObject({ mode: 'dev', state: 'running' });
    expect((await frogbot(tmpdir(), 'status')).output).toMatch(
      new RegExp(`${one}\\s+\\S+\\s+dev\\s+running\\s`),
    );

    const builds = () => serviceLog(one).split('building into').length;
    const before = builds();

    setText(one, "'hot'");
    await vi.waitFor(async () => expect((await get(`${url}/text`)).text).toBe('hot'), BUILD);

    expect(builds()).toBe(before);
    expect(existsSync(join(one, '.frogbot', 'builds'))).toBe(false);

    const switched = await frogbot(one, 'up');

    expect(switched.code, switched.output).toBe(0);
    expect(switched.output).toContain('in production mode');
    expect(registrationOf(one)).toMatchObject({ mode: 'production', state: 'running' });
    expect(await get(`${url}/text`)).toEqual({ status: 200, text: 'hot' });
    expect(builds()).toBe(before + 1);

    const found = registrationOf(one)!;

    expect((await frogbot(one, 'down')).code).toBe(0);
    expect(alive(found.pid)).toBe(false);
    expect(serversIn(one)).toEqual([]);
  });
});
