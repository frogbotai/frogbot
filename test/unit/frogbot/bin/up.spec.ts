import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';

import { postgresAdapter } from '@frogbotai/db-postgres';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { registrationFile, serviceId } from '../../../../packages/frogbot/src/bin/service/paths.js';
import { writeRegistration } from '../../../../packages/frogbot/src/bin/service/registration.js';
import { age, alreadyUp, parseUpArgs, up } from '../../../../packages/frogbot/src/bin/up.js';

const loaded = vi.hoisted(() => ({ config: undefined as unknown }));

vi.mock('../../../../packages/frogbot/src/config/load.js', () => ({
  loadConfig: () => Promise.resolve(loaded.config),
}));

function failingSupervisor(stderr: string) {
  return () => {
    const child = Object.assign(new EventEmitter(), {
      stderr: new PassThrough(),
      unref: () => {},
    });

    setImmediate(() => {
      child.stderr.write(stderr);
      child.emit('exit', 1, null);
    });

    return child as unknown as ChildProcess;
  };
}

describe('frogbot up', () => {
  let state: string;
  let dir: string;
  const lines: string[] = [];
  const log = (line: string) => lines.push(line);

  beforeEach(() => {
    state = mkdtempSync(join(tmpdir(), 'frogbot-up-state-'));
    dir = realpathSync(mkdtempSync(join(tmpdir(), 'frogbot-up-app-')));
    writeFileSync(join(dir, 'next.config.mjs'), 'export default {};\n');
    vi.stubEnv('XDG_STATE_HOME', state);
    vi.stubEnv('FROGBOT_SERVICE', '');
    vi.spyOn(process, 'cwd').mockReturnValue(dir);
    lines.length = 0;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    rmSync(state, { recursive: true, force: true });
    rmSync(dir, { recursive: true, force: true });
  });

  it('prints the URL of an app that is already up, starting nothing', async () => {
    const spawnSupervisor = vi.fn();

    writeRegistration(registrationFile(serviceId(dir)), {
      id: serviceId(dir),
      dir,
      url: 'http://127.0.0.1:3007',
      port: 3007,
      pid: process.pid,
      frogbot: '0.38.0',
      startedAt: new Date().toISOString(),
      state: 'running',
      mode: 'production',
      log: join(dir, '.frogbot', 'service.log'),
      autostart: false,
    });

    await expect(up([], { log, spawnSupervisor })).resolves.toEqual({
      folder: dir,
      url: 'http://127.0.0.1:3007',
      mode: 'production',
      state: 'running',
      log: join(dir, '.frogbot', 'service.log'),
    });

    expect(lines).toEqual([
      `[frogbot] ${dir} is already up at http://127.0.0.1:3007, watching for changes`,
    ]);
    expect(spawnSupervisor).not.toHaveBeenCalled();
  });

  it('exits 1 for an app already up whose build failed, naming its log', async () => {
    writeRegistration(registrationFile(serviceId(dir)), {
      id: serviceId(dir),
      dir,
      url: 'http://127.0.0.1:3007',
      port: 3007,
      pid: process.pid,
      frogbot: '0.38.0',
      startedAt: new Date().toISOString(),
      state: 'build failed',
      mode: 'production',
      lastError: 'Type error: nope',
      log: join(dir, '.frogbot', 'service.log'),
      autostart: false,
    });

    await expect(up([], { log, spawnSupervisor: vi.fn() })).rejects.toMatchObject({
      exitCode: 1,
      code: 'BUILD_FAILED',
      message: `[frogbot] ${dir} is already up at http://127.0.0.1:3007, but its build failed; it rebuilds on your next change\n[frogbot] last error: Type error: nope\n[frogbot] log: ${join(dir, '.frogbot', 'service.log')}`,
    });
    expect(lines).toEqual([]);
  });

  it.each([
    ['dev', 'update failed', undefined, ['--dev']],
    ['production', 'crashed', undefined, []],
  ] as const)(
    'exits 1 for an app already up in %s whose state is %s and nothing serves',
    async (mode, state, serverPid, args) => {
      writeRegistration(registrationFile(serviceId(dir)), {
        id: serviceId(dir),
        dir,
        url: 'http://127.0.0.1:3007',
        port: 3007,
        pid: process.pid,
        serverPid,
        frogbot: '0.38.0',
        startedAt: new Date().toISOString(),
        mode,
        state,
        log: join(dir, '.frogbot', 'service.log'),
        autostart: false,
      });

      await expect(up([...args], { log, spawnSupervisor: vi.fn() })).rejects.toMatchObject({
        exitCode: 1,
        code: 'BUILD_FAILED',
        message: expect.stringContaining(`but nothing is serving (${state})`),
      });
    },
  );

  describe('a second up while the first build is still starting', () => {
    const starting = (url: string) => ({
      id: serviceId(dir),
      dir,
      url,
      port: Number(new URL(url).port),
      pid: process.pid,
      frogbot: '0.38.0',
      startedAt: new Date().toISOString(),
      state: 'starting' as const,
      mode: 'production' as const,
      log: join(dir, '.frogbot', 'service.log'),
      autostart: false,
    });

    let server: Server | undefined;

    afterEach(() => {
      server?.close();
      server = undefined;
    });

    it('waits for the build, then exits 0 with the up result once it serves', async () => {
      const answering = createServer((_request, response) => response.end('ok'));

      server = answering;
      await new Promise<void>((done) => answering.listen(0, '127.0.0.1', done));

      const url = `http://127.0.0.1:${(answering.address() as AddressInfo).port}`;
      const file = registrationFile(serviceId(dir));

      writeRegistration(file, starting(url));
      setTimeout(() => writeRegistration(file, { ...starting(url), state: 'running' }), 300);

      await expect(up([], { log, spawnSupervisor: vi.fn() })).resolves.toMatchObject({
        folder: dir,
        url,
        state: 'running',
      });
      expect(lines).toContain(`[frogbot] ${dir} is up at ${url}`);
    });

    it('waits for the build, then exits 1 with BUILD_FAILED and the log tail when it fails', async () => {
      const file = registrationFile(serviceId(dir));
      const registration = starting('http://127.0.0.1:3007');

      mkdirSync(join(dir, '.frogbot'), { recursive: true });
      writeFileSync(registration.log, 'Type error: nope\n');
      writeRegistration(file, registration);

      setTimeout(
        () =>
          writeRegistration(file, {
            ...registration,
            state: 'build failed',
            lastError: 'next build failed',
          }),
        300,
      );

      await expect(up([], { log, spawnSupervisor: vi.fn() })).rejects.toMatchObject({
        exitCode: 1,
        code: 'BUILD_FAILED',
        message: expect.stringMatching(
          /^\[frogbot\] up failed:\nnext build failed\n\nLast lines of .*service\.log:\nType error: nope[\s\S]*still watching/,
        ),
      });
    });

    it('says the app is hot reloading once it serves in dev mode', async () => {
      const answering = createServer((_request, response) => response.end('ok'));

      server = answering;
      await new Promise<void>((done) => answering.listen(0, '127.0.0.1', done));

      const url = `http://127.0.0.1:${(answering.address() as AddressInfo).port}`;
      const file = registrationFile(serviceId(dir));

      writeRegistration(file, { ...starting(url), mode: 'dev' });

      setTimeout(
        () => writeRegistration(file, { ...starting(url), mode: 'dev', state: 'running' }),
        300,
      );

      await up(['--dev'], { log, spawnSupervisor: vi.fn() });

      expect(lines).toContainEqual(expect.stringContaining('in dev mode, hot reloading'));
    });

    it('waits for the build, then exits 1 with FAILED when the supervisor dies', async () => {
      const file = registrationFile(serviceId(dir));
      const registration = starting('http://127.0.0.1:3007');

      writeRegistration(file, registration);

      setTimeout(() => writeRegistration(file, { ...registration, pid: 2 ** 22 + 12_345 }), 300);

      await expect(up([], { log, spawnSupervisor: vi.fn() })).rejects.toMatchObject({
        exitCode: 1,
        code: 'FAILED',
        message: expect.stringContaining('the supervisor stopped'),
      });
    });
  });

  it('succeeds for an app whose last update failed while the earlier build still serves', async () => {
    writeRegistration(registrationFile(serviceId(dir)), {
      id: serviceId(dir),
      dir,
      url: 'http://127.0.0.1:3007',
      port: 3007,
      pid: process.pid,
      serverPid: process.pid,
      frogbot: '0.38.0',
      startedAt: new Date().toISOString(),
      state: 'update failed',
      mode: 'production',
      lastError: 'Type error: nope',
      log: join(dir, '.frogbot', 'service.log'),
      autostart: false,
    });

    await expect(up([], { log, spawnSupervisor: vi.fn() })).resolves.toMatchObject({
      state: 'update failed',
    });
  });

  it.each([['--nope'], ['--dev', '--autostart']])(
    'throws a usage error, exiting 2, for %j',
    (...args) => {
      expect(() => parseUpArgs(args)).toThrow(expect.objectContaining({ exitCode: 2 }));
    },
  );

  it('exits 1 for --autostart on an app already up without it', async () => {
    writeRegistration(registrationFile(serviceId(dir)), {
      id: serviceId(dir),
      dir,
      url: 'http://127.0.0.1:9696',
      port: 9696,
      pid: process.pid,
      frogbot: '0.39.0',
      startedAt: new Date().toISOString(),
      state: 'running',
      mode: 'production',
      log: join(dir, '.frogbot', 'service.log'),
      autostart: false,
    });

    await expect(up(['--autostart'], { log, platform: 'darwin' })).rejects.toThrow(
      /already up at http:\/\/127\.0\.0\.1:9696, without autostart; run `frogbot down`, then `frogbot up --autostart`/,
    );
  });

  it('refuses --autostart off macOS before anything else', async () => {
    const spawnSupervisor = vi.fn();
    const install = vi.fn();

    await expect(
      up(['--autostart'], { platform: 'linux', spawnSupervisor, install }),
    ).rejects.toThrow(/--autostart needs macOS/);
    expect(spawnSupervisor).not.toHaveBeenCalled();
    expect(install).not.toHaveBeenCalled();
  });

  it("prints the supervisor's error when the first build fails", async () => {
    await expect(
      up([], {
        log,
        spawnSupervisor: failingSupervisor(
          '[frogbot] up failed: build failed (exit 1)\nType error: nope\n',
        ),
      }),
    ).rejects.toThrow('[frogbot] up failed:\nbuild failed (exit 1)\nType error: nope');
    expect(lines).toEqual([]);
  });

  it('exits 1 on a failed first build but leaves the supervisor watching', async () => {
    const unref = vi.fn();
    const spawnSupervisor = () => {
      const child = Object.assign(new EventEmitter(), { stderr: new PassThrough(), unref });

      setImmediate(() => {
        writeRegistration(registrationFile(serviceId(dir)), {
          id: serviceId(dir),
          dir,
          url: 'http://127.0.0.1:9698',
          port: 9698,
          pid: process.pid,
          frogbot: '0.42.0',
          startedAt: new Date().toISOString(),
          state: 'build failed',
          mode: 'production',
          lastError: 'build failed (exit 1)',
          log: join(dir, '.frogbot', 'service.log'),
          autostart: false,
        });

        child.stderr.write('[frogbot] up failed: build failed (exit 1)\nType error: nope\n');
      });

      return child as unknown as ChildProcess;
    };

    await expect(up([], { log, spawnSupervisor })).rejects.toMatchObject({
      code: 'BUILD_FAILED',
      message: `[frogbot] up failed:\nbuild failed (exit 1)\nType error: nope\n\n[frogbot] still watching ${dir} at http://127.0.0.1:9698; it rebuilds on your next change (\`frogbot down\` to stop)`,
    });
    expect(unref).toHaveBeenCalled();
  });

  it('keeps the LaunchAgent installed when the first build fails under --autostart', async () => {
    const uninstall = vi.fn();
    const install = vi.fn(() => {
      writeFileSync(
        join(dir, '.frogbot', 'launchd.log'),
        '[frogbot] up failed: build failed (exit 1)\n',
      );

      writeRegistration(registrationFile(serviceId(dir)), {
        id: serviceId(dir),
        dir,
        url: 'http://127.0.0.1:9699',
        port: 9699,
        pid: process.pid,
        frogbot: '0.42.0',
        startedAt: new Date().toISOString(),
        state: 'build failed',
        mode: 'production',
        log: join(dir, '.frogbot', 'service.log'),
        autostart: true,
      });

      return Promise.resolve('');
    });

    await expect(
      up(['--autostart'], { log, platform: 'darwin', install, uninstall }),
    ).rejects.toThrow(/still watching .* at http:\/\/127\.0\.0\.1:9699/);
    expect(uninstall).not.toHaveBeenCalled();
  });

  it('needs a Next app in the folder', async () => {
    rmSync(join(dir, 'next.config.mjs'));

    await expect(up([], { log })).rejects.toThrow(/no next\.config/);
  });

  it("runs a Postgres app's schema sync in the schema step, before the server starts", async () => {
    const db = postgresAdapter({ pool: { connectionString: 'postgres://p:p@127.0.0.1:1/deals' } });
    const config = { _internal: { payloadConfig: Promise.resolve({ db }) } };
    const syncSchema = vi.fn().mockResolvedValue({
      ok: true,
      applied: ['ALTER TABLE "deals" ADD COLUMN "stage" varchar;'],
      kept: [],
    });

    expect(db.syncSchema).toBeTypeOf('function');
    expect(postgresAdapter({ pool: {}, prodMigrations: [] }).syncSchema).toBeUndefined();

    loaded.config = config;
    Object.assign(db, { syncSchema });
    vi.stubEnv('FROGBOT_SERVICE', 'schema');

    const written: string[] = [];

    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      written.push(String(chunk));

      return true;
    });

    const exit = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);

    await up([]);

    expect(syncSchema).toHaveBeenCalledWith({ config });
    expect(written.join('')).toBe('\n{"frogbot":"schema","ok":true,"applied":1,"kept":[]}\n');
    expect(exit).toHaveBeenCalledWith(0);
  });

  it('reads --port, --dev and --autostart', () => {
    expect(parseUpArgs(['--port', '3100', '--autostart'])).toEqual({
      port: 3100,
      autostart: true,
      dev: false,
    });
    expect(parseUpArgs(['--port=3101', '--dev'])).toEqual({
      port: 3101,
      autostart: false,
      dev: true,
    });
    expect(parseUpArgs(['--port', 'auto'])).toEqual({ port: 'auto', autostart: false, dev: false });
    expect(() => parseUpArgs(['--watch'])).toThrow(
      /usage: frogbot up \[--port <n\|auto>\] \[--dev\]/,
    );
  });

  it('refuses --dev with --autostart, before anything starts', async () => {
    const spawnSupervisor = vi.fn();

    await expect(up(['--dev', '--autostart'], { spawnSupervisor })).rejects.toThrow(
      "[frogbot] --dev can't start at login; --autostart is for hosting. Run `frogbot up --dev` after each login",
    );
    expect(spawnSupervisor).not.toHaveBeenCalled();
  });
});

