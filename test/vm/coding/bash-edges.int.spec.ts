import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { FrogBot } from 'frogbot';
import type { BashOutputResult, BashResult } from 'frogbot/tools';
import { bash, bashOutput } from 'frogbot/tools';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { codingHarness } from './harness.js';
import { HUGE_LINES, ran } from './shared.js';

const dirname = fileURLToPath(new URL('.', import.meta.url));

const SHOWN_BYTES = 50 * 1024 - 1024;

describe('coding tools: bash edge cases', () => {
  const harness = codingHarness(dirname);
  const { createUser, ctxOf, chatVMs, run } = harness;
  let frogbot: FrogBot;

  beforeEach(() => {
    ({ frogbot } = harness.state);
  });

  function serve(bytes: () => Uint8Array, exited: () => boolean) {
    vi.spyOn(frogbot.vm.exec, 'read').mockImplementation(({ after }) => {
      const all = bytes();

      return Promise.resolve({
        chunks:
          after < all.byteLength
            ? [{ offset: after, stream: 'stdout' as const, data: all.subarray(after) }]
            : [],
        next: Math.max(after, all.byteLength),
        ...(exited() ? { exit: { code: 0 } } : {}),
      });
    });
  }

  it('streams whole characters before exit and keeps the result across interleaved streams', async () => {
    const seen: string[] = [];

    vi.spyOn(frogbot.vm.exec, 'run').mockImplementation(async function* () {
      const frog = new TextEncoder().encode('🐸');
      yield { type: 'output', stream: 'stdout', data: frog.slice(0, 2) } as const;
      yield { type: 'output', stream: 'stderr', data: new TextEncoder().encode('note ') } as const;
      yield { type: 'output', stream: 'stdout', data: frog.slice(2) } as const;

      await vi.waitFor(() => expect(seen.join('')).toBe('note 🐸'));

      yield { type: 'lost', from: 9, to: 12 } as const;
      yield { type: 'exit', code: 2 } as const;
    });

    const result = await run(
      'build',
      {},
      { ...(await ctxOf()), output: (text) => seen.push(text) },
    );

    expect(seen.join('')).toBe('note 🐸\n[output from byte 9 to 12 was lost]\n');
    expect(result).toEqual({ exit: 2, output: seen.join(''), truncated: false });
  });

  it('propagates Stop after the first output without restarting the command', async () => {
    const stop = new AbortController();
    const exec = vi.spyOn(frogbot.vm.exec, 'run').mockImplementation(async function* ({ signal }) {
      yield {
        type: 'output',
        stream: 'stdout',
        data: new TextEncoder().encode('started'),
      } as const;

      await vi.waitFor(() => expect(signal?.aborted).toBe(true));
      signal?.throwIfAborted();
      yield { type: 'exit', code: 0 } as const;
    });

    await expect(
      run(
        'build',
        {},
        { ...(await ctxOf()), abortSignal: stop.signal, output: () => stop.abort() },
      ),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(exec).toHaveBeenCalledTimes(1);
  });

  it("runs a later turn's command when the provider reuses the tool call id", async () => {
    const first = await run(
      'echo first',
      {},
      await ctxOf({ runId: 'run-a', toolCallId: 'call_0' }),
    );

    const second = await run(
      'echo second',
      {},
      await ctxOf({ runId: 'run-b', toolCallId: 'call_0' }),
    );

    expect(ran.map(({ command }) => command)).toEqual(['echo first', 'echo second']);
    expect([first.output, second.output]).toEqual(['echo first\n', 'echo second\n']);
  });

  it.skipIf(process.platform === 'win32')(
    'prefers Bash but runs once with only sh installed',
    async () => {
      const exec = vi.spyOn(frogbot.vm.exec, 'run');
      const input = `printf '%s' "$0" ':$1 with spaces'; exit 7`;

      await run(input);

      const command = exec.mock.calls[0][0].command as string[];

      expect(command).toEqual(['sh', '-c', expect.any(String), 'sh', input]);

      const bin = mkdtempSync(join(tmpdir(), 'frogbot-shell-'));
      const execute = () =>
        spawnSync(command[0], command.slice(1), {
          env: { PATH: bin, NODE_ENV: 'test' },
          encoding: 'utf8',
        });

      onTestFinished(() => rmSync(bin, { recursive: true, force: true }));
      symlinkSync('/bin/sh', join(bin, 'sh'));

      expect(execute()).toMatchObject({ status: 7, stdout: 'sh:$1 with spaces' });

      symlinkSync('/bin/bash', join(bin, 'bash'));

      expect(execute()).toMatchObject({ status: 7, stdout: 'bash:$1 with spaces' });
    },
  );

  it('does not launch a background command if stopped while the VM starts', async () => {
    const stop = new AbortController();
    const start = frogbot.vm.start.bind(frogbot.vm);
    const launch = vi.spyOn(frogbot.vm.exec, 'start');

    vi.spyOn(frogbot.vm, 'start').mockImplementationOnce(async (args) => {
      const vm = await start(args);

      stop.abort();

      return vm;
    });

    await expect(
      bash().execute(
        { command: 'build', background: true },
        { ...(await ctxOf()), abortSignal: stop.signal },
      ),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(launch).not.toHaveBeenCalled();
    expect(ran).toEqual([]);
  });

  it('starts a second background command when the provider reuses the tool call id', async () => {
    const start = async (command: string, runId: string) =>
      (await bash().execute(
        { command, background: true },
        await ctxOf({ runId, toolCallId: '0' }),
      )) as { shellId: string };

    const one = await start('hang', 'run-a');
    const two = await start('wait 10', 'run-b');

    expect(two.shellId).not.toBe(one.shellId);
    expect(ran.map(({ command }) => command)).toEqual(['hang', 'wait 10']);
  });

  it("a new chat that reuses a deleted chat's id does not land in the old chat's VM", async () => {
    const chatA = await frogbot.create({
      collection: 'chats',
      data: { user: harness.state.owner.id },
      overrideAccess: true,
    });

    await run('secret > a.txt', {}, await ctxOf({ chatId: String(chatA.id) }));
    const [vmA] = await chatVMs(String(chatA.id));

    await frogbot.delete({ collection: 'chats', id: chatA.id, overrideAccess: true });
    const chatB = await frogbot.create({ collection: 'chats', data: {}, overrideAccess: true });
    const userB = await createUser('b@example.com');

    expect(String(chatB.id)).toBe(String(chatA.id));

    const runSpy = vi.spyOn(frogbot.vm.exec, 'run');

    await run(
      'ls',
      {},
      await ctxOf({ chatId: String(chatB.id), user: userB, overrideAccess: true }),
    );

    const ranIn = runSpy.mock.calls.map(([args]) => args.id);

    expect(ranIn).toHaveLength(1);
    expect(ranIn[0]).not.toBe(vmA.id);
    expect((await chatVMs(String(chatB.id))).map(({ id }) => id)).toContain(ranIn[0]);
  });

  it('keeps a character split across two bash_output calls of a running command', async () => {
    await run('warm');
    const all = new TextEncoder().encode('a\u20acb\n');
    let arrived = 3;

    serve(
      () => all.subarray(0, arrived),
      () => arrived === all.byteLength,
    );

    const first = await bashOutput().execute({ shellId: 'bash-run' }, await ctxOf());

    arrived = all.byteLength;
    const second = await bashOutput().execute(
      { shellId: 'bash-run', after: first.next },
      await ctxOf(),
    );

    expect(first).toMatchObject({ running: true, output: 'a', next: 1 });
    expect(first.output + second.output).toBe('a\u20acb\n');
  });

  it('holds back an unfinished colour code at the end of a running command', async () => {
    await run('warm');
    const all = new TextEncoder().encode('ok \u001b[32mgreen\u001b[0m\n');
    let arrived = 5;

    serve(
      () => all.subarray(0, arrived),
      () => arrived === all.byteLength,
    );

    const first = await bashOutput().execute({ shellId: 'bash-colour' }, await ctxOf());

    arrived = all.byteLength;
    const second = await bashOutput().execute(
      { shellId: 'bash-colour', after: first.next },
      await ctxOf(),
    );

    expect(first).toMatchObject({ output: 'ok ', next: 3 });
    expect(second.output).toBe('green\n');
  });

  it('strips an ANSI colour that a bash_output page split down the middle', async () => {
    await run('warm');
    const bytes = new TextEncoder().encode(
      `${'a'.repeat(SHOWN_BYTES - 3)}\u001b[32mgreen\u001b[0m\r100%\n`,
    );

    serve(
      () => bytes,
      () => true,
    );

    let page: BashOutputResult = await bashOutput().execute({ shellId: 'bash-c' }, await ctxOf());
    let out = page.output;

    while (page.more) {
      page = await bashOutput().execute({ shellId: 'bash-c', after: page.next }, await ctxOf());
      out += page.output;
    }

    expect(out).not.toContain('\u001b');
    expect(out).toBe(`${'a'.repeat(SHOWN_BYTES - 3)}100%\n`);
  });

  it('saves the whole log of output far past what it keeps in memory, and shows its head and tail', async () => {
    const result: BashResult = await run('huge');
    const { text } = bash().modelOutput!(result);

    expect(result).toMatchObject({ exit: 1, truncated: true });
    expect(text.startsWith('Exit code 1.\n1 x')).toBe(true);
    expect(text.endsWith(`${HUGE_LINES} ${'x'.repeat(99)}\nerror: last line`)).toBe(true);
    expect(text).toContain(`of ${HUGE_LINES + 1}; full output in ${result.outputPath}`);
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(50 * 1024);

    const [made] = await chatVMs();
    const file = await frogbot.vm.files.read({ id: made.id, path: String(result.outputPath) });
    const lines = (await new Response(file.body).text()).split('\n');

    expect(lines).toHaveLength(HUGE_LINES + 2);
    expect(lines[HUGE_LINES / 2 - 1]).toBe(`${HUGE_LINES / 2} ${'x'.repeat(99)}`);
    expect(lines.at(-2)).toBe('error: last line');
  });
});
