import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { GenerateVideoResult, VideoJob } from '@frogbotai/plugin-ai-media';
import type { GetVideoStatusResult } from 'frogbot';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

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

describe('ai media plugin: saving a video', () => {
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

    return (await tool(agent, slug).execute(input, {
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
        const found = await booted.frogbot.find({
          collection: 'payload-jobs',
          where: { id: { equals: id } },
          depth: 0,
          overrideAccess: true,
        });

        const job = found.docs[0];
        const tried = job?.log?.some((entry) => entry.state === 'failed') || job?.hasError;

        expect(job === undefined || (tried && !job.processingUntil)).toBe(true);
      },
      { timeout: 20_000, interval: 100 },
    );
  }

  const rerun = async (jobId: string) => {
    const id = await row(jobId);

    await booted.frogbot.update({
      collection: 'payload-jobs',
      id,
      data: { waitUntil: null },
      overrideAccess: true,
    });

    await booted.frogbot.jobs.runByID({ id, overrideAccess: true });
  };

  let restore: (() => void) | undefined;

  afterEach(() => {
    restore?.();
    restore = undefined;
  });

  it('a save that fails after the file is written does not save a second file on retry', async () => {
    const chatId = await createChat('ana');
    const kvSet = booted.frogbot.kv.set.bind(booted.frogbot.kv);
    let failed = false;

    restore = () => {
      booted.frogbot.kv.set = kvSet;
    };

    booted.frogbot.kv.set = (key, value, opts) => {
      if (!failed && (value as { status?: string }).status === 'done') {
        failed = true;

        return Promise.reject(new Error('kv down'));
      }

      return kvSet(key, value, opts);
    };

    const started = await call<GenerateVideoResult>(
      'director',
      'generate_video',
      'ana',
      { prompt: 'A frog', alt: 'A frog' },
      chatId,
    );

    await vi.waitFor(() => expect(failed).toBe(true), { timeout: 20_000 });
    await idle(started.jobId);
    await rerun(started.jobId);

    await expect(settled(started.jobId, ['done', 'failed'])).resolves.toMatchObject({
      status: 'done',
    });

    const assets = await booted.frogbot.count({
      collection: 'frogbot-chat-assets',
      overrideAccess: true,
    });

    expect(starts).toHaveLength(1);
    expect(assets.totalDocs).toBe(1);
  });

  it('cancelling while the video is being saved saves nothing', async () => {
    const chatId = await createChat('ana');
    let release!: () => void;
    let waiting = false;
    const original = booted.frogbot.getVideoStatus;
    let calls = 0;

    restore = () => {
      booted.frogbot.getVideoStatus = original;
    };

    booted.frogbot.getVideoStatus = () => {
      calls += 1;
      if (calls === 1) return Promise.resolve({ status: 'completed', videos: [], warnings: [] });
      waiting = true;

      return new Promise((resolve) => {
        release = () => resolve(done);
      });
    };

    const started = await call<GenerateVideoResult>(
      'director',
      'generate_video',
      'ana',
      { prompt: 'A frog', alt: 'A frog' },
      chatId,
    );

    await idle(started.jobId);
    const run = rerun(started.jobId);

    await vi.waitFor(() => expect(waiting).toBe(true), { timeout: 20_000 });

    const cancelled = await call<VideoJob>('director', 'cancel_video', 'ana', {
      jobId: started.jobId,
    });

    release();
    await run.catch(() => undefined);

    const assets = await booted.frogbot.count({
      collection: 'frogbot-chat-assets',
      overrideAccess: true,
    });

    expect(cancelled.status).toBe('cancelled');
    expect((await status(started.jobId)).status).toBe('cancelled');
    expect(assets.totalDocs).toBe(0);
  });
});