describe('the already-up line', () => {
  const found = {
    id: 'abc',
    dir: '/apps/crm',
    url: 'http://127.0.0.1:9696',
    port: 9696,
    pid: 1,
    frogbot: '0.41.0',
    startedAt: '2026-11-12T10:00:00.000Z',
    state: 'running' as const,
    mode: 'production' as const,
    log: '/apps/crm/.frogbot/service.log',
    autostart: false,
  };

  const now = Date.parse('2026-11-12T12:00:00.000Z');

  it('says it is watching and when the last build landed', () => {
    expect(alreadyUp({ ...found, builtAt: '2026-11-12T11:57:30.000Z' }, now)).toEqual([
      '[frogbot] /apps/crm is already up at http://127.0.0.1:9696, watching for changes (last build 2 min ago)',
    ]);
  });

  it('adds the last error on its own line', () => {
    expect(
      alreadyUp(
        {
          ...found,
          state: 'update failed',
          serverPid: 4242,
          builtAt: '2026-11-12T11:59:15.000Z',
          lastError: 'build failed (exit 1)',
        },
        now,
      ),
    ).toEqual([
      '[frogbot] /apps/crm is already up at http://127.0.0.1:9696, watching for changes (last build 45 s ago)',
      '[frogbot] last error: build failed (exit 1)',
    ]);
  });

  it('says a supervisor whose first build failed rebuilds on the next change', () => {
    expect(
      alreadyUp({ ...found, state: 'build failed', lastError: 'build failed (exit 1)' }, now),
    ).toEqual([
      '[frogbot] /apps/crm is already up at http://127.0.0.1:9696, but its build failed; it rebuilds on your next change',
      '[frogbot] last error: build failed (exit 1)',
    ]);
  });

  it('says an app in dev mode is hot reloading, with no build time', () => {
    expect(alreadyUp({ ...found, mode: 'dev', builtAt: '2026-11-12T11:57:30.000Z' }, now)).toEqual([
      '[frogbot] /apps/crm is already up at http://127.0.0.1:9696, in dev mode, hot reloading',
    ]);
  });

  it('leaves out the build time for a supervisor that never recorded one', () => {
    expect(alreadyUp(found, now)).toEqual([
      '[frogbot] /apps/crm is already up at http://127.0.0.1:9696, watching for changes',
    ]);
  });

  it.each([
    [0, '0 s'],
    [59_999, '59 s'],
    [60_000, '1 min'],
    [3_599_999, '59 min'],
    [3_600_000, '1 h'],
    [86_399_999, '23 h'],
    [2 * 86_400_000, '2 d'],
    [-5000, '0 s'],
  ])('rounds %i ms down to %s', (ms, text) => {
    expect(age(now - ms, now)).toBe(text);
  });
});
