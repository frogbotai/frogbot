import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { GenerateVideoResult, VideoJob } from '@frogbotai/plugin-ai-media';
import type { GetVideoStatusResult } from 'frogbot';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import type { User } from './frogbot-types.js';
import { mediaSlug } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

const VIDEO = Buffer.from('not really an mp4');

type Agent = 'director' | 'editor';

type Status = GetVideoStatusResult | Error;

const done: GetVideoStatusResult = {
  status: 'completed',
  videos: [{ uint8Array: new Uint8Array(VIDEO), mediaType: 'video/mp4' }],
  warnings: [],
};

describe('ai media plugin: video', () => {
  let booted: BootedFrogBot;
  const users: Record<string, User> = {};
  const starts: Parameters<BootedFrogBot['frogbot']['startVideo']>[0][] = [];
  let statuses: Status[] = [];

  beforeAll(async () => {
    booted = await bootFrogBot(dirname);

    booted.frogbot.startVideo = (opts) => {
      starts.push(opts);

      return Promise.resolve({ operation: { id: `op-${starts.length}` }, warnings: [] });
    };

    booted.frogbot.getVideoStatus = () => {
      const next = statuses.length > 1 ? statuses.shift()! : statuses[0];

      return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
    };
  });

  afterAll(async () => {
    await booted.shutdown();

    for (const slug of ['frogbot-chat-assets', mediaSlug]) {
      await fs.rm(path.resolve('files', slug), { recursive: true, force: true });
    }
  });

  beforeEach(async () => {
    starts.length = 0;
    statuses = [done];
    await clearAndSeed(booted.frogbot, 'empty');

    for (const name of ['ana', 'sam']) {
      users[name] = await booted.frogbot.create({
        collection: 'users',
        data: { email: `${name}@frogbot.local`, password: `${name}-password`, name },
        overrideAccess: true,
      });
    }
  });

  function tool(agent: Agent, slug: string) {
    const found = booted.frogbot.config.agents
      ?.find((entry) => entry.slug === agent)
      ?.tools?.find((entry) => 'slug' in entry && entry.slug === slug);

    if (!found || !('execute' in found) || !found.execute) throw new Error(`${slug} is missing.`);

    return found;
  }

  async function call<T>(
    agent: Agent,
    slug: string,
    as: string,
    input: Record<string, unknown>,
    chatId?: number | string,
  ): Promise<T> {
    const req = await booted.frogbot.createRequest({
      user: { ...users[as], collection: 'users' },
    });

    const found = tool(agent, slug);

    return (await found.execute(found.inputSchema.parse(input), {
      req,
      agent: { slug: agent, runId: 'run-1', ...(chatId === undefined ? {} : { chatId }) },
      overrideAccess: false,
    })) as T;
  }

  async function createChat(as: string): Promise<number | string> {
    const chat = await booted.frogbot.create({
      collection: 'chats',
      data: { user: users[as].id, agent: 'director' },
      overrideAccess: true,
    });

    return chat.id;
  }

  const status = (jobId: string, as = 'ana') =>
    call<VideoJob>('director', 'video_status', as, { jobId });

  async function settled(jobId: string, until: VideoJob['status'][]): Promise<VideoJob> {
    let job: VideoJob | undefined;

    await vi.waitFor(
      async () => {
        job = await status(jobId);

        expect(until).toContain(job.status);
      },
      { timeout: 20_000, interval: 100 },
    );

    return job!;
  }

  async function row(jobId: string): Promise<number | string> {
    const kept = (await booted.frogbot.kv.get(`ai-media:video:${jobId}`)) as { row: number };

    return kept.row;
  }

  async function idle(jobId: string): Promise<void> {
    const id = await row(jobId);

    await vi.waitFor(
      async () => {
        const found = await booted.payload.find({
          collection: 'payload-jobs',
          where: { id: { equals: id } },
          depth: 0,
          overrideAccess: true,
        });

        const job = found.docs[0];
        const tried =
          job?.log?.some((entry: { state?: unknown }) => entry.state === 'failed') || job?.hasError;

        expect(job === undefined || (tried && !job.processingUntil)).toBe(true);
      },
      { timeout: 20_000, interval: 100 },
    );
  }

  async function runnerQueues(): Promise<string[]> {
    const autoRun = booted.payload.config.jobs.autoRun;
    const entries = typeof autoRun === 'function' ? await autoRun(booted.payload) : (autoRun ?? []);

    return entries.map((entry) => entry.queue ?? 'default');
  }

  const rerun = async (jobId: string) => {
    const id = await row(jobId);

    await booted.payload.update({
      collection: 'payload-jobs',
      id,
      data: { waitUntil: null },
      overrideAccess: true,
    });

    for (const queue of await runnerQueues()) {
      await booted.frogbot.jobs.run({ queue, overrideAccess: true });
    }
  };

  async function asKey(models: string[]) {
    const apiKey = { id: 'key-1', name: 'Scoped key', models };
    const user = { ...users.ana, collection: 'users' as const };
    const req = await booted.frogbot.createRequest({
      user: Object.assign(user, { _strategy: 'api-key', apiKeyId: 'key-1', apiKey }),
    });

    return { apiKey, req };
  }

  it('refuses a model outside the list before anything is paid for', async () => {
    const chatId = await createChat('ana');

    await expect(
      call(
        'director',
        'generate_video',
        'ana',
        { prompt: 'A frog', alt: 'A frog', model: 'test/image' },
        chatId,
      ),
    ).rejects.toThrow();
    expect(starts).toHaveLength(0);
  });

  it('starts one generation, returns its job at once, and saves the clip as a file of the chat', async () => {
    const chatId = await createChat('ana');
    statuses = [{ status: 'pending' }, done];

    const started = await call<GenerateVideoResult>(
      'director',
      'generate_video',
      'ana',
      { prompt: 'A frog jumps', alt: 'A frog jumping', aspectRatio: '16:9', duration: 4 },
      chatId,
    );

    expect(started).toEqual({ jobId: expect.any(String), status: 'queued' });

    const job = await settled(started.jobId, ['done', 'failed']);

    expect(job).toMatchObject({
      status: 'done',
      file: {
        collection: 'frogbot-chat-assets',
        pointer: expect.stringMatching(/^asset:/),
        filename: 'a-frog-jumping.mp4',
        alt: 'A frog jumping',
      },
    });
    expect(starts).toHaveLength(1);
    expect(starts[0]).toMatchObject({
      model: 'test/video',
      prompt: 'A frog jumps',
      aspectRatio: '16:9',
      duration: 4,
    });
    expect(JSON.stringify(job)).not.toContain(VIDEO.toString('base64').slice(0, 12));

    const stored = await booted.frogbot.findByID({
      collection: 'frogbot-chat-assets',
      id: job.file!.id,
      depth: 0,
      overrideAccess: true,
    });

    expect(stored).toMatchObject({ chat: chatId, owner: users.ana.id, mimeType: 'video/mp4' });
  });

  it('saves to the destination collection with its data', async () => {
    const started = await call<GenerateVideoResult>('editor', 'generate_video', 'ana', {
      prompt: 'A frog jumps',
      alt: 'A frog jumping',
    });

    const job = await settled(started.jobId, ['done', 'failed']);
    const doc = await booted.frogbot.findByID({
      collection: mediaSlug,
      id: job.file!.id,
      depth: 0,
      overrideAccess: true,
    });

    expect(job.file).toMatchObject({ collection: mediaSlug, filename: 'a-frog-jumping.mp4' });
    expect(doc).toMatchObject({ owner: users.ana.id, alt: 'A frog jumping' });
  });

  it('survives a restart while waiting: one start and one saved file', async () => {
    const chatId = await createChat('ana');
    statuses = [new Error('socket hang up'), done];

    const started = await call<GenerateVideoResult>(
      'director',
      'generate_video',
      'ana',
      { prompt: 'A frog', alt: 'A frog' },
      chatId,
    );

    await idle(started.jobId);

    expect((await status(started.jobId)).status).toBe('running');

    await rerun(started.jobId);

    const job = await settled(started.jobId, ['done', 'failed']);
    const assets = await booted.frogbot.count({
      collection: 'frogbot-chat-assets',
      overrideAccess: true,
    });

    expect(job.status).toBe('done');
    expect(starts).toHaveLength(1);
    expect(assets.totalDocs).toBe(1);
  });

  it("queues the job on a queue FrogBot's runner covers", async () => {
    const chatId = await createChat('ana');
    statuses = [new Error('socket hang up')];

    const started = await call<GenerateVideoResult>(
      'director',
      'generate_video',
      'ana',
      { prompt: 'A frog', alt: 'A frog' },
      chatId,
    );

    await idle(started.jobId);

    const job = await booted.payload.findByID({
      collection: 'payload-jobs',
      id: await row(started.jobId),
      depth: 0,
      overrideAccess: true,
    });

    expect(await runnerQueues()).toContain(job.queue);
  });

  it("starts the paid generation with the caller's API key", async () => {
    const chatId = await createChat('ana');
    const { apiKey, req } = await asKey(['test/video']);

    const started = (await tool('director', 'generate_video').execute(
      { prompt: 'A frog', alt: 'A frog' },
      { req, agent: { slug: 'director', runId: 'run-1', chatId }, overrideAccess: false },
    )) as GenerateVideoResult;

    await settled(started.jobId, ['done', 'failed']);

    expect(starts.map((opts) => (opts.req?.user as { apiKey?: unknown }).apiKey)).toEqual([apiKey]);
  });

  it("refuses a model the caller's API key excludes before anything is queued", async () => {
    const chatId = await createChat('ana');
    const { req } = await asKey(['test/chat']);
    const before = await booted.payload.count({ collection: 'payload-jobs', overrideAccess: true });

    await expect(
      tool('director', 'generate_video').execute(
        { prompt: 'A frog', alt: 'A frog' },
        { req, agent: { slug: 'director', runId: 'run-1', chatId }, overrideAccess: false },
      ),
    ).rejects.toThrow();

    const after = await booted.payload.count({ collection: 'payload-jobs', overrideAccess: true });

    expect(starts).toHaveLength(0);
    expect(after.totalDocs).toBe(before.totalDocs);
  });

  it('retries a failed save without starting a second generation', async () => {
    const chatId = await createChat('ana');
    statuses = [{ status: 'completed', videos: [], warnings: [] }, done];

    const started = await call<GenerateVideoResult>(
      'director',
      'generate_video',
      'ana',
      { prompt: 'A frog', alt: 'A frog' },
      chatId,
    );

    await idle(started.jobId);

    expect((await status(started.jobId)).status).toBe('saving');

    await rerun(started.jobId);

    const job = await settled(started.jobId, ['done', 'failed']);

    expect(job.status).toBe('done');
    expect(starts).toHaveLength(1);
  });

  it('cancels a running job, which then saves nothing', async () => {
    const chatId = await createChat('ana');
    statuses = [{ status: 'pending' }];

    const started = await call<GenerateVideoResult>(
      'director',
      'generate_video',
      'ana',
      { prompt: 'A frog', alt: 'A frog' },
      chatId,
    );

    await settled(started.jobId, ['running']);

    const cancelled = await call<VideoJob>('director', 'cancel_video', 'ana', {
      jobId: started.jobId,
    });

    expect(cancelled.status).toBe('cancelled');

    statuses = [done];
    await idle(started.jobId);

    const assets = await booted.frogbot.count({
      collection: 'frogbot-chat-assets',
      overrideAccess: true,
    });

    expect((await status(started.jobId)).status).toBe('cancelled');
    expect(assets.totalDocs).toBe(0);
    expect(starts).toHaveLength(1);
  });

  it("shows the provider's message when the video fails", async () => {
    const chatId = await createChat('ana');
    statuses = [{ status: 'error', error: 'The prompt was refused.' }];

    const started = await call<GenerateVideoResult>(
      'director',
      'generate_video',
      'ana',
      { prompt: 'A frog', alt: 'A frog' },
      chatId,
    );

    await expect(settled(started.jobId, ['done', 'failed'])).resolves.toMatchObject({
      status: 'failed',
      error: 'The prompt was refused.',
    });
  });

  it('keeps a job from anyone but the person who started it', async () => {
    const chatId = await createChat('ana');
    statuses = [{ status: 'pending' }];

    const started = await call<GenerateVideoResult>(
      'director',
      'generate_video',
      'ana',
      { prompt: 'A frog', alt: 'A frog' },
      chatId,
    );

    const missing = `No video job "${started.jobId}" that you can read.`;

    await expect(status(started.jobId, 'sam')).rejects.toThrow(missing);
    await expect(call('director', 'cancel_video', 'sam', { jobId: started.jobId })).rejects.toThrow(
      missing,
    );

    await call('director', 'cancel_video', 'ana', { jobId: started.jobId });
    await idle(started.jobId);
  });

  it('refuses a reference the user cannot read before anything is paid for', async () => {
    const started = await call<GenerateVideoResult>('editor', 'generate_video', 'ana', {
      prompt: 'A frog',
      alt: 'A frog',
    });

    const { file } = await settled(started.jobId, ['done', 'failed']);

    starts.length = 0;

    await expect(
      call('editor', 'generate_video', 'sam', {
        prompt: 'Animate it',
        alt: 'A frog',
        references: [{ collection: mediaSlug, id: file!.id }],
      }),
    ).rejects.toThrow(`Reference ${mediaSlug}/${file!.id} isn't a file you can read.`);
    expect(starts).toHaveLength(0);
  });
});
