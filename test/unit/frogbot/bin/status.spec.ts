import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { registrationFile } from '../../../../packages/frogbot/src/bin/service/paths.js';
import {
  type Registration,
  writeRegistration,
} from '../../../../packages/frogbot/src/bin/service/registration.js';
import { appStatus, status } from '../../../../packages/frogbot/src/bin/status.js';

const registration = (changes: Partial<Registration>): Registration => ({
  id: 'one',
  dir: '/apps/one',
  url: 'http://127.0.0.1:3000',
  port: 3000,
  pid: process.pid,
  frogbot: '0.38.0',
  startedAt: '2026-11-01T12:00:00.000Z',
  state: 'running',
  mode: 'production',
  log: '/apps/one/.frogbot/service.log',
  autostart: false,
  ...changes,
});

describe('frogbot status', () => {
  let state: string;

  beforeEach(() => {
    state = mkdtempSync(join(tmpdir(), 'frogbot-status-'));
    vi.stubEnv('XDG_STATE_HOME', state);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    rmSync(state, { recursive: true, force: true });
  });

  it('lists every registered app from any folder with its mode, a dead supervisor as stopped', () => {
    writeRegistration(
      registrationFile('one'),
      registration({ startedAt: new Date().toISOString(), mode: 'dev' }),
    );

    writeRegistration(
      registrationFile('two'),
      registration({
        id: 'two',
        dir: '/apps/two',
        url: 'http://127.0.0.1:3001',
        pid: 2 ** 22 + 12_345,
        state: 'update failed',
        lastError: 'build failed (exit 1)\nType error: x',
      }),
    );

    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    status();

    const lines = String(log.mock.calls[0][0]).split('\n');

    expect(lines[0]).toBe(
      'FOLDER     URL                    MODE        STATE    UPTIME  LAST ERROR',
    );
    expect(lines[1]).toMatch(
      /^\/apps\/one {2}http:\/\/127\.0\.0\.1:3000 {2}dev {9}running {2}\d+s$/,
    );
    expect(lines[2]).toBe(
      '/apps/two  http://127.0.0.1:3001  production  stopped  -       Type error: x',
    );
  });

  it('shows an app FrogBot 0.42 registered, which names no mode, in production mode', () => {
    writeRegistration(registrationFile('one'), registration({ mode: undefined }));

    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    expect(status().apps).toEqual([expect.objectContaining({ mode: 'production' })]);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('production  running'));
  });

  it('shows a failed first build and, under the table, the Next advisory with its fix', () => {
    const advisory =
      'next 16.4.2 has 7 security advisories (7 moderate); run `pnpm add next@16.4.6` (no FrogBot release needed)';

    writeRegistration(
      registrationFile('one'),
      registration({
        state: 'build failed',
        lastError: 'build failed (exit 1): Type error: x',
        advisory,
      }),
    );

    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    status();

    expect(String(log.mock.calls[0][0]).split('\n')[1]).toMatch(
      /^\/apps\/one {2}http:\/\/127\.0\.0\.1:3000 {2}production {2}build failed {2}.+? {2}build failed \(exit 1\): Type error: x$/,
    );
    expect(log.mock.calls[1]).toEqual([`[frogbot] /apps/one: ${advisory}`]);
  });

  it('shows uptime in seconds, minutes, hours and days', () => {
    const now = Date.parse('2026-11-01T12:00:00.000Z');
    const at = (seconds: number) =>
      appStatus(registration({ startedAt: new Date(now - seconds * 1000).toISOString() }), now)
        .uptime;

    expect([at(5), at(125), at(3 * 3600 + 120), at(2 * 86_400 + 3600)]).toEqual([
      '5s',
      '2m',
      '3h 2m',
      '2d 1h',
    ]);
  });

  it('says how to start an app when none is up', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    status();

    expect(log).toHaveBeenCalledWith(
      '[frogbot] no apps are up; start one with `frogbot up` in its folder',
    );
  });

  it('throws its usage, exiting 2, for any argument', () => {
    expect(() => status(['all'])).toThrow(
      expect.objectContaining({ exitCode: 2, message: '[frogbot] usage: frogbot status [--json]' }),
    );
  });

  it('resolves to every app for --json, with the advisory of one that is up', () => {
    const advisory = 'next 16.4.2 has 1 security advisory; run `pnpm add next@16.4.6`';

    writeRegistration(
      registrationFile('one'),
      registration({
        state: 'build failed',
        lastError: 'build failed (exit 1)\nType error: x',
        advisory,
      }),
    );

    writeRegistration(
      registrationFile('two'),
      registration({
        id: 'two',
        dir: '/apps/two',
        url: 'http://127.0.0.1:3001',
        pid: 2 ** 22 + 12_345,
      }),
    );

    vi.spyOn(console, 'log').mockImplementation(() => {});

    expect(status()).toEqual({
      apps: [
        {
          folder: '/apps/one',
          url: 'http://127.0.0.1:3000',
          mode: 'production',
          state: 'build failed',
          uptime: expect.any(String),
          lastError: 'Type error: x',
          advisory,
        },
        { folder: '/apps/two', url: 'http://127.0.0.1:3001', mode: 'production', state: 'stopped' },
      ],
    });
  });

  it("says when a stopped app's server is still running", () => {
    const left = spawnSync(process.execPath, ['-e', ''], { stdio: 'ignore' });
    const stopped = [
      registration({ pid: 2 ** 22 + 12_345, serverPid: process.pid, dir: process.cwd() }),
      registration({ pid: 2 ** 22 + 12_345, serverPid: left.pid }),
    ];

    expect(stopped.map((app) => appStatus(app).state)).toEqual([
      `stopped (server left running, pid ${process.pid})`,
      'stopped',
    ]);
  });
});
