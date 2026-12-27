import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { deepResearch, readResearch } from '@frogbotai/plugin-deep-research';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { startStubChatModel, type StubChatModel } from '../__helpers/shared/StubChatModel.js';
import type { User } from './frogbot-types.js';
import {
  agentSlug,
  modelPort,
  noFilesName,
  pagePort,
  racerSlug,
  searched,
  searchHooks,
  sibling,
} from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

type Doc = Record<string, unknown> & { id: number | string };

const page =
  '<html><body><h1>Frog jumps</h1><p>Frogs jump 20 times their length.</p><script>x()</script></body></html>';

describe('deep research plugin', () => {
  let booted: BootedFrogBot;
  let model: StubChatModel;
  let pages: Server;
  const users: Record<string, { headers: Record<string, string>; id: number; user: User }> = {};

  beforeAll(async () => {
    model = await startStubChatModel(modelPort);

    pages = createServer((req, res) => {
      if (req.url === '/frogs') {
        res.writeHead(200, { 'content-type': 'text/html' });
        res.end(page);

        return;
      }

      res.writeHead(404).end();
    });

    pages.listen(pagePort, '127.0.0.1');
    await once(pages, 'listening');
    booted = await bootFrogBot(dirname);
  });

  afterAll(async () => {
    await booted.shutdown();
    await model.close();
    await new Promise<void>((resolve) => pages.close(() => resolve()));
  });

  beforeEach(async () => {
    model.reset();
    searched.length = 0;
    delete searchHooks.before;
    delete sibling.during;
    await clearAndSeed(booted.frogbot, 'empty');

    for (const name of ['ana', 'sam']) {
      const credentials = { email: `${name}@frogbot.local`, password: `${name}-password` };
      const created = await booted.restClient.post<{ doc: User }>('/api/users', credentials);
      const login = await booted.restClient.post<{ token: string }>(
        '/api/users/login',
        credentials,
      );

      users[name] = {
        headers: { Authorization: `JWT ${login.body.token}` },
        id: created.body.doc.id,
        user: created.body.doc,
      };
    }
  });

  async function read(as: 'ana' | 'sam', runId: string) {
    const req = await booted.frogbot.createRequest({
      user: { ...users[as].user, collection: 'users' },
    });

    return readResearch.execute(
      { runId },
      { req, agent: { slug: agentSlug, runId: 'run-2' }, overrideAccess: false },
    );
  }

  async function start(
    input: { question: string; title: string; folder?: string },
    chatId = 'chat-1',
    toolCallId?: string,
  ): Promise<string> {
    const req = await booted.frogbot.createRequest({
      user: { ...users.ana.user, collection: 'users' },
    });

    const output = await deepResearch.execute(input, {
      req,
      agent: { slug: agentSlug, runId: 'run-1', chatId, ...(toolCallId ? { toolCallId } : {}) },
      overrideAccess: false,
    });

    return output.runId;
  }

  function finished(runId: string): Promise<Doc> {
    return vi.waitFor(
      async () => {
        const run = await booted.frogbot.findByID({
          collection: 'deep-research-runs',
          id: runId,
          depth: 1,
          overrideAccess: true,
        });

        if (run.status === 'queued' || run.status === 'running') {
          throw new Error(`Still ${String(run.status)}.`);
        }

        return { ...run };
      },
      { timeout: 15_000, interval: 50 },
    );
  }

  function scriptResearch() {
    model.respondTitle(
      {
        text: JSON.stringify({
          queries: [{ query: 'how far frogs jump', goal: 'Find distances.' }],
        }),
      },
      {
        text: JSON.stringify({
          learnings: [`Frogs jump 20 times their length [http://127.0.0.1:${pagePort}/frogs]`],
          followUps: [],
        }),
      },
      { text: 'Frogs jump about 20 times their body length [1].' },
    );
  }

  it('leaves the agent with the tools it lists, and nothing more', () => {
    const tools =
      booted.frogbot.config.agents?.find((agent) => agent.slug === agentSlug)?.tools ?? [];

    expect(tools.map((tool) => ('slug' in tool ? tool.slug : ''))).toEqual([
      'question',
      'deep_research',
      'read_research',
    ]);
  });

  it('researches in the background and saves a cited markdown report in the Research folder', async () => {
    scriptResearch();
    const runId = await start({ question: 'How far can frogs jump?', title: 'How far frogs jump' });
    const run = await finished(runId);

    expect(run).toMatchObject({
      status: 'done',
      sources: 2,
      user: expect.objectContaining({ id: users.ana.id }),
    });
    expect(searched).toEqual(['how far frogs jump']);

    const learn = model.titleRequests[1].messages
      .map((message) => JSON.stringify(message.content))
      .join('');

    expect(learn).toContain('Frogs jump 20 times their length.');
    expect(learn).toContain('Snippet kept.');
    expect(learn).not.toContain('x()');

    const markdown = String(run.markdown);

    expect(markdown).toMatch(/^# How far frogs jump\n/);
    expect(markdown).toContain(`[\\[1\\]](<http://127.0.0.1:${pagePort}/frogs>)`);
    expect(markdown).toContain(`1. [All about frogs](<http://127.0.0.1:${pagePort}/frogs>)`);
    expect(markdown).not.toContain('[Gone]');
    expect(run.cited).toEqual([
      { n: 1, url: `http://127.0.0.1:${pagePort}/frogs`, title: 'All about frogs' },
    ]);

    const report = run.report as Doc;

    expect(report).toMatchObject({ filename: 'How far frogs jump.md', mimeType: 'text/markdown' });

    const folder = await booted.frogbot.findByID({
      collection: 'folders',
      id:
        (report._h_folders as Doc | number | string) && typeof report._h_folders === 'object'
          ? (report._h_folders as Doc).id
          : (report._h_folders as number | string),
      overrideAccess: true,
    });

    expect(folder.name).toBe('Research');
  });

  async function chatRun(title: string) {
    const chat = await booted.frogbot.create({
      collection: 'chats',
      data: { user: users.ana.id, agent: agentSlug },
      overrideAccess: true,
    });

    scriptResearch();
    const runId = await start({ question: 'Frogs?', title }, String(chat.id));

    return { chat, runId, run: await finished(runId) };
  }

  function save(runId: string, as?: 'ana' | 'sam') {
    return booted.restClient.post<{ file: string; report: number }>(
      `/api/deep-research-runs/${runId}/save`,
      {},
      as ? { headers: users[as].headers } : {},
    );
  }

  it('keeps a report started in a chat as a file only that chat can read', async () => {
    const assetsSlug = 'frogbot-chat-assets';
    const { chat, run } = await chatRun('In chat');
    const assets = await booted.frogbot.find({
      collection: assetsSlug,
      depth: 0,
      overrideAccess: true,
    });

    expect(run).toMatchObject({ status: 'done', report: null });
    expect(assets.docs).toEqual([
      expect.objectContaining({ filename: 'In chat.md', mimeType: 'text/markdown' }),
    ]);
    expect(relationID(assets.docs[0].chat)).toBe(chat.id);
    expect(run.file).toBe(`asset:${String(assets.docs[0].id)}`);
    expect(
      (await booted.frogbot.find({ collection: 'files', overrideAccess: true })).totalDocs,
    ).toBe(0);

    const id = String(assets.docs[0].id);
    const sam = await booted.restClient.get(`/api/${assetsSlug}/${id}`, {
      headers: users.sam.headers,
    });

    const ana = await booted.restClient.get(`/api/${assetsSlug}/${id}`, {
      headers: users.ana.headers,
    });

    expect([sam.status, ana.status]).toEqual([404, 200]);
  });

  it('saves a chat report to Files once, for its person only, and points the run at the copy', async () => {
    const { runId } = await chatRun('Saved');
    const refused = [(await save(runId, 'sam')).status, (await save(runId)).status];
    const [first, second] = await Promise.all([save(runId, 'ana'), save(runId, 'ana')]);
    const again = await save(runId, 'ana');
    const files = await booted.frogbot.find({ collection: 'files', overrideAccess: true });

    expect(refused).toEqual([404, 401]);
    expect([first.status, second.status, again.status]).toEqual([200, 200, 200]);
    expect(files.docs).toEqual([expect.objectContaining({ filename: 'Saved.md' })]);
    expect([first.body.report, second.body.report, again.body.report]).toEqual(
      Array.from({ length: 3 }, () => files.docs[0].id),
    );
    expect(first.body.file).toBe(`file:${String(files.docs[0].id)}`);
    await expect(read('ana', runId)).resolves.toMatchObject({ file: first.body.file });
  });

  it('saves into the folder the person named, reusing it', async () => {
    scriptResearch();
    const first = await finished(
      await start({ question: 'Frogs?', title: 'One', folder: 'Amphibians' }),
    );

    scriptResearch();
    const second = await finished(
      await start({ question: 'Frogs?', title: 'Two', folder: 'Amphibians' }),
    );

    const folders = await booted.frogbot.find({
      collection: 'folders',
      where: { name: { equals: 'Amphibians' } },
      overrideAccess: true,
    });

    expect([first.status, second.status]).toEqual(['done', 'done']);
    expect(folders.totalDocs).toBe(1);
  });

  it('saves into the Research folder when the folder named is blank', async () => {
    scriptResearch();
    const run = await finished(await start({ question: 'Frogs?', title: 'Blank', folder: '   ' }));

    expect(run.folder).toBeFalsy();
    expect(run.status).toBe('done');
  });

  it('hides a run from everyone but the person who started it', async () => {
    scriptResearch();
    const runId = await start({ question: 'Frogs?', title: 'Private' });
    await finished(runId);

    const own = await booted.restClient.get(`/api/deep-research-runs/${runId}`, {
      headers: users.ana.headers,
    });

    const other = await booted.restClient.get(`/api/deep-research-runs/${runId}`, {
      headers: users.sam.headers,
    });

    const signedOut = await booted.restClient.get(`/api/deep-research-runs/${runId}`);

    expect(own.status).toBe(200);
    expect(other.status).toBe(404);
    expect(signedOut.status).toBe(404);
  });

  it('stops a run when its person presses Stop, and no one else can stop it', async () => {
    scriptResearch();
    let runId = '';
    const cancels: number[] = [];

    searchHooks.before = async () => {
      const other = await booted.restClient.post(
        `/api/deep-research-runs/${runId}/cancel`,
        {},
        {
          headers: users.sam.headers,
        },
      );

      const own = await booted.restClient.post(
        `/api/deep-research-runs/${runId}/cancel`,
        {},
        {
          headers: users.ana.headers,
        },
      );

      cancels.push(other.status, own.status);
    };

    runId = await start({ question: 'Frogs?', title: 'Stopped' });
    const run = await finished(runId);

    await vi.waitFor(() => expect(cancels).toEqual([404, 200]));

    expect(run).toMatchObject({ status: 'cancelled' });
    expect(run.report).toBeFalsy();
  });

  it('read_research returns the report to its owner and nothing to anyone else', async () => {
    scriptResearch();
    const runId = await start({ question: 'Frogs?', title: 'Status' });
    const run = await finished(runId);

    await expect(read('ana', runId)).resolves.toEqual({
      runId,
      title: 'Status',
      file: `file:${String((run.report as Doc).id)}`,
      report: expect.stringContaining('# Status'),
      cited: [expect.objectContaining({ n: 1 })],
    });
    await expect(read('sam', runId)).rejects.toThrow(/No deep research run/);
  });

  it('read_research says a run that is not done yet is not done', async () => {
    const run = await booted.frogbot.create({
      collection: 'deep-research-runs',
      data: { title: 'Waiting', question: 'Frogs?', user: users.ana.id, status: 'queued' },
      overrideAccess: true,
    });

    const runId = String(run.id);

    await expect(read('ana', runId)).rejects.toThrow(
      `Run ${runId} is queued, not done. The card shows its progress.`,
    );
  });

  type ChatID = number;

  type StoredCall = {
    type: `tool-${string}`;
    toolCallId: string;
    state: 'output-available';
    input: unknown;
    output: unknown;
  };

  async function newChat(agent = agentSlug): Promise<ChatID> {
    const chat = await booted.frogbot.create({
      collection: 'chats',
      data: { user: users.ana.id, agent },
      overrideAccess: true,
    });

    return chat.id;
  }

  function queuedCall(toolCallId: string, runId: string): StoredCall {
    return {
      type: 'tool-deep_research',
      toolCallId,
      state: 'output-available',
      input: { question: 'Frogs?', title: 'Note' },
      output: { runId, title: 'Note', status: 'queued' },
    };
  }

  async function message(id: string, chatId: ChatID, parts: StoredCall[], createdAt?: string) {
    await booted.frogbot.create({
      collection: 'messages',
      data: {
        id,
        chat: chatId,
        role: 'assistant',
        version: 0,
        parts,
        ...(createdAt ? { createdAt } : {}),
      },
      overrideAccess: true,
    });
  }

  async function partsOf(id: string): Promise<Array<Record<string, unknown>>> {
    const found = await booted.frogbot.findByID({
      collection: 'messages',
      id,
      depth: 0,
      overrideAccess: true,
    });

    return found.parts;
  }

  async function chatParts(chatId: ChatID): Promise<Array<Record<string, unknown>>> {
    const found = await booted.frogbot.find({
      collection: 'messages',
      where: { chat: { equals: chatId } },
      depth: 0,
      pagination: false,
      overrideAccess: true,
    });

    return found.docs.flatMap((doc) => doc.parts as Array<Record<string, unknown>>);
  }

  async function runningRun(chatId: ChatID, toolCallId: string, title = 'Note'): Promise<string> {
    const run = await booted.frogbot.create({
      collection: 'deep-research-runs',
      data: {
        title,
        question: 'Frogs?',
        user: users.ana.id,
        status: 'running',
        chat: String(chatId),
        toolCallId,
      },
      overrideAccess: true,
    });

    return String(run.id);
  }

  async function chatCall(toolCallId: string): Promise<string> {
    const chatId = await newChat();
    const runId = await start({ question: 'Frogs?', title: 'Note' }, String(chatId), toolCallId);

    await message(`message-${toolCallId}`, chatId, [queuedCall(toolCallId, runId)]);

    return runId;
  }

  function noteOf(toolCallId: string): Promise<Record<string, unknown>> {
    return vi.waitFor(
      async () => {
        const output = (await partsOf(`message-${toolCallId}`))[0].output as Record<
          string,
          unknown
        >;

        if (output.status === 'queued') throw new Error('Still queued.');

        return output;
      },
      { timeout: 15_000, interval: 50 },
    );
  }

  it("turns the chat call's result into a done note with the summary, never the report", async () => {
    scriptResearch();
    const runId = await chatCall('call-done');
    const run = await finished(runId);
    const note = await noteOf('call-done');

    expect(run).toMatchObject({ toolCallId: 'call-done', summary: expect.any(String) });
    expect(note).toEqual({
      runId,
      title: 'Note',
      status: 'done',
      filesCollection: 'files',
      summary: 'Frogs jump about 20 times their body length [1].',
      sources: [{ n: 1, title: 'All about frogs', url: `http://127.0.0.1:${pagePort}/frogs` }],
      file: run.file,
    });
    expect(JSON.stringify(note)).not.toContain('# Note');
  });

  it("turns the chat call's result into a failed note with the error", async () => {
    model.respondTitle(
      { text: JSON.stringify({ queries: [{ query: 'nothing', goal: 'None.' }] }) },
      { text: JSON.stringify({ learnings: [], followUps: [] }) },
    );

    const runId = await chatCall('call-failed');
    await finished(runId);

    expect(await noteOf('call-failed')).toEqual({
      runId,
      title: 'Note',
      status: 'failed',
      error: expect.stringContaining('found nothing to learn from'),
    });
  });

  it("turns the chat call's result into a cancelled note when its person stops the run", async () => {
    const chatId = await newChat();
    const runId = await runningRun(chatId, 'call-stopped');
    await message('message-call-stopped', chatId, [queuedCall('call-stopped', runId)]);

    const stopped = await act(runId, 'cancel');

    expect(stopped.status).toBe(200);
    expect(await noteOf('call-stopped')).toEqual({ runId, title: 'Note', status: 'cancelled' });
  });

  it('writes the note for a run that ends while the step that started it is still open', async () => {
    const chatId = await newChat(racerSlug);
    let runId = '';

    sibling.during = async () => {
      const run = await vi.waitFor(
        async () => {
          const found = await booted.frogbot.find({
            collection: 'deep-research-runs',
            where: { chat: { equals: String(chatId) } },
            depth: 0,
            overrideAccess: true,
          });

          if (!found.docs[0]) throw new Error('No run yet.');

          return found.docs[0];
        },
        { timeout: 10_000, interval: 20 },
      );

      runId = String(run.id);
      await act(runId, 'cancel');
      await finished(runId);
    };

    model.respond(
      {
        toolCalls: [
          { id: 'call-dr', name: 'deep_research', input: { question: 'Frogs?', title: 'Race' } },
          { id: 'call-slow', name: 'slow_lookup', input: {} },
        ],
      },
      { text: "It's running." },
    );

    const req = await booted.frogbot.createRequest({
      user: { ...users.ana.user, collection: 'users' },
    });

    const result = (await booted.frogbot.agents[racerSlug].streamMessage({
      req,
      chatId,
      prompt: 'Research frogs.',
    })) as Extract<
      Awaited<ReturnType<(typeof booted.frogbot.agents)['racer']['streamMessage']>>,
      { persistence: unknown }
    >;

    await result.consumeStream();
    await result.persistence;

    const run = await finished(runId);
    const call = (await chatParts(chatId)).find((part) => part.toolCallId === 'call-dr');

    expect(run).toMatchObject({ toolCallId: 'call-dr', chat: String(chatId), notePending: false });
    expect(call?.output).toMatchObject({ runId, title: 'Race', status: run.status });
  });

  it("leaves another run's call alone when the two calls share an ID", async () => {
    const chatId = await newChat();
    const older = await runningRun(chatId, 'call_0', 'Older');
    const newer = await runningRun(chatId, 'call_0', 'Newer');

    await message('m-older', chatId, [queuedCall('call_0', older)], '2026-01-01T00:00:00.000Z');
    await message('m-newer', chatId, [queuedCall('call_0', newer)], '2026-01-02T00:00:00.000Z');

    await booted.frogbot.update({
      collection: 'deep-research-runs',
      id: older,
      data: { status: 'cancelled' },
      overrideAccess: true,
    });

    expect((await partsOf('m-newer'))[0].output).toMatchObject({ runId: newer, status: 'queued' });
    expect((await partsOf('m-older'))[0].output).toMatchObject({
      runId: older,
      status: 'cancelled',
    });
  });

  it("never writes a research note over another tool's result that reuses the call ID", async () => {
    const chatId = await newChat();
    const runId = await runningRun(chatId, 'call_0');

    await message('m-research', chatId, [queuedCall('call_0', runId)], '2026-01-01T00:00:00.000Z');

    await message(
      'm-lookup',
      chatId,
      [
        {
          type: 'tool-slow_lookup',
          toolCallId: 'call_0',
          state: 'output-available',
          input: {},
          output: { ok: true },
        },
      ],
      '2026-01-02T00:00:00.000Z',
    );

    await booted.frogbot.update({
      collection: 'deep-research-runs',
      id: runId,
      data: { status: 'cancelled' },
      overrideAccess: true,
    });

    expect((await partsOf('m-lookup'))[0].output).toEqual({ ok: true });
    expect((await partsOf('m-research'))[0].output).toMatchObject({ status: 'cancelled' });
  });

  it('still finishes a run whose chat result is gone, and keeps its note pending', async () => {
    scriptResearch();
    const runId = await start(
      { question: 'Frogs?', title: 'Gone' },
      String(await newChat()),
      'call-gone',
    );

    expect(await finished(runId)).toMatchObject({
      status: 'done',
      toolCallId: 'call-gone',
      notePending: true,
    });
  });

  function scriptAnyOrder(calls: number) {
    const text = JSON.stringify({
      queries: [{ query: 'how far frogs jump', goal: 'Find distances.' }],
      learnings: [`Frogs jump 20 times their length [http://127.0.0.1:${pagePort}/frogs]`],
      followUps: [],
    });

    model.respondTitle(...Array.from({ length: calls }, () => ({ text })));
  }

  async function queueRun(id: number, title: string): Promise<string> {
    const run = await booted.frogbot.create({
      collection: 'deep-research-runs',
      data: { title, question: 'Frogs?', user: id, status: 'queued' },
      overrideAccess: true,
    });

    await booted.frogbot.jobs.queue({
      task: 'deep-research',
      input: { run: String(run.id) },
      overrideAccess: true,
    });

    return String(run.id);
  }

  function relationID(value: unknown): unknown {
    if (!value || typeof value !== 'object') return value;

    return 'value' in value ? relationID(value.value) : (value as Doc).id;
  }

  it('runs each run in a batch as the person who started it', async () => {
    scriptAnyOrder(6);
    const anaRun = await queueRun(users.ana.id, 'Ana report');
    const samRun = await queueRun(users.sam.id, 'Sam report');

    await booted.frogbot.jobs.run({ overrideAccess: true });
    const runs = await Promise.all([finished(anaRun), finished(samRun)]);

    expect(runs.map((run) => run.status)).toEqual(['done', 'done']);
    expect(runs.map((run) => relationID((run.report as Doc).createdBy))).toEqual([
      users.ana.id,
      users.sam.id,
    ]);

    await vi.waitFor(
      async () => {
        const logs = await booted.frogbot.find({
          collection: 'usage-logs',
          depth: 0,
          limit: 100,
          overrideAccess: true,
        });

        const count = (id: number) => logs.docs.filter((log) => relationID(log.user) === id).length;

        expect([count(users.ana.id), count(users.sam.id), logs.totalDocs]).toEqual([3, 3, 6]);
      },
      { timeout: 5_000, interval: 50 },
    );
  });

  it('fails the run when the person may not create files', async () => {
    scriptAnyOrder(3);
    const blocked = await booted.frogbot.create({
      collection: 'users',
      data: { email: 'nora@frogbot.local', password: 'nora-password', name: noFilesName },
      overrideAccess: true,
    });

    const runId = await queueRun(blocked.id, 'Blocked');
    await booted.frogbot.jobs.run({ overrideAccess: true });
    const run = await finished(runId);
    const files = await booted.frogbot.find({ collection: 'files', overrideAccess: true });

    expect(run.status).toBe('failed');
    expect(files.totalDocs).toBe(0);
  });

  it('ends the job quietly when its run was deleted while it waited', async () => {
    const runId = await queueRun(users.ana.id, 'Deleted');

    await booted.frogbot.delete({
      collection: 'deep-research-runs',
      id: runId,
      overrideAccess: true,
    });

    const { jobStatus } = await booted.frogbot.jobs.run({ overrideAccess: true });

    expect(Object.values(jobStatus ?? {})).toEqual([{ status: 'success' }]);
  });

  it('files each report in a folder the person can read', async () => {
    scriptAnyOrder(3);
    const anaRun = await finished(await queueRunAndRun(users.ana.id, 'Ana report'));

    scriptAnyOrder(3);
    const samRun = await finished(await queueRunAndRun(users.sam.id, 'Sam report'));

    const folders = await booted.frogbot.find({
      collection: 'folders',
      where: { name: { equals: 'Research' } },
      depth: 0,
      overrideAccess: true,
    });

    const owners = new Map(folders.docs.map((folder) => [folder.id, relationID(folder.createdBy)]));

    expect(folders.totalDocs).toBe(2);
    expect(owners.get(relationID((anaRun.report as Doc)._h_folders) as number)).toBe(users.ana.id);
    expect(owners.get(relationID((samRun.report as Doc)._h_folders) as number)).toBe(users.sam.id);
  });

  async function queueRunAndRun(id: number, title: string): Promise<string> {
    const runId = await queueRun(id, title);
    await booted.frogbot.jobs.run({ overrideAccess: true });

    return runId;
  }

  it('fails the run with a clear error when nothing is learned', async () => {
    model.respondTitle(
      { text: JSON.stringify({ queries: [{ query: 'nothing', goal: 'None.' }] }) },
      { text: JSON.stringify({ learnings: [], followUps: [] }) },
    );

    const run = await finished(await start({ question: 'Nothing?', title: 'Nothing' }));

    expect(run).toMatchObject({
      status: 'failed',
      error: expect.stringContaining('found nothing to learn from'),
    });
    expect(run.report).toBeFalsy();
  });

  it('says every search failed when the search provider is down', async () => {
    model.respondTitle({
      text: JSON.stringify({ queries: [{ query: 'down', goal: 'None.' }] }),
    });

    searchHooks.before = () => Promise.reject(new Error('search 500'));

    const run = await finished(await start({ question: 'Down?', title: 'Down' }));

    expect(run).toMatchObject({
      status: 'failed',
      error: expect.stringContaining('Every search failed (1)'),
    });
  });

  it('writes the report from what it has when its person presses Write report now', async () => {
    model.respondTitle(
      { text: JSON.stringify({ queries: [{ query: 'how far frogs jump', goal: 'Find.' }] }) },
      {
        text: JSON.stringify({
          learnings: [`Frogs jump 20 times their length [http://127.0.0.1:${pagePort}/frogs]`],
          followUps: [],
        }),
      },
      { text: 'Frogs jump about 20 times their body length [1].' },
    );

    let runId = '';
    const statuses: number[] = [];

    searchHooks.before = async () => {
      delete searchHooks.before;

      for (const as of ['sam', 'ana'] as const) {
        const response = await booted.restClient.post(
          `/api/deep-research-runs/${runId}/finish`,
          {},
          { headers: users[as].headers },
        );

        statuses.push(response.status);
      }
    };

    runId = await start({ question: 'Frogs?', title: 'Early' });
    const run = await finished(runId);

    expect(statuses).toEqual([404, 200]);
    expect(searched).toEqual(['how far frogs jump']);
    expect(run).toMatchObject({ status: 'done', phase: 'writing', finishNow: true });
    expect(String(run.markdown)).toContain('Frogs jump about 20 times');
  });

  it('tries a failed run again for its person only', async () => {
    model.respondTitle(
      { text: JSON.stringify({ queries: [{ query: 'nothing', goal: 'None.' }] }) },
      { text: JSON.stringify({ learnings: [], followUps: [] }) },
    );

    const runId = await start({ question: 'Frogs?', title: 'Again' });

    expect(await finished(runId)).toMatchObject({ status: 'failed' });

    const retry = (as: 'ana' | 'sam') =>
      booted.restClient.post(
        `/api/deep-research-runs/${runId}/retry`,
        {},
        {
          headers: users[as].headers,
        },
      );

    const other = await retry('sam');
    scriptResearch();
    const own = await retry('ana');
    const run = await finished(runId);
    const twice = await retry('ana');

    expect([other.status, own.status, twice.status]).toEqual([404, 200, 400]);
    expect(run).toMatchObject({ status: 'done', error: null });
  });

  const act = (runId: string, action: string) =>
    booted.restClient.post(
      `/api/deep-research-runs/${runId}/${action}`,
      {},
      {
        headers: users.ana.headers,
      },
    );

  async function failedRun(title: string) {
    model.respondTitle(
      { text: JSON.stringify({ queries: [{ query: 'nothing', goal: 'None.' }] }) },
      { text: JSON.stringify({ learnings: [], followUps: [] }) },
    );

    const runId = await start({ question: 'Frogs?', title });

    expect(await finished(runId)).toMatchObject({ status: 'failed' });

    return runId;
  }

  it('starts one job when Try again is pressed twice at once', async () => {
    const runId = await failedRun('Twice');

    searched.length = 0;
    scriptResearch();
    scriptResearch();

    const statuses = (await Promise.all([act(runId, 'retry'), act(runId, 'retry')])).map(
      (response) => response.status,
    );

    expect(await finished(runId)).toMatchObject({ status: 'done' });
    expect(statuses.sort()).toEqual([200, 400]);
    expect(searched).toHaveLength(1);
  });

  it('stops the old job when its run is stopped and tried again mid-search', async () => {
    const queries = {
      text: JSON.stringify({ queries: [{ query: 'how far frogs jump', goal: 'Find.' }] }),
    };

    let runId = '';

    model.respondTitle(queries);
    scriptResearch();

    searchHooks.before = async () => {
      delete searchHooks.before;
      await act(runId, 'cancel');
      await act(runId, 'retry');
      await vi.waitFor(() => expect(searched).toHaveLength(2), { timeout: 5000, interval: 20 });
    };

    runId = await start({ question: 'Frogs?', title: 'Again' });
    await vi.waitFor(() => expect(model.titleRequests).toHaveLength(4), { timeout: 10_000 });

    expect(await finished(runId)).toMatchObject({ status: 'done', error: null, attempt: 1 });
    expect(
      model.titleRequests.filter((request) =>
        JSON.stringify(request).includes('These are the pages'),
      ),
    ).toHaveLength(1);
  });

  it('keeps Try again to the most runs at once when retries race', async () => {
    const ids = [await failedRun('A'), await failedRun('B'), await failedRun('C')];
    let release = () => undefined as void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });

    model.respondTitle(...Array.from({ length: 9 }, () => ({ text: '{}', hold })));
    await Promise.all(ids.map((id) => act(id, 'retry')));

    const active = await booted.frogbot.count({
      collection: 'deep-research-runs',
      where: { status: { in: ['queued', 'running'] } },
      overrideAccess: true,
    });

    for (const id of ids) await act(id, 'cancel');

    release();

    expect(active.totalDocs).toBeLessThanOrEqual(2);
  });

  it('waits for the first sources before Write report now takes effect', async () => {
    scriptResearch();
    const runId = await start({ question: 'Frogs?', title: 'Early finish' });
    const finish = await act(runId, 'finish');

    expect(finish.status).toBe(200);
    expect(await finished(runId)).toMatchObject({ status: 'done' });
  });
});
