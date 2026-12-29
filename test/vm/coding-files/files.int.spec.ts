import { fileURLToPath } from 'node:url';

import type { FrogBot } from 'frogbot';
import type {
  EditResult,
  GlobResult,
  GrepResult,
  ReadDirectory,
  ReadMedia,
  ReadText,
  ToolApprovalOption,
  WriteResult,
} from 'frogbot/tools';
import { codingTools, edit, glob, grep, read, write } from 'frogbot/tools';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BootedFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../../__helpers/shared/clearAndSeed/index.js';
import { usersSlug, vmState } from './shared.js';

const dirname = fileURLToPath(new URL('.', import.meta.url));

type User = NonNullable<Parameters<FrogBot['vm']['get']>[0]['user']>;

type Ctx = Parameters<ReturnType<typeof read>['execute']>[1];

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

let calls = 0;

describe('coding tools: files', () => {
  let booted: BootedFrogBot;
  let frogbot: FrogBot;
  let owner: User;
  let chatId: string | number;

  async function ctxOf(): Promise<Ctx> {
    const req = await frogbot.createRequest({});

    req.user = owner;
    calls += 1;

    return {
      req,
      agent: { slug: 'coder', runId: 'run-1', toolCallId: `call-${calls}`, chatId },
      overrideAccess: false,
    };
  }

  async function call<T>(tool: { execute: unknown }, input: Record<string, unknown>): Promise<T> {
    const execute = tool.execute as (input: unknown, ctx: Ctx) => Promise<T>;

    return execute(input, await ctxOf());
  }

  async function vmId(): Promise<string> {
    const { docs } = await frogbot.vm.find({ contextRef: { collection: 'chats', id: chatId } });

    return docs[0].id;
  }

  async function fileText(path: string): Promise<string> {
    const { body } = await frogbot.vm.files.read({ id: await vmId(), path });

    return new Response(body).text();
  }

  async function put(path: string, content: string | Uint8Array) {
    await call<WriteResult>(write(), { path, content: 'seed' });

    await frogbot.vm.files.write({
      id: await vmId(),
      path,
      body: typeof content === 'string' ? new TextEncoder().encode(content) : content,
    });
  }

  beforeAll(async () => {
    booted = await bootFrogBot(dirname);
    frogbot = booted.frogbot;
  });

  afterAll(async () => {
    await booted?.shutdown();
  });

  beforeEach(async () => {
    await clearAndSeed(frogbot, 'empty');

    const user = await frogbot.create({
      collection: usersSlug,
      data: { email: 'coder@example.com', password: 'frogbot-test-password' },
      overrideAccess: true,
    });

    owner = { ...user, collection: usersSlug };

    const chat = await frogbot.create({
      collection: 'chats',
      data: { user: owner.id },
      overrideAccess: true,
    });

    chatId = chat.id;
  });

  afterEach(() => {
    vmState.noRipgrep = false;
    vi.restoreAllMocks();
  });

  it('codingTools returns all eight tools, none asking by default', () => {
    const tools = codingTools();

    expect(tools.map(({ slug }) => slug)).toEqual([
      'bash',
      'bash_output',
      'bash_kill',
      'read',
      'write',
      'edit',
      'glob',
      'grep',
    ]);
    expect(tools.every(({ approval }) => approval === false)).toBe(true);
    expect(read({ approval: 'ask' }).approval).toBe('ask');
    expect(() => edit({ secrets: true } as never)).toThrow('unknown option `secrets`');
  });

  it("asks before reading a .env file with the docs' approval rule, but not .env.example", async () => {
    const guarded = read({
      approval: ({ input }) => {
        const { path } = input as { path: string };

        return /(^|\/)\.env(\.(?!example$)[^/]+)?$/.test(path) ? 'ask' : false;
      },
    });

    const rule = guarded.approval as Exclude<typeof guarded.approval, string | false | undefined>;
    const ask = async (path: string) =>
      rule({ input: { path }, req: {} as never, agent: {} as never, tool: { slug: 'read' } });

    expect(await ask('.env')).toBe('ask');
    expect(await ask('app/.env.local')).toBe('ask');
    expect(await ask('.env.example')).toBe(false);
    expect(await ask('app/.env.example')).toBe(false);
    expect(await ask('src/env.ts')).toBe(false);
    expect(await ask('.envrc')).toBe(false);
  });

  it("lets the options' JSDoc approval rule pass a bash command without asking", async () => {
    const approval: ToolApprovalOption = ({ input }) =>
      /(^|\/)\.env(\.(?!example$)[^/]+)?$/.test((input as { path?: string }).path ?? '')
        ? 'ask'
        : false;

    const call = async (slug: string, input: unknown) => {
      const tool = codingTools({ approval }).find((each) => each.slug === slug);
      const rule = tool?.approval as Exclude<ToolApprovalOption, string | boolean>;

      return rule({ input, req: {} as never, agent: {} as never, tool: { slug } });
    };

    expect(await call('bash', { command: 'ls' })).toBe(false);
    expect(await call('edit', { path: 'app/.env', oldString: 'A', newString: 'B' })).toBe('ask');
  });

  it('draws bash with the terminal card and edit and write with the diff card, all folding', () => {
    expect(
      Object.fromEntries(
        codingTools().map(({ slug, component, ownRow, panel }) => [
          slug,
          { component, ownRow, panel },
        ]),
      ),
    ).toEqual({
      bash: { component: '@frogbotai/ui/chat#BashToolRender' },
      bash_output: {},
      bash_kill: {},
      read: {},
      write: { component: '@frogbotai/ui/chat#EditToolRender' },
      edit: { component: '@frogbotai/ui/chat#EditToolRender' },
      glob: {},
      grep: {},
    });
  });

  it('writes a file and its directories with no read first, then reads it back numbered', async () => {
    const written = await call<WriteResult>(write(), {
      path: 'src/deep/app.ts',
      content: 'one\ntwo\nthree\n',
    });

    expect(written).toEqual({ path: 'src/deep/app.ts', created: true, bytes: 14 });

    const page = await call<ReadText>(read(), { path: 'src/deep/app.ts' });

    expect(page).toEqual({
      type: 'text',
      path: 'src/deep/app.ts',
      offset: 1,
      lines: ['one', 'two', 'three'],
      truncated: false,
    });
    expect(read().modelOutput!(page).text).toBe(
      'Read file src/deep/app.ts, lines 1-3.\n1: one\n2: two\n3: three',
    );
    expect(
      (await call<WriteResult>(write(), { path: 'src/deep/app.ts', content: 'x' })).created,
    ).toBe(false);
  });

  it('pages a long file by 2000 lines and by offset, and refuses an offset past the end', async () => {
    await put(
      'big.txt',
      Array.from({ length: 2_500 }, (_, index) => `line ${index + 1}`).join('\n'),
    );

    const first = await call<ReadText>(read(), { path: 'big.txt' });

    expect(first.lines).toHaveLength(2_000);
    expect(first).toMatchObject({ truncated: true, next: 2_001 });
    expect(read().modelOutput!(first).text).toContain('[More left: call again with offset: 2001]');

    const rest = await call<ReadText>(read(), { path: 'big.txt', offset: 2_001 });

    expect(rest.lines.at(-1)).toBe('line 2500');
    expect(rest.truncated).toBe(false);

    const some = await call<ReadText>(read(), { path: 'big.txt', offset: 10, limit: 2 });

    expect(some).toMatchObject({ lines: ['line 10', 'line 11'], truncated: true, next: 12 });
    await expect(call(read(), { path: 'big.txt', offset: 3_000 })).rejects.toThrow('past the end');
  });

  it('stops a page at 50 KiB and cuts a very long line', async () => {
    await put(
      'wide.txt',
      `${'a'.repeat(5_000)}\n${Array.from({ length: 100 }, () => 'b'.repeat(1_000)).join('\n')}`,
    );

    const page = await call<ReadText>(read(), { path: 'wide.txt' });

    expect(page.lines[0]).toMatch(/^a{2000}… \(line cut to 2000 characters\)$/);
    expect(Buffer.byteLength(page.lines.join('\n'))).toBeLessThanOrEqual(50 * 1024);
    expect(page.truncated).toBe(true);
  });

  it('lists a directory, refuses a binary file, and says what is missing', async () => {
    await put('dir/a.txt', 'a');
    await put('dir/sub/b.txt', 'b');
    await put('blob.bin', Uint8Array.from([1, 2, 0, 3]));

    const listed = await call<ReadDirectory>(read(), { path: 'dir' });

    expect(listed).toMatchObject({ type: 'directory', entries: ['a.txt', 'sub/'] });
    await expect(call(read(), { path: 'blob.bin' })).rejects.toThrow('binary file');
    await expect(call(read(), { path: 'nope.txt' })).rejects.toThrow("Nothing is at 'nope.txt'");
  });

  it('saves a PNG as a chat asset and shows it to the model', async () => {
    await put('shot.png', PNG);

    const media = await call<ReadMedia>(read(), { path: 'shot.png' });

    expect(media).toMatchObject({ type: 'media', mimeType: 'image/png', size: PNG.byteLength });
    expect(media.asset).toMatch(/^asset:/);
    expect(read().modelOutput!(media)).toEqual({
      text: `Read image shot.png (${PNG.byteLength} bytes).`,
      files: [media.asset],
    });
  });

  it('refuses an image over 20 MiB', async () => {
    const huge = new Uint8Array(21 * 1024 * 1024);

    huge.set(PNG);
    await put('huge.png', huge);

    await expect(call(read(), { path: 'huge.png' })).rejects.toThrow('up to 20971520');
  });

  it('edits once, keeping CRLF, and refuses a missing or doubled match naming the closest lines', async () => {
    await put('app.ts', 'const a = 1;\r\nconst b = 2;\r\nconst b2 = 2;\r\n');

    const edited = await call<EditResult>(edit(), {
      path: 'app.ts',
      oldString: 'const a = 1;\nconst b = 2;',
      newString: 'const a = 10;\nconst b = 20;',
    });

    expect(edited).toEqual({ path: 'app.ts', replacements: 1 });
    expect(await fileText('app.ts')).toBe('const a = 10;\r\nconst b = 20;\r\nconst b2 = 2;\r\n');

    await expect(
      call(edit(), { path: 'app.ts', oldString: 'const c = 20;', newString: 'x' }),
    ).rejects.toThrow(/closest lines are:\n2: const b = 20;/);
    await expect(
      call(edit(), { path: 'app.ts', oldString: 'const', newString: 'let' }),
    ).rejects.toThrow('matches 3 places');

    const all = await call<EditResult>(edit(), {
      path: 'app.ts',
      oldString: 'const',
      newString: 'let',
      replaceAll: true,
    });

    expect(all.replacements).toBe(3);
    expect(await fileText('app.ts')).toBe('let a = 10;\r\nlet b = 20;\r\nlet b2 = 2;\r\n');
  });

  it('matches curly quotes, dashes and trailing whitespace when the exact text is not there', async () => {
    await put('doc.md', 'He said “hi” — twice.   \nnext\n');

    await call(edit(), {
      path: 'doc.md',
      oldString: 'He said "hi" - twice.',
      newString: 'Said hi.',
    });

    expect(await fileText('doc.md')).toBe('Said hi.   \nnext\n');

    await put('pad.txt', 'alpha   \nbeta\t\ngamma\n');
    await call(edit(), { path: 'pad.txt', oldString: 'alpha\nbeta\n', newString: 'AB\n' });

    expect(await fileText('pad.txt')).toBe('AB\ngamma\n');
  });

  function stopAfterMkdir(stop: AbortController) {
    const { files } = frogbot.vm;
    const mkdir = files.mkdir.bind(files);

    vi.spyOn(files, 'mkdir').mockImplementationOnce(async (args) => {
      await mkdir(args);
      stop.abort();
    });
  }

  it('skips a stopped write when it reaches the front of the VM queue', async () => {
    await put('pending.txt', 'keep');

    const stop = new AbortController();
    const stat = vi.spyOn(frogbot.vm.files, 'stat');
    const first = await ctxOf();
    const second = { ...(await ctxOf()), abortSignal: stop.signal };

    stopAfterMkdir(stop);

    const active = write().execute({ path: 'first.txt', content: 'saved' }, first);
    const queued = write().execute({ path: 'pending.txt', content: 'lost' }, second);

    await expect(queued).rejects.toMatchObject({ name: 'AbortError' });

    await active;

    expect(stat.mock.calls.some(([args]) => args.path === 'pending.txt')).toBe(false);
    expect(await fileText('first.txt')).toBe('saved');
    expect(await fileText('pending.txt')).toBe('keep');
  });

  it('does not make new directories when stopped during a path check', async () => {
    const stop = new AbortController();
    const mkdir = vi.spyOn(frogbot.vm.files, 'mkdir');

    vi.spyOn(frogbot.vm.files, 'stat').mockImplementationOnce(() => {
      stop.abort();

      return Promise.resolve(null);
    });

    await expect(
      write().execute(
        { path: 'new/file.txt', content: 'cancelled' },
        { ...(await ctxOf()), abortSignal: stop.signal },
      ),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(mkdir).not.toHaveBeenCalled();
  });

  it('does not overwrite a file when stopped while preparing its directory', async () => {
    await put('file.txt', 'keep');

    const stop = new AbortController();

    stopAfterMkdir(stop);

    await expect(
      write().execute(
        { path: 'file.txt', content: 'lost' },
        { ...(await ctxOf()), abortSignal: stop.signal },
      ),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(await fileText('file.txt')).toBe('keep');
  });

  it('does not apply a stopped edit after the read completes', async () => {
    await put('file.txt', 'keep');

    const stop = new AbortController();
    const { files } = frogbot.vm;
    const original = files.read.bind(files);

    vi.spyOn(files, 'read').mockImplementationOnce(async (args) => {
      const result = await original(args);

      stop.abort();

      return result;
    });

    await expect(
      edit().execute(
        { path: 'file.txt', oldString: 'keep', newString: 'lost' },
        { ...(await ctxOf()), abortSignal: stop.signal },
      ),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(await fileText('file.txt')).toBe('keep');
  });

  it('refuses an edit when the file changes between its read and its write', async () => {
    await put('race.ts', 'value = 1\n');

    const id = await vmId();
    const original = frogbot.vm.files.read.bind(frogbot.vm.files);

    vi.spyOn(frogbot.vm.files, 'read').mockImplementationOnce(async (args) => {
      const result = await original(args);

      await frogbot.vm.files.write({
        id,
        path: 'race.ts',
        body: new TextEncoder().encode('value = 1\n// lint\n'),
      });

      return result;
    });

    await expect(
      call(edit(), { path: 'race.ts', oldString: 'value = 1', newString: 'value = 2' }),
    ).rejects.toThrow('changed while it was being edited');
    expect(await fileText('race.ts')).toBe('value = 1\n// lint\n');
  });

  it('runs parallel edits of one file one at a time, so both land', async () => {
    await put('both.ts', 'a = 1\nb = 1\n');

    await Promise.all([
      call(edit(), { path: 'both.ts', oldString: 'a = 1', newString: 'a = 2' }),
      call(edit(), { path: 'both.ts', oldString: 'b = 1', newString: 'b = 2' }),
    ]);

    expect(await fileText('both.ts')).toBe('a = 2\nb = 2\n');
  });

  it('refuses to edit a file that is not UTF-8, leaving its bytes alone', async () => {
    const latin1 = Uint8Array.from([0x63, 0x61, 0x66, 0xe9, 0x0a, 0x78, 0x3d, 0x31, 0x0a]);

    await put('latin1.txt', latin1);

    await expect(
      call(edit(), { path: 'latin1.txt', oldString: 'x=1', newString: 'x=2' }),
    ).rejects.toThrow('not UTF-8 text');

    const { body } = await frogbot.vm.files.read({ id: await vmId(), path: 'latin1.txt' });

    expect(new Uint8Array(await new Response(body).arrayBuffer())).toEqual(latin1);
  });

  it('names the lines of an ambiguous match', async () => {
    await put('dup.ts', 'a\nconst x = 1;\nb\nconst x = 1;\n');

    await expect(
      call(edit(), { path: 'dup.ts', oldString: 'const x = 1;', newString: 'y' }),
    ).rejects.toThrow('at lines 2, 4');
  });

  it('runs parallel edits one at a time when one names the file by its absolute path', async () => {
    await put('both.ts', 'a = 1\nb = 1\n');

    await Promise.all([
      call(edit(), { path: 'both.ts', oldString: 'a = 1', newString: 'a = 2' }),
      call(edit(), { path: '/workspace/both.ts', oldString: 'b = 1', newString: 'b = 2' }),
    ]);

    expect(await fileText('both.ts')).toBe('a = 2\nb = 2\n');
  });

  it('refuses to write or edit through a symlink', async () => {
    await put('real/file.ts', 'x\n');

    const stat = frogbot.vm.files.stat.bind(frogbot.vm.files);

    vi.spyOn(frogbot.vm.files, 'stat').mockImplementation(async (args) =>
      args.path === 'linked' || args.path === 'link.ts'
        ? { type: 'symlink', size: 0, mtimeMs: 0, target: '/etc' }
        : stat(args),
    );

    await expect(call(write(), { path: 'linked/passwd', content: 'x' })).rejects.toThrow(
      "goes through the symlink 'linked'",
    );
    await expect(call(edit(), { path: 'link.ts', oldString: 'x', newString: 'y' })).rejects.toThrow(
      "'link.ts' is a symlink",
    );
    await expect(call(write(), { path: 'real/file.ts', content: 'y' })).resolves.toMatchObject({
      created: false,
    });
  });

  it('finds files by glob, sorted, capped by limit, leaving hidden files out', async () => {
    await put('src/b.ts', '');
    await put('src/a.ts', '');
    await put('src/c.js', '');
    await put('.secret/x.ts', '');

    const found = await call<GlobResult>(glob(), { pattern: '**/*.ts' });

    expect(found).toEqual({ files: ['src/a.ts', 'src/b.ts'], truncated: false });
    expect(await call<GlobResult>(glob(), { pattern: '**/*.ts', limit: 1 })).toEqual({
      files: ['src/a.ts'],
      truncated: true,
    });
  });

  it('leaves hidden and ignored files out of a glob that matches everything', async () => {
    await put('.git/HEAD', '');
    await put('.todo', '');
    await put('node_modules/a/index.js', '');
    await put('src/a.ts', '');

    expect(await call<GlobResult>(glob(), { pattern: '**/*' })).toEqual({
      files: ['src/a.ts'],
      truncated: false,
    });
  });

  it('finds hidden files when the pattern names them, but never the .git folder', async () => {
    await put('.git/HEAD', '');
    await put('.github/workflows/ci.yml', '');
    await put('.env.example', '');
    await put('src/a.ts', '');

    const files = async (pattern: string) => (await call<GlobResult>(glob(), { pattern })).files;

    expect(await files('.github/**')).toEqual(['.github/workflows/ci.yml']);
    expect(await files('**/.env*')).toEqual(['.env.example']);
    expect(await files('{.github,src}/**')).toEqual(['.github/workflows/ci.yml', 'src/a.ts']);
    expect(await files('.git/**')).toEqual([]);
  });

  it('reads a pattern that starts with ./ or / from the searched directory', async () => {
    await put('src/a.ts', '');

    expect((await call<GlobResult>(glob(), { pattern: './src/*.ts' })).files).toEqual(['src/a.ts']);
    expect((await call<GlobResult>(glob(), { pattern: '/src/*.ts' })).files).toEqual(['src/a.ts']);
  });

  it('greps hidden files, but not the .git folder', async () => {
    await put('.github/ci.yml', 'needle\n');
    await put('.git/config', 'needle\n');

    expect((await call<GrepResult>(grep(), { pattern: 'needle' })).matches).toEqual([
      { path: '.github/ci.yml', line: 1, text: 'needle' },
    ]);
  });

  it('greps with line numbers, literal and case options, and an include glob', async () => {
    await put('src/a.ts', 'const Foo = 1;\nfoo();\n');
    await put('src/b.md', 'foo (x)\n');

    const plain = await call<GrepResult>(grep(), { pattern: 'foo' });

    expect(plain.matches).toEqual([
      { path: 'src/a.ts', line: 2, text: 'foo();' },
      { path: 'src/b.md', line: 1, text: 'foo (x)' },
    ]);

    const loose = await call<GrepResult>(grep(), {
      pattern: 'foo',
      caseSensitive: false,
      include: '*.ts',
    });

    expect(loose.matches.map(({ line }) => line)).toEqual([1, 2]);
    expect((await call<GrepResult>(grep(), { pattern: '(x)', literal: true })).matches).toEqual([
      { path: 'src/b.md', line: 1, text: 'foo (x)' },
    ]);
    expect(grep().modelOutput!(plain).text).toBe(
      'src/a.ts:\n  2: foo();\n\nsrc/b.md:\n  1: foo (x)',
    );
  });

  it('refuses an image over 20 MiB behind a symlink, whatever stat says', async () => {
    const big = new Uint8Array(21 * 1024 * 1024);

    big.set(PNG);
    await put('real.png', big);

    const ctx = await ctxOf();
    const { files } = ctx.req.frogbot.vm;
    const stat = files.stat.bind(files);
    const readFile = files.read.bind(files);

    vi.spyOn(files, 'stat').mockImplementation(async (args) =>
      args.path === 'l.png'
        ? { type: 'symlink', size: 8, mtimeMs: 0, target: 'real.png' }
        : stat(args),
    );

    vi.spyOn(files, 'read').mockImplementation(async (args) =>
      readFile(args.path === 'l.png' ? { ...args, path: 'real.png' } : args),
    );

    await expect(
      (read().execute as (input: unknown, ctx: Ctx) => Promise<ReadMedia>)({ path: 'l.png' }, ctx),
    ).rejects.toThrow('up to 20971520');
  });

  it('reads a one-line file in time linear in its size', async () => {
    const timeOf = async (megabytes: number) => {
      const path = `one-${megabytes}.txt`;

      await put(path, new Uint8Array(megabytes * 1024 * 1024).fill(0x61));

      const ctx = await ctxOf();
      const { files } = ctx.req.frogbot.vm;
      const readFile = files.read.bind(files);

      vi.spyOn(files, 'read').mockImplementation(async (args) => {
        const found = await readFile(args);
        const whole = new Uint8Array(await new Response(found.body).arrayBuffer());
        let at = 0;

        return {
          stat: found.stat,
          body: new ReadableStream<Uint8Array>({
            pull(controller) {
              if (at >= whole.byteLength) return controller.close();

              controller.enqueue(whole.subarray(at, at + 64 * 1024));
              at += 64 * 1024;
            },
          }),
        };
      });

      const started = performance.now();
      const execute = read().execute as (input: unknown, ctx: Ctx) => Promise<ReadText>;
      const page = await execute({ path }, ctx);
      const took = performance.now() - started;

      vi.restoreAllMocks();

      expect(page.lines).toHaveLength(1);
      expect(page.lines[0]?.startsWith('a'.repeat(2_000))).toBe(true);

      return took;
    };

    const small = await timeOf(5);
    const large = await timeOf(20);

    expect(large).toBeLessThan(Math.max(small * 8, 1_000));
  }, 120_000);

  it('matches glob and include from path, as ripgrep does from its working directory', async () => {
    await put('src/a/b.ts', 'foo\n');
    await put('src/c.ts', 'foo\n');

    expect(await call<GlobResult>(glob(), { pattern: 'a/*.ts', path: 'src' })).toEqual({
      files: ['src/a/b.ts'],
      truncated: false,
    });

    const included = await call<GrepResult>(grep(), {
      pattern: 'foo',
      path: 'src',
      include: 'a/*.ts',
    });

    expect(included.matches).toEqual([{ path: 'src/a/b.ts', line: 1, text: 'foo' }]);
    expect(
      (await call<GrepResult>(grep(), { pattern: 'foo', path: 'src/a/b.ts' })).matches,
    ).toEqual([{ path: 'src/a/b.ts', line: 1, text: 'foo' }]);
  });

  it('says when the VM has no ripgrep', async () => {
    await put('a.ts', '');
    vmState.noRipgrep = true;

    await expect(call(grep(), { pattern: 'x' })).rejects.toThrow("ripgrep (`rg`) isn't installed");
    await expect(call(glob(), { pattern: '*' })).rejects.toThrow("ripgrep (`rg`) isn't installed");
  });
});
