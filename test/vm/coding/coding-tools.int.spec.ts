import { fileURLToPath } from 'node:url';

import type { FrogBotInstance } from 'frogbot';
import type { BashOutputResult } from 'frogbot/tools';
import { bash, bashKill, bashOutput, codingTools } from 'frogbot/tools';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { codingHarness, type User } from './harness.js';
import { policy, ran, usersSlug } from './shared.js';

const dirname = fileURLToPath(new URL('.', import.meta.url));

const SHOWN_BYTES = 50 * 1024 - 1024;

describe('coding tools: bash', () => {
  const harness = codingHarness(dirname);
  const { createUser, ctxOf, chatVMs, run } = harness;
  let frogbot: FrogBotInstance;
  let owner: User;

  beforeEach(() => {
    ({ frogbot, owner } = harness.state);
  });

  it('codingTools passes its options to every tool, none asking by default', () => {
    const tools = codingTools();

    expect(tools.slice(0, 3).map(({ slug }) => slug)).toEqual(['bash', 'bash_output', 'bash_kill']);
    expect(tools.every(({ approval }) => approval === false)).toBe(true);
    expect(codingTools({ approval: 'ask' }).every(({ approval }) => approval === 'ask')).toBe(true);
    expect(() => codingTools({ secrets: true } as never)).toThrow('unknown option `secrets`');
  });

  it('refuses a run with no chat', async () => {
    await expect(run('echo hi', {}, await ctxOf({ chatId: null }))).rejects.toThrow(
      'this run has no chat',
    );
    expect((await frogbot.vm.find({})).docs).toHaveLength(0);
  });

  it('makes one running VM for parallel first calls, owned by the run user, and reuses it', async () => {
    const results = await Promise.all(['one', 'two', 'three'].map(async (command) => run(command)));

    expect(results.map(({ output }) => output)).toEqual(['one\n', 'two\n', 'three\n']);

    const [made, ...others] = await chatVMs();

    expect(others).toHaveLength(0);
    expect(made).toMatchObject({
      owner: { collection: usersSlug, id: String(owner.id) },
      contextRefs: [{ collection: 'chats', id: harness.state.chatId }],
      environment: null,
      state: 'running',
    });

    await run('again');

    expect((await chatVMs()).map(({ id }) => id)).toEqual([made.id]);
  });

  it('does not let a participant take ownership before or during the first owner call', async () => {
    const other = await createUser('guest@example.com');
    const first = await ctxOf({ user: other });

    await expect(run('guest', {}, first)).rejects.toMatchObject({ status: 403 });
    expect(await chatVMs()).toHaveLength(0);

    const guest = await ctxOf({ user: other });
    const mine = await ctxOf();
    const both = await Promise.allSettled([run('guest', {}, guest), run('mine', {}, mine)]);

    expect(both.map(({ status }) => status)).toEqual(['rejected', 'fulfilled']);
    expect((await chatVMs()).map(({ owner }) => owner)).toEqual([
      { collection: usersSlug, id: String(owner.id) },
    ]);
    expect(ran.map(({ command }) => command)).toEqual(['mine']);
  });

  it('allows another person to run in an existing workspace when the app explicitly permits it', async () => {
    await run('mine');
    const other = await createUser('teammate@example.com');

    policy.read = () => true;
    policy.write = () => true;

    await run('team', {}, await ctxOf({ user: other }));

    expect(await chatVMs()).toHaveLength(1);
    expect(ran.map(({ command }) => command)).toEqual(['mine', 'team']);
  });

  it('finds a VM the app made for the chat, and keeps the oldest when there are two', async () => {
    const first = await frogbot.vm.create({
      user: owner,
      contextRefs: [{ collection: 'chats', id: harness.state.chatId }],
    });

    await frogbot.vm.create({
      user: owner,
      contextRefs: [{ collection: 'chats', id: harness.state.chatId }],
    });

    await run('echo');

    expect((await frogbot.vm.get({ id: first.id })).state).toBe('running');
    expect((await chatVMs()).filter(({ state }) => state === 'running')).toHaveLength(1);
  });

  it('runs bash -c with the non-interactive env, in workdir, and strips colour and progress', async () => {
    const result = await run('progress', { workdir: '/workspace/app' });

    expect(ran.at(-1)).toMatchObject({
      command: 'progress',
      cwd: '/workspace/app',
      env: { CI: '1', GIT_TERMINAL_PROMPT: '0', PAGER: 'cat', TERM: 'dumb' },
    });
    expect(result).toEqual({ output: 'green\n100%\ndone\n', truncated: false, exit: 0 });
    expect(bash().modelOutput!(result).text).toBe('Exit code 0.\ngreen\n100%\ndone\n');
  });

  it('cuts a failed 200 KiB build to its head and tail, exit first, with the full log in the VM', async () => {
    const result = await run('build');
    const { text } = bash().modelOutput!(result);

    expect(result).toMatchObject({ exit: 2, truncated: true });
    expect(result.outputPath).toMatch(/^\/tmp\/frogbot\/bash\/bash-run-1-call-\d+\.log$/);
    expect(text.startsWith('Exit code 2.\n1 x')).toBe(true);
    expect(text.endsWith('error TS2304: last line')).toBe(true);
    expect(text).toContain(`full output in ${result.outputPath}`);
    expect(text.split('\n').length).toBeLessThanOrEqual(2_000);
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(50 * 1024);

    const [made] = await chatVMs();
    const file = await frogbot.vm.files.read({ id: made.id, path: String(result.outputPath) });
    const full = await new Response(file.body).text();

    expect(full.split('\n')).toHaveLength(2_050);
    expect(full).toContain('1024 x');
  });

  it('returns a timeout as a result', async () => {
    const result = await run('hang', { timeout: 50 });

    expect(result).toMatchObject({ timeout: true, output: '' });
    expect(bash().modelOutput!(result).text).toContain('Timed out');
  });

  it('polls a background command to its exit, and kills another', async () => {
    const started = (await bash().execute(
      { command: 'wait 100', background: true },
      await ctxOf(),
    )) as { shellId: string };

    expect(started.shellId).toMatch(/^bash-run-1-call-/);

    let polled: BashOutputResult = { output: '', next: 0, running: true, more: false };

    for (let round = 0; polled.running && round < 20; round += 1) {
      polled = await bashOutput().execute(
        { shellId: started.shellId, after: polled.next },
        await ctxOf(),
      );
    }

    expect(polled).toMatchObject({ running: false, exit: 0, output: 'finished\n', next: 9 });

    const hung = (await bash().execute({ command: 'hang', background: true }, await ctxOf())) as {
      shellId: string;
    };

    expect(await bashOutput().execute({ shellId: hung.shellId }, await ctxOf())).toMatchObject({
      running: true,
    });

    await bashKill().execute({ shellId: hung.shellId }, await ctxOf());

    expect(await bashOutput().execute({ shellId: hung.shellId }, await ctxOf())).toMatchObject({
      running: false,
      signal: 'SIGKILL',
    });
  });

  it('starts a stopped chat VM again and runs the command', async () => {
    await run('first');

    const [made] = await chatVMs();

    await frogbot.vm.stop({ id: made.id });

    expect((await run('second')).output).toBe('second\n');
    expect((await frogbot.vm.get({ id: made.id })).state).toBe('running');
  });

  it("refuses a person who may read the chat's VM but not write it", async () => {
    await run('mine');

    const other = await createUser('reader@example.com');

    policy.read = () => true;
    policy.write = () => false;

    await expect(run('theirs', {}, await ctxOf({ user: other }))).rejects.toMatchObject({
      status: 403,
    });
    expect(ran.map(({ command }) => command)).toEqual(['mine']);
  });

  it("refuses another user in the chat who can't see its VM, instead of making them a second one", async () => {
    await run('mine');

    const before = (await chatVMs()).map(({ id }) => id);
    const other = await createUser('outsider@example.com');

    await expect(run('theirs', {}, await ctxOf({ user: other }))).rejects.toMatchObject({
      status: 403,
    });
    expect((await chatVMs()).map(({ id }) => id)).toEqual(before);
    expect(ran.map(({ command }) => command)).toEqual(['mine']);
  });

  it("makes a new VM when the chat's only VM failed to provision", async () => {
    const failed = await frogbot.vm.create({
      user: owner,
      contextRefs: [{ collection: 'chats', id: harness.state.chatId }],
    });

    await frogbot.update({
      collection: 'vms',
      id: failed.id,
      data: { state: 'failed', stateReason: 'image pull failed', binding: null },
      overrideAccess: true,
    });

    expect((await run('echo hi')).output).toBe('echo hi\n');
    expect((await chatVMs()).find(({ state }) => state === 'running')?.id).not.toBe(failed.id);
  });

  it('returns from bash_output while a background command keeps printing', async () => {
    await run('warm');

    let reads = 0;

    vi.spyOn(frogbot.vm.exec, 'read').mockImplementation(({ after }) => {
      reads += 1;

      return Promise.resolve({
        chunks: [{ offset: after, stream: 'stdout', data: new TextEncoder().encode('y\n') }],
        next: after + 2,
      });
    });

    const polled = await bashOutput().execute({ shellId: 'bash-yes' }, await ctxOf());

    expect(reads).toBeLessThanOrEqual(50);
    expect(polled).toMatchObject({ running: true, next: reads * 2 });
  });

  it('pages long bash_output by offset, so nothing in the middle is lost', async () => {
    await run('warm');

    const big = `${Array.from({ length: 4_000 }, (_, index) => `line ${index + 1}`).join('\n')}\n`;
    const bytes = new TextEncoder().encode(big);

    vi.spyOn(frogbot.vm.exec, 'read').mockImplementation(({ after }) =>
      Promise.resolve({
        chunks:
          after < bytes.byteLength
            ? [{ offset: after, stream: 'stdout', data: bytes.subarray(after) }]
            : [],
        next: bytes.byteLength,
        exit: { code: 1 },
      }),
    );

    const first = await bashOutput().execute({ shellId: 'bash-big' }, await ctxOf());

    expect(first).toMatchObject({ more: true, running: true });
    expect(first.output.startsWith('line 1\n')).toBe(true);
    expect(bashOutput().modelOutput!(first).text).toContain(`after: ${first.next}`);

    let output = first.output;
    let page = first;

    while (page.more) {
      page = await bashOutput().execute({ shellId: 'bash-big', after: page.next }, await ctxOf());
      output += page.output;
    }

    expect(output).toBe(big);
    expect(page).toMatchObject({ more: false, running: false, exit: 1 });
  });

  it("makes a new VM when the chat's only VM is lost", async () => {
    const lost = await frogbot.vm.create({
      user: owner,
      contextRefs: [{ collection: 'chats', id: harness.state.chatId }],
    });

    await frogbot.update({
      collection: 'vms',
      id: lost.id,
      data: { state: 'lost', binding: null },
      overrideAccess: true,
    });

    await expect(run('echo hi')).rejects.toThrow("everything in it that wasn't pushed is gone");
    expect((await run('echo hi')).output).toBe('echo hi\n');
    expect((await chatVMs()).find(({ state }) => state === 'running')?.id).not.toBe(lost.id);
  });

  it('keeps a character split across two chunks whole at the page split', async () => {
    await run('warm');
    const enc = new TextEncoder();
    const euro = enc.encode('\u20ac');
    const headLen = SHOWN_BYTES - 1;
    const all = new Uint8Array(headLen + 3 + 2);
    all.fill(0x61, 0, headLen - 1);
    all[headLen - 1] = euro[0];
    all.set(euro.subarray(1), headLen);
    all.set(enc.encode('b\n'), headLen + 2);
    const split = [
      { offset: 0, data: all.subarray(0, headLen) },
      { offset: headLen, data: all.subarray(headLen) },
    ];

    vi.spyOn(frogbot.vm.exec, 'read').mockImplementation(({ after }) =>
      Promise.resolve({
        chunks: split
          .filter((c) => c.offset + c.data.byteLength > after)
          .map((c) =>
            c.offset >= after
              ? { ...c, stream: 'stdout' as const }
              : {
                  offset: after,
                  stream: 'stdout' as const,
                  data: c.data.subarray(after - c.offset),
                },
          ),
        next: all.byteLength,
        exit: { code: 0 },
      }),
    );

    let page = await bashOutput().execute({ shellId: 'bash-mb' }, await ctxOf());
    let out = page.output;
    const nexts = [page.next];

    while (page.more && nexts.length < 5) {
      page = await bashOutput().execute({ shellId: 'bash-mb', after: page.next }, await ctxOf());
      out += page.output;
      nexts.push(page.next);
    }

    expect(out).toBe(new TextDecoder().decode(all));
  });

  it('shows lost output once and pages on past it', async () => {
    await run('warm');
    const big = new TextEncoder().encode(
      `${Array.from({ length: 3_000 }, (_, i) => `l${i}`).join('\n')}\n`,
    );

    vi.spyOn(frogbot.vm.exec, 'read').mockImplementation(({ after }) => {
      const from = Math.max(after, 100);

      return Promise.resolve({
        chunks:
          from < 100 + big.byteLength
            ? [{ offset: from, stream: 'stdout', data: big.subarray(from - 100) }]
            : [],
        next: 100 + big.byteLength,
        ...(after < 100 ? { lost: { from: after, to: 100 } } : {}),
        exit: { code: 0 },
      });
    });

    let page = await bashOutput().execute({ shellId: 'bash-lost' }, await ctxOf());
    let out = page.output;

    while (page.more) {
      page = await bashOutput().execute({ shellId: 'bash-lost', after: page.next }, await ctxOf());
      out += page.output;
    }

    expect(out.match(/was lost/g)).toHaveLength(1);
    expect(out.replace(/\n?\[output from byte 0 to 100 was lost\]\n/, '')).toBe(
      new TextDecoder().decode(big),
    );
  });

  it('moves on through output that is all UTF-8 continuation bytes', async () => {
    await run('warm');
    const bin = new Uint8Array(200_000).fill(0x80);

    vi.spyOn(frogbot.vm.exec, 'read').mockImplementation(({ after }) =>
      Promise.resolve({
        chunks:
          after < bin.byteLength
            ? [{ offset: after, stream: 'stdout', data: bin.subarray(after) }]
            : [],
        next: bin.byteLength,
        exit: { code: 0 },
      }),
    );

    const page = await bashOutput().execute({ shellId: 'bash-bin' }, await ctxOf());

    expect(page.next).toBeGreaterThan(0);
  });
});
